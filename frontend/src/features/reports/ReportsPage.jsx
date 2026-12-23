import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../../shared/api.js';
import { money } from '../../shared/format.js';
import { useResource } from '../../shared/useResource.js';
import {
  Alert,
  Card,
  Chart,
  DataTable,
  EmptyState,
  MetricCard,
  PageHeader,
  SectionHeader,
  TableSkeleton,
} from '../../shared/ui.jsx';

const CATEGORIES = ['Maintenance', 'Inventory', 'Finance', 'Resource Workload'];

function formatWhen(value) {
  if (!value) {
    return '—';
  }
  return new Date(value).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function downloadCsv(filename, rows) {
  if (!rows.length) {
    return;
  }
  const headers = Object.keys(rows[0]);
  const body = rows
    .map((row) =>
      headers
        .map((header) => `"${String(row[header] ?? '').replaceAll('"', '""')}"`)
        .join(','),
    )
    .join('\n');
  const blob = new Blob([`${headers.join(',')}\n${body}`], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export default function ReportsPage() {
  const [category, setCategory] = useState('Finance');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [recordQuery, setRecordQuery] = useState('');
  const [chartOpen, setChartOpen] = useState(true);

  const { status, data, error, reload } = useResource(
    () =>
      Promise.all([
        api.reports.dashboard(),
        api.reports.maintenance({ from: from || undefined, to: to || undefined }),
        api.reports.inventory({ from: from || undefined, to: to || undefined }),
        api.reports.finance(),
        api.reports.workload({ from: from || undefined, to: to || undefined }),
      ]),
    [from, to],
  );

  const dashboard = data?.[0];
  const maintenance = data?.[1];
  const inventory = data?.[2];
  const finance = data?.[3];
  const workload = data?.[4];

  const financeRows = useMemo(
    () =>
      (finance?.byClient ?? []).map((row) => ({
        client: row.clientName ?? 'Unknown client',
        invoiced: money(row.invoicedMinor),
        paid: money(row.paidMinor),
        outstanding: money(row.outstandingMinor),
      })),
    [finance],
  );

  const maintenanceRows = useMemo(
    () => [
      ...(maintenance?.workOrders ?? []).map((row) => ({
        scope: 'Work order',
        status: row.status,
        count: row.count,
      })),
      ...(maintenance?.tasks ?? []).map((row) => ({
        scope: 'Task',
        status: row.status,
        count: row.count,
      })),
    ],
    [maintenance],
  );

  const needle = recordQuery.trim().toLowerCase();

  const historyRows = useMemo(
    () =>
      (maintenance?.history ?? []).filter((row) =>
        [
          row.code,
          row.title,
          row.aircraftRegistration,
          row.clientName,
          row.invoice?.invoiceNumber,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(needle),
      ),
    [maintenance, needle],
  );

  const invoiceRows = useMemo(
    () =>
      (finance?.invoices ?? []).filter((row) =>
        [row.invoiceNumber, row.clientName, row.workOrderCode]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(needle),
      ),
    [finance, needle],
  );

  const matches = (values) =>
    values.filter(Boolean).join(' ').toLowerCase().includes(needle);

  const consumptionRows = useMemo(
    () => (inventory?.consumption ?? []).filter((row) => matches([row.sku, row.name])),
    [inventory, needle],
  );
  const lowStockRows = useMemo(
    () => (inventory?.lowStock ?? []).filter((row) => matches([row.sku, row.name])),
    [inventory, needle],
  );
  const historicalRows = useMemo(
    () => (inventory?.historicalStock ?? []).filter((row) => matches([row.sku, row.name])),
    [inventory, needle],
  );
  const workloadRows = useMemo(
    () => (workload?.rows ?? []).filter((row) => matches([row.name, row.code])),
    [workload, needle],
  );

  const chart = useMemo(() => {
    if (category === 'Finance') {
      return {
        series: (finance?.byClient ?? []).map((row) => row.outstandingMinor / 100),
        labels: (finance?.byClient ?? []).map((row) => row.clientName ?? '—'),
      };
    }
    if (category === 'Maintenance') {
      return {
        series: (maintenance?.tasks ?? []).map((row) => row.count),
        labels: (maintenance?.tasks ?? []).map((row) => row.status),
      };
    }
    if (category === 'Inventory') {
      return {
        series: (inventory?.consumption ?? []).map((row) => row.quantity),
        labels: (inventory?.consumption ?? []).map((row) => row.sku ?? '—'),
      };
    }
    return {
      series: (workload?.rows ?? []).map((row) => row.hours),
      labels: (workload?.rows ?? []).map((row) => row.code ?? row.name ?? '—'),
    };
  }, [category, finance, maintenance, inventory, workload]);

  const exportRows = () => {
    if (category === 'Finance') {
      downloadCsv('aeris-finance-report.csv', financeRows);
    } else if (category === 'Maintenance') {
      downloadCsv(
        'aeris-maintenance-history.csv',
        historyRows.map((row) => ({
          workOrder: row.code,
          title: row.title,
          aircraft: row.aircraftRegistration ?? '',
          status: row.status,
          invoice: row.invoice?.invoiceNumber ?? 'Not invoiced',
          invoiceStatus: row.invoice?.status ?? '',
        })),
      );
    } else if (category === 'Inventory') {
      downloadCsv(
        'aeris-inventory-report.csv',
        (inventory?.consumption ?? []).map((row) => ({
          sku: row.sku,
          part: row.name,
          issued: row.quantity,
        })),
      );
    } else {
      downloadCsv(
        'aeris-workload-report.csv',
        (workload?.rows ?? []).map((row) => ({
          technician: row.name,
          code: row.code,
          hours: row.hours,
        })),
      );
    }
  };

  return (
    <div className="page">
      <PageHeader
        breadcrumb="Finance & Insights / Reports"
        title="Reports"
        context="Read-only summaries over operational records"
        actions={
          <button type="button" className="btn btn-secondary" onClick={exportRows}>
            Export CSV
          </button>
        }
      />

      <div className="filter-row">
        {CATEGORIES.map((item) => (
          <button
            key={item}
            type="button"
            className={`chip ${category === item ? 'is-active' : ''}`.trim()}
            onClick={() => setCategory(item)}
          >
            {item}
          </button>
        ))}
      </div>

      <div className="toolbar">
        <label className="field-label" htmlFor="report-from">
          From
        </label>
        <input
          id="report-from"
          className="field"
          type="date"
          value={from}
          onChange={(event) => setFrom(event.target.value)}
        />
        <label className="field-label" htmlFor="report-to">
          To
        </label>
        <input
          id="report-to"
          className="field"
          type="date"
          value={to}
          onChange={(event) => setTo(event.target.value)}
        />
        <input
          className="field search"
          placeholder="Search source records"
          value={recordQuery}
          onChange={(event) => setRecordQuery(event.target.value)}
        />
      </div>
      <p className="card-footnote">
        The date range applies to maintenance history, inventory movements and technician
        workload. Current stock alerts and finance balances remain current-state figures.
      </p>

      {status === 'loading' ? <TableSkeleton rows={4} columns={4} /> : null}

      {status === 'error' ? (
        <Alert
          tone="conflict"
          title="Could not load reports"
          action={
            <button type="button" className="link-button" onClick={reload}>
              Retry
            </button>
          }
        >
          {error?.message}
        </Alert>
      ) : null}

      {status === 'ready' ? (
        <>
          <div className="metric-grid metric-grid-4">
            <MetricCard
              label="Invoiced"
              value={money(dashboard?.finance?.invoiced ?? 0)}
              hint="Issued invoices"
            />
            <MetricCard
              label="Collected"
              value={money(dashboard?.finance?.received ?? 0)}
              hint="Recorded payments"
            />
            <MetricCard
              label="Outstanding"
              value={money(dashboard?.finance?.outstanding ?? 0)}
              hint="Issued and unpaid"
            />
            <MetricCard
              label="Overdue"
              value={money(dashboard?.finance?.overdue ?? 0)}
              hint="Past due date"
            />
          </div>

          <div className="dashboard-split">
            <Card>
              <SectionHeader
                title={`${category} report`}
                hint="One chart answers one question"
                action={
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => setChartOpen((open) => !open)}
                  >
                    {chartOpen ? 'Hide chart' : 'Show chart'}
                  </button>
                }
              />
              {chartOpen ? (
                chart.series.length ? (
                  <Chart series={chart.series} labels={chart.labels} />
                ) : (
                  <EmptyState title="No data for this report" />
                )
              ) : (
                <EmptyState title="Chart hidden">
                  Use Show chart to display the current series.
                </EmptyState>
              )}
            </Card>
            <Card>
              <SectionHeader title="Operational snapshot" />
              <dl className="detail-list">
                <div>
                  <dt>Open work orders</dt>
                  <dd className="u-tabular">{dashboard?.cards?.openWorkOrders ?? 0}</dd>
                </div>
                <div>
                  <dt>Pending tasks</dt>
                  <dd className="u-tabular">{dashboard?.cards?.pendingTasks ?? 0}</dd>
                </div>
                <div>
                  <dt>Approved schedules</dt>
                  <dd className="u-tabular">{dashboard?.cards?.activeSchedules ?? 0}</dd>
                </div>
                <div>
                  <dt>Low-stock parts</dt>
                  <dd className="u-tabular">{dashboard?.cards?.lowStockParts ?? 0}</dd>
                </div>
              </dl>
              <p className="card-footnote">
                Billed, collected and outstanding values are reported separately. A report never
                edits or creates a record.
              </p>
            </Card>
          </div>

          <Card>
            {category === 'Finance' ? (
              financeRows.length === 0 && invoiceRows.length === 0 ? (
                <EmptyState title="No issued invoices yet" />
              ) : (
                <>
                  <SectionHeader title="By client" />
                  <DataTable
                    columns={[
                      { key: 'client', label: 'Client' },
                      { key: 'invoiced', label: 'Invoiced', align: 'right' },
                      { key: 'paid', label: 'Collected', align: 'right' },
                      { key: 'outstanding', label: 'Outstanding', align: 'right' },
                    ]}
                    rows={financeRows}
                  />
                  <SectionHeader title="Issued invoices" hint="Read-only; downloads open Finance records" />
                  <DataTable
                    columns={[
                      {
                        key: 'invoiceNumber',
                        label: 'Invoice',
                        render: (row) => <span className="u-mono">{row.invoiceNumber}</span>,
                      },
                      { key: 'clientName', label: 'Client' },
                      {
                        key: 'workOrderCode',
                        label: 'Work order',
                        render: (row) => <span className="u-mono">{row.workOrderCode ?? '—'}</span>,
                      },
                      {
                        key: 'totalMinor',
                        label: 'Total',
                        align: 'right',
                        render: (row) => money(row.totalMinor),
                      },
                      {
                        key: 'outstandingMinor',
                        label: 'Outstanding',
                        align: 'right',
                        render: (row) => money(row.outstandingMinor),
                      },
                      {
                        key: 'pdf',
                        label: '',
                        align: 'right',
                        render: (row) => (
                          <a className="link-button" href={`/api/v1/invoices/${row.id}/pdf`}>
                            PDF
                          </a>
                        ),
                      },
                    ]}
                    rows={invoiceRows}
                  />
                </>
              )
            ) : null}

            {category === 'Maintenance' ? (
              <>
                {maintenanceRows.length === 0 ? (
                  <EmptyState title="No work orders or tasks yet" />
                ) : (
                  <DataTable
                    columns={[
                      { key: 'scope', label: 'Scope' },
                      { key: 'status', label: 'Status' },
                      { key: 'count', label: 'Count', align: 'right' },
                    ]}
                    rows={maintenanceRows}
                  />
                )}
                <SectionHeader
                  title="Maintenance history"
                  hint="Work orders with their invoice state"
                />
                {historyRows.length === 0 ? (
                  <EmptyState title="No source work orders match" />
                ) : (
                  <DataTable
                    columns={[
                      {
                        key: 'code',
                        label: 'Work order',
                        render: (row) => (
                          <Link className="link-button u-mono" to={`/work-orders/${row.id}`}>
                            {row.code}
                          </Link>
                        ),
                      },
                      { key: 'title', label: 'Summary' },
                      {
                        key: 'aircraft',
                        label: 'Aircraft',
                        render: (row) => row.aircraftRegistration ?? '—',
                      },
                      {
                        key: 'status',
                        label: 'Status',
                        render: (row) => <span>{row.status.replaceAll('_', ' ')}</span>,
                      },
                      {
                        key: 'invoice',
                        label: 'Invoice',
                        render: (row) =>
                          row.invoice
                            ? `${row.invoice.invoiceNumber} · ${row.invoice.status}`
                            : 'Not invoiced',
                      },
                      {
                        key: 'action',
                        label: '',
                        align: 'right',
                        render: (row) => {
                          if (row.invoice?.status === 'issued') {
                            return (
                              <a
                                className="link-button"
                                href={`/api/v1/invoices/${row.invoice.id}/pdf`}
                              >
                                Download PDF
                              </a>
                            );
                          }
                          if (row.invoice?.status === 'draft') {
                            return (
                              <Link className="link-button" to="/finance">
                                Review in Finance
                              </Link>
                            );
                          }
                          return <span className="u-micro">Not invoiced</span>;
                        },
                      },
                    ]}
                    rows={historyRows}
                  />
                )}
              </>
            ) : null}

            {category === 'Inventory' ? (
              <>
                <SectionHeader
                  title="Historical stock at period end"
                  hint="Last recorded movement at or before the report end; never today's balance"
                />
                {(historicalRows ?? []).length === 0 ? (
                  <EmptyState title="No stock movements in this period">
                    Set a later end date or record a receipt or issue.
                  </EmptyState>
                ) : (
                  <DataTable
                    columns={[
                      {
                        key: 'sku',
                        label: 'SKU',
                        render: (row) => <span className="u-mono">{row.sku}</span>,
                      },
                      { key: 'name', label: 'Part' },
                      { key: 'onHandAtEnd', label: 'On hand then', align: 'right' },
                      {
                        key: 'reservedAtEnd',
                        label: 'Reserved then',
                        align: 'right',
                        render: (row) => row.reservedAtEnd ?? 0,
                      },
                      {
                        key: 'lastMovementAt',
                        label: 'Last movement',
                        render: (row) => formatWhen(row.lastMovementAt),
                      },
                    ]}
                    rows={historicalRows}
                  />
                )}

                <div className="detail-split">
                <div>
                  <SectionHeader title="Consumption by part" />
                  {consumptionRows.length === 0 ? (
                    <EmptyState title="No parts issued yet" />
                  ) : (
                    <DataTable
                      columns={[
                        { key: 'sku', label: 'SKU', render: (row) => <span className="u-mono">{row.sku}</span> },
                        { key: 'name', label: 'Part' },
                        { key: 'quantity', label: 'Issued', align: 'right' },
                      ]}
                      rows={consumptionRows}
                    />
                  )}
                </div>
                <div>
                  <SectionHeader title="Below reorder threshold" />
                  {lowStockRows.length === 0 ? (
                    <EmptyState title="Stock levels are healthy" />
                  ) : (
                    <DataTable
                      columns={[
                        { key: 'sku', label: 'SKU', render: (row) => <span className="u-mono">{row.sku}</span> },
                        { key: 'name', label: 'Part' },
                        { key: 'onHandQty', label: 'On hand', align: 'right' },
                        { key: 'reorderThreshold', label: 'Threshold', align: 'right' },
                      ]}
                      rows={lowStockRows}
                    />
                  )}
                </div>
              </div>
              </>
            ) : null}

            {category === 'Resource Workload' ? (
              (workload?.rows ?? []).length === 0 ? (
                <EmptyState title="No assigned hours in this period" />
              ) : (
                <DataTable
                  columns={[
                    { key: 'name', label: 'Technician' },
                    { key: 'code', label: 'Code', render: (row) => <span className="u-mono">{row.code}</span> },
                    { key: 'minutes', label: 'Minutes', align: 'right' },
                    { key: 'hours', label: 'Hours', align: 'right' },
                  ]}
                  rows={workloadRows}
                />
              )
            ) : null}
          </Card>
        </>
      ) : null}
    </div>
  );
}
