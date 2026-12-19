import { Link } from 'react-router-dom';
import { useState } from 'react';

import { api } from '../../shared/api.js';
import { money } from '../../shared/format.js';
import { useResource } from '../../shared/useResource.js';
import {
  Alert,
  Card,
  Chart,
  EmptyState,
  FlightStrip,
  MetricCard,
  Modal,
  PageHeader,
  SectionHeader,
} from '../../shared/ui.jsx';

const TONES = {
  draft: 'draft',
  open: 'requested',
  scheduled: 'proposed',
  in_progress: 'progress',
  completed: 'approved',
  cancelled: 'draft',
};

const LABELS = {
  draft: 'Draft',
  open: 'Open',
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

function formatWindow(startAt, endAt) {
  if (!startAt) {
    return '—';
  }
  const start = new Date(startAt);
  const end = endAt ? new Date(endAt) : null;
  const day = start.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  const time = start.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (!end) {
    return `${day} · ${time}`;
  }
  return `${day} · ${time}–${end.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

export default function DashboardPage() {
  const [chart, setChart] = useState(null);
  const { status, data, error, reload } = useResource(
    () =>
      Promise.all([
        api.reports.dashboard(),
        api.workOrders.list(),
        api.inventory.demand(),
        api.schedules.list({ status: 'approved,proposed' }),
        api.reports.maintenance(),
        api.reports.inventory(),
      ]),
    [],
  );

  const dashboard = data?.[0];
  const workOrders = data?.[1] ?? [];
  const demand = data?.[2] ?? [];
  const schedules = data?.[3] ?? [];
  const maintenance = data?.[4];
  const inventory = data?.[5];

  const openChart = (key, label) => {
    if (key === 'workOrders') {
      setChart({
        label,
        series: (maintenance?.workOrders ?? []).map((row) => row.count),
        labels: (maintenance?.workOrders ?? []).map((row) => row.status),
      });
    } else if (key === 'tasks') {
      setChart({
        label,
        series: (maintenance?.tasks ?? []).map((row) => row.count),
        labels: (maintenance?.tasks ?? []).map((row) => row.status),
      });
    } else if (key === 'schedules') {
      const approved = schedules.filter((row) => row.status === 'approved').length;
      const proposed = schedules.filter((row) => row.status === 'proposed').length;
      setChart({ label, series: [approved, proposed], labels: ['approved', 'proposed'] });
    } else {
      setChart({
        label,
        series: (inventory?.lowStock ?? []).map((row) => row.onHandQty),
        labels: (inventory?.lowStock ?? []).map((row) => row.sku),
      });
    }
  };
  const upcoming = schedules
    .filter((schedule) => schedule.status === 'approved')
    .flatMap((schedule) => schedule.assignments ?? [])
    .filter((assignment) => assignment.taskId)
    .filter((assignment) => {
      const endAt = new Date(assignment.endAt ?? assignment.startAt).getTime();
      return (
        endAt >= Date.now() &&
        !['completed', 'cancelled'].includes(assignment.taskId.status)
      );
    })
    .sort((left, right) => new Date(left.startAt) - new Date(right.startAt))
    .slice(0, 4)
    .map((assignment) => {
      const orderId =
        assignment.taskId.workOrderId?.id ?? assignment.taskId.workOrderId;
      const order = workOrders.find((row) => String(row.id) === String(orderId));
      return {
        id: `${assignment.taskId.id ?? assignment.taskId.code}-${assignment.startAt}`,
        code: order?.code ?? 'WO',
        title: assignment.taskId.title,
        meta: `${order?.aircraftId?.registration ?? '—'} · ${order?.clientId?.displayName ?? '—'}`,
        time: formatWindow(assignment.startAt, assignment.endAt),
        status: LABELS[assignment.taskId.status] ?? assignment.taskId.status,
        tone: TONES[assignment.taskId.status] ?? 'requested',
      };
    });

  const shortages = demand
    .filter((row) => row.shortage)
    .slice(0, 3)
    .map((row) => ({
      tone: 'conflict',
      title: `${row.sku} shortage`,
      body: `${row.workOrderCode} / ${row.taskCode} needs ${row.unresolvedQty}, with ${row.availableQty} available.`,
      to: '/inventory',
      link: 'Open inventory',
    }));

  const unscheduled = schedules
    .flatMap((schedule) =>
      (schedule.unscheduled ?? []).map((item) => ({
        tone: 'conflict',
        title: `${item.taskId?.code ?? 'Task'} is unscheduled`,
        body: item.reason,
        to: '/scheduling',
        link: 'Open scheduling',
      })),
    )
    .slice(0, 3);

  const overdue =
    dashboard?.finance?.overdue > 0
      ? [
          {
            tone: 'info',
            title: 'Overdue invoices',
            body: `${money(dashboard.finance.overdue)} is past its due date.`,
            to: '/finance',
            link: 'Open finance',
          },
        ]
      : [];

  const lowStock =
    dashboard?.cards?.lowStockParts > 0
      ? [
          {
            tone: 'info',
            title: 'Low-stock parts',
            body: `${dashboard.cards.lowStockParts} part(s) are at or below the reorder point.`,
            to: '/inventory',
            link: 'Open inventory',
          },
        ]
      : [];

  const alerts = [...shortages, ...unscheduled, ...overdue, ...lowStock].slice(0, 5);

  return (
    <div className="page">
      <PageHeader
        breadcrumb="Dashboard"
        title="Operations overview"
        context="Live operational snapshot from the AERIS records"
        actions={
          <Link className="btn btn-primary" to="/scheduling">
            Generate schedule
          </Link>
        }
      />

      {status === 'loading' ? <p className="loading-line">Loading the operational snapshot…</p> : null}

      {status === 'error' ? (
        <Alert
          tone="conflict"
          title="Could not load the dashboard"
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
          <div className="metric-grid">
            <MetricCard
              label="Open work orders"
              value={dashboard?.cards?.openWorkOrders ?? 0}
              hint="Open, scheduled or in progress"
              onChart={() => openChart('workOrders', 'Work orders by status')}
            />
            <MetricCard
              label="Tasks awaiting slot"
              value={dashboard?.cards?.pendingTasks ?? 0}
              hint="Pending scheduling"
              onChart={() => openChart('tasks', 'Tasks by status')}
            />
            <MetricCard
              label="Approved schedules"
              value={dashboard?.cards?.activeSchedules ?? 0}
              hint="Active task allocations"
              onChart={() => openChart('schedules', 'Schedules by state')}
            />
            <MetricCard
              label="Low-stock parts"
              value={dashboard?.cards?.lowStockParts ?? 0}
              hint="At or below reorder point"
              onChart={() => openChart('lowStock', 'Low-stock on-hand')}
            />
          </div>

          <Card className="summary-strip">
            <div>
              <span className="summary-label">Invoiced</span>
              <span className="summary-value u-tabular">{money(dashboard?.finance?.invoiced ?? 0)}</span>
            </div>
            <div>
              <span className="summary-label">Collected</span>
              <span className="summary-value u-tabular">{money(dashboard?.finance?.received ?? 0)}</span>
            </div>
            <div>
              <span className="summary-label">Outstanding</span>
              <span className="summary-value u-tabular">{money(dashboard?.finance?.outstanding ?? 0)}</span>
            </div>
            <div>
              <span className="summary-label">Overdue</span>
              <span className="summary-value u-tabular">{money(dashboard?.finance?.overdue ?? 0)}</span>
            </div>
          </Card>

          <div className="dashboard-split dashboard-split-top">
            <Card>
              <SectionHeader
                title="Upcoming maintenance"
                hint="Approved task bookings in schedule order"
                action={
                  <Link className="link-button" to="/scheduling">
                    View schedule
                  </Link>
                }
              />
              {upcoming.length === 0 ? (
                <EmptyState title="Nothing scheduled right now">
                  Generate a proposal from the Scheduling page to allocate pending work.
                </EmptyState>
              ) : (
                <div className="strip-list">
                  {upcoming.map((task) => (
                    <FlightStrip
                      key={task.id}
                      code={task.code}
                      title={task.title}
                      meta={task.meta}
                      time={task.time}
                      status={task.status}
                      tone={task.tone}
                    />
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <SectionHeader title="Needs attention" hint="Recorded shortages, conflicts and overdue balances" />
              {alerts.length === 0 ? (
                <EmptyState title="Nothing needs attention">
                  No shortages, unscheduled tasks or overdue balances are recorded.
                </EmptyState>
              ) : (
                <div className="alert-list">
                  {alerts.map((item, index) => (
                    <Alert
                      key={`${item.title}-${index}`}
                      tone={item.tone === 'info' ? 'info' : 'conflict'}
                      title={item.title}
                      action={
                        <Link className="link-button" to={item.to}>
                          {item.link}
                        </Link>
                      }
                    >
                      {item.body}
                    </Alert>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      ) : null}

      <Modal
        open={Boolean(chart)}
        title={chart?.label ?? ''}
        micro="Operational chart"
        onClose={() => setChart(null)}
      >
        {chart ? (
          <>
            <p className="modal-context">
              Current records grouped by status. Detailed reports remain in the Reports area.
            </p>
            {chart.series.length ? (
              <Chart series={chart.series} labels={chart.labels} />
            ) : (
              <EmptyState title="No data for this chart" />
            )}
          </>
        ) : null}
      </Modal>
    </div>
  );
}
