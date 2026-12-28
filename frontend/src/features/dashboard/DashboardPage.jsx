import { Link } from 'react-router-dom';
import { useMemo, useState } from 'react';

import { api } from '../../shared/api.js';
import { money } from '../../shared/format.js';
import {
  addDaysToDayKey,
  dayKeyToPktDate,
  dayKeyWeekday,
  dayKeyWeekdayIndex,
  facilityDayKey,
  facilityToday,
  formatTime,
  fromFacilityInput,
  shortDateTime,
} from '../../shared/time.js';
import { useResource } from '../../shared/useResource.js';
import {
  Alert,
  Chart,
  EmptyState,
  ListSkeleton,
  Modal,
  PageHeader,
  TableSkeleton,
} from '../../shared/ui.jsx';

const STATUS_COLORS = {
  draft: 'var(--muted)',
  open: 'var(--blue)',
  scheduled: 'var(--brass)',
  in_progress: 'var(--amber)',
  completed: 'var(--green)',
  cancelled: 'var(--muted-2)',
};

const STATUS_LABELS = {
  draft: 'Draft',
  open: 'Open',
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

function shortDay(value) {
  return shortDateTime(value).split(',')[0];
}

function windowLabel(startAt, endAt) {
  return `${shortDay(startAt)} · ${shortDateTime(startAt).split(', ')[1]}–${formatTime(endAt)}`;
}

function percent(value, total) {
  if (!total) {
    return 0;
  }
  return Math.round((value / total) * 100);
}

const PERIODS = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'custom', label: 'Custom' },
];

function periodRange(key, customFrom, customTo) {
  if (key === 'custom') {
    const start = fromFacilityInput(`${customFrom}T00:00`);
    const end = fromFacilityInput(`${customTo}T23:59`);
    if (start && end && new Date(end) > new Date(start)) {
      return {
        from: start,
        to: new Date(new Date(end).getTime() + 59999).toISOString(),
      };
    }
  }
  const todayKey = facilityToday().dayKey;
  let startKey = todayKey;
  if (key === 'week') {
    startKey = addDaysToDayKey(todayKey, -6);
  } else if (key === 'month') {
    startKey = `${todayKey.slice(0, 8)}01`;
  }
  return {
    from: `${startKey}T00:00:00+05:00`,
    to: new Date(dayKeyToPktDate(addDaysToDayKey(todayKey, 1)).getTime() - 1).toISOString(),
  };
}

export default function DashboardPage() {
  const [chart, setChart] = useState(null);
  const [period, setPeriod] = useState('month');
  const [customFrom, setCustomFrom] = useState(() => facilityToday().dayKey);
  const [customTo, setCustomTo] = useState(() => facilityToday().dayKey);
  const { status, data, error, reload } = useResource(
    () =>
      Promise.all([
        api.reports.dashboard(),
        api.workOrders.list(),
        api.inventory.demand(),
        api.schedules.list({ status: 'approved,proposed' }),
        api.reports.maintenance(),
        api.reports.inventory(),
        api.reports.workload(periodRange(period, customFrom, customTo)),
      ]),
    [period, customFrom, customTo],
  );

  const dashboard = data?.[0];
  const workOrders = data?.[1] ?? [];
  const demand = data?.[2] ?? [];
  const schedules = data?.[3] ?? [];
  const maintenance = data?.[4];
  const inventory = data?.[5];
  const workload = data?.[6];

  const openChart = (key, label) => {
    if (key === 'workOrders') {
      setChart({
        label,
        series: (maintenance?.workOrders ?? []).map((row) => row.count),
        labels: (maintenance?.workOrders ?? []).map((row) => row.status),
      });
    } else {
      setChart({
        label,
        series: (maintenance?.tasks ?? []).map((row) => row.count),
        labels: (maintenance?.tasks ?? []).map((row) => row.status),
      });
    }
  };

  const finance = dashboard?.finance ?? {};
  const proposed = schedules.filter((schedule) => schedule.status === 'proposed');
  const assignments = schedules.flatMap((schedule) =>
    (schedule.assignments ?? []).filter((assignment) => {
      if (assignment.status === 'superseded') {
        return false;
      }
      if (schedule.status === 'approved' && assignment.status !== 'approved') {
        return false;
      }
      return !assignment.taskId || !['completed', 'cancelled'].includes(assignment.taskId.status);
    }),
  );
  const liveTaskIds = new Set();
  for (const schedule of schedules) {
    if (schedule.status !== 'approved') continue;
    for (const assignment of schedule.assignments ?? []) {
      if (assignment.status !== 'approved') continue;
      if (['completed', 'cancelled'].includes(assignment.taskId?.status)) continue;
      liveTaskIds.add(String(assignment.taskId?.id ?? assignment.taskId));
    }
  }
  const unscheduledItems = [];
  const seenUnscheduled = new Set();
  for (const schedule of [...schedules].sort(
    (left, right) => new Date(right.createdAt ?? 0) - new Date(left.createdAt ?? 0),
  )) {
    for (const item of schedule.unscheduled ?? []) {
      const taskId = String(item.taskId?.id ?? item.taskId ?? '');
      if (!taskId || liveTaskIds.has(taskId) || seenUnscheduled.has(taskId)) continue;
      seenUnscheduled.add(taskId);
      unscheduledItems.push({ ...item, schedule });
    }
  }

  const upcoming = assignments
    .filter(
      (assignment) =>
        assignment.taskId &&
        new Date(assignment.endAt ?? assignment.startAt).getTime() >= Date.now() &&
        !['completed', 'cancelled'].includes(assignment.taskId.status),
    )
    .sort((left, right) => new Date(left.startAt) - new Date(right.startAt));

  const workOrderById = new Map(
    workOrders.map((order) => [String(order.id), order]),
  );
  const workOrderCode = (assignment) => {
    const id =
      assignment.taskId?.workOrderId?.id ?? assignment.taskId?.workOrderId ?? null;
    return workOrderById.get(String(id))?.code ?? 'WO';
  };

  const attention = useMemo(() => {
    const items = [];
    for (const row of demand.filter((item) => item.shortage).slice(0, 2)) {
      items.push({
        key: `shortage-${row.taskId}-${row.partId}`,
        icon: 'ST',
        tone: 'red',
        title: `${row.sku} shortage blocks ${row.workOrderCode} / ${row.taskCode}`,
        detail: `Needs ${row.unresolvedQty}, ${row.availableQty} available`,
        sev: 'Shortage',
        action: 'Receive',
        to: '/inventory',
      });
    }
    for (const item of unscheduledItems.slice(0, 2)) {
      items.push({
        key: `unscheduled-${item.taskId?.id ?? item.taskId}-${items.length}`,
        icon: 'SC',
        tone: 'amber',
        title: `${item.taskId?.code ?? 'Task'} has no feasible slot`,
        detail: item.reason ?? 'Inside its requested window',
        sev: 'Conflict',
        action: 'Assign',
        to: '/scheduling',
      });
    }
    if ((finance.overdue ?? 0) > 0) {
      items.push({
        key: 'overdue',
        icon: 'IN',
        tone: 'red',
        title: 'Issued invoices are past due',
        detail: `${money(finance.overdue)} overdue`,
        sev: 'Overdue',
        action: 'Open finance',
        to: '/finance',
      });
    }
    if (proposed.length) {
      items.push({
        key: 'approval',
        icon: 'AP',
        tone: 'amber',
        title: `${proposed.length} schedule proposal${proposed.length === 1 ? '' : 's'} waiting`,
        detail: 'Review before it reserves parts',
        sev: 'Approval',
        action: 'Review',
        to: '/scheduling',
      });
    }
    return items;
  }, [demand, unscheduledItems, finance.overdue, proposed.length]);

  const moneyTotal = finance.invoiced ?? 0;
  const overdue = Math.max(0, Math.min(finance.overdue ?? 0, finance.outstanding ?? 0));
  const notDue = Math.max(0, (finance.outstanding ?? 0) - overdue);

  const pipeline = (maintenance?.workOrders ?? []).filter((row) => row.count > 0);
  const pipelineTotal = pipeline.reduce((sum, row) => sum + row.count, 0);
  const bookedOrders = new Set(assignments.map((a) => String(a.taskId?.workOrderId?.id ?? a.taskId?.workOrderId ?? ''))).size;

  const todayKey = facilityToday().dayKey;
  const weekStartKey = addDaysToDayKey(
    todayKey,
    -((dayKeyWeekdayIndex(todayKey) + 6) % 7),
  );
  const weekDays = Array.from({ length: 7 }, (_, index) =>
    addDaysToDayKey(weekStartKey, index),
  );
  const bookingsOn = (dayKey) =>
    assignments.filter((assignment) => facilityDayKey(assignment.startAt) === dayKey).length;

  const loadRows = (workload?.rows ?? []).slice(0, 4);
  const maxHours = Math.max(1, ...loadRows.map((row) => row.hours ?? 0));

  return (
    <div className="page">
      <PageHeader
        breadcrumb="Dashboard"
        title="Operations overview"
        context="Everything the shop needs today, in one place"
        actions={
          <Link className="btn btn-primary" to="/scheduling">
            Generate schedule
          </Link>
        }
      />

      {status === 'loading' && !data ? (
        <div className="ops-skeleton" aria-hidden="true">
          <div className="ops-tiles">
            {Array.from({ length: 4 }, (_, index) => (
              <div className="ops-tile" key={index}>
                <span className="skeleton skeleton-cell" style={{ width: '45%' }} />
                <span className="skeleton skeleton-cell" style={{ width: '30%', height: 24 }} />
                <span className="skeleton skeleton-cell" style={{ width: '60%' }} />
              </div>
            ))}
          </div>
          <div className="ops-grid">
            <section className="ops-panel">
              <TableSkeleton rows={4} columns={3} />
            </section>
            <section className="ops-panel">
              <ListSkeleton rows={4} />
            </section>
          </div>
        </div>
      ) : null}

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

      {data ? (
        <>
          <div className="ops-tiles">
            <div className="ops-tile">
              <span className="ops-tile-label">Open work orders</span>
              <span className="ops-tile-value">{dashboard?.cards?.openWorkOrders ?? 0}</span>
              <span className="ops-tile-hint">Open, scheduled or in progress</span>
            </div>
            <div className="ops-tile is-warning">
              <span className="ops-tile-label">Unscheduled tasks</span>
              <span className="ops-tile-value">{dashboard?.cards?.pendingTasks ?? 0}</span>
              <span className="ops-tile-hint">Waiting for a slot</span>
            </div>
            <div className="ops-tile is-warning">
              <span className="ops-tile-label">Approvals waiting</span>
              <span className="ops-tile-value">{proposed.length}</span>
              <span className="ops-tile-hint">Proposals to review</span>
            </div>
            <div className={`ops-tile ${overdue > 0 ? 'is-danger' : ''}`.trim()}>
              <span className="ops-tile-label">Outstanding</span>
              <span className="ops-tile-value">{money(finance.outstanding ?? 0)}</span>
              <span className="ops-tile-hint">
                {overdue > 0 ? `${money(overdue)} overdue` : 'Nothing overdue'}
              </span>
            </div>
          </div>

          <div className="ops-grid">
            <div className="ops-column">
            <section className="ops-panel ops-attention">
              <div className="ops-panel-head">
                <h3>Needs attention</h3>
                <Link className="ops-link" to="/scheduling">
                  Open scheduling →
                </Link>
              </div>
              <div className="ops-panel-body scroll-panel">
              {attention.length === 0 ? (
                <EmptyState title="Nothing needs attention">
                  No shortages, unscheduled tasks or overdue balances are recorded.
                </EmptyState>
              ) : (
                attention.map((item) => (
                  <div className="ops-att-row" key={item.key}>
                    <span className={`ops-att-icon tone-${item.tone}`}>{item.icon}</span>
                    <div className="ops-att-main">
                      <strong>{item.title}</strong>
                      <span>{item.detail}</span>
                    </div>
                    <span className={`ops-sev tone-${item.tone}`}>{item.sev}</span>
                    <Link className="ops-att-action" to={item.to}>
                      {item.action}
                    </Link>
                  </div>
                ))
              )}
              </div>
            </section>

            <section className="ops-panel">
              <div className="ops-panel-head">
                <h3>Next bookings</h3>
                <Link className="ops-link" to="/scheduling">
                  View schedule
                </Link>
              </div>
              <div className="ops-panel-body scroll-panel">
              {upcoming.length === 0 ? (
                <EmptyState title="Nothing scheduled right now">
                  Generate a proposal from the Scheduling page to allocate pending work.
                </EmptyState>
              ) : (
                upcoming.slice(0, 5).map((assignment) => (
                  <div
                    className="ops-next-row"
                    key={`${assignment.taskId?.id ?? assignment.taskId?.code}-${assignment.startAt}`}
                  >
                    <span>{windowLabel(assignment.startAt, assignment.endAt)}</span>
                    <strong>{assignment.taskId?.title}</strong>
                    <em>
                      {workOrderCode(assignment)}
                      {assignment.bayId?.code ? ` · ${assignment.bayId.code}` : ''}
                    </em>
                  </div>
                ))
              )}
              </div>
            </section>
            </div>

            <section className="ops-panel">
              <div className="ops-panel-head">
                <h3>Money</h3>
                <Link className="ops-link" to="/finance">
                  Open finance →
                </Link>
              </div>
              <p className="ops-money-big">{money(finance.outstanding ?? 0)}</p>
              <p className="ops-money-sub">outstanding of {money(moneyTotal)} invoiced</p>
              <div className="ops-money-stack">
                <i
                  style={{
                    width: `${percent(finance.received ?? 0, moneyTotal)}%`,
                    background: 'var(--green)',
                  }}
                />
                <i
                  style={{
                    width: `${percent(notDue, moneyTotal)}%`,
                    background: 'var(--slate)',
                  }}
                />
                <i
                  style={{
                    width: `${percent(overdue, moneyTotal)}%`,
                    background: 'var(--red)',
                  }}
                />
              </div>
              <div className="ops-money-rows">
                <div>
                  <span><i style={{ background: 'var(--green)' }} />Collected</span>
                  <b>{money(finance.received ?? 0)}</b>
                </div>
                <div>
                  <span><i style={{ background: 'var(--slate)' }} />Outstanding, not due</span>
                  <b>{money(notDue)}</b>
                </div>
                <div>
                  <span><i style={{ background: 'var(--red)' }} />Overdue</span>
                  <b>{money(overdue)}</b>
                </div>
              </div>
            </section>

            <section className="ops-panel">
              <div className="ops-panel-head">
                <h3>Stock warnings</h3>
                <Link className="ops-link" to="/inventory">
                  Open inventory →
                </Link>
              </div>
              {(inventory?.lowStock ?? []).length === 0 ? (
                <p className="ops-empty">Stock levels are healthy.</p>
              ) : (
                (inventory?.lowStock ?? []).slice(0, 5).map((row) => (
                  <div className="ops-stock-row" key={row.id}>
                    <div>
                      <strong>{row.name}</strong>
                      <span>{row.sku} · {row.onHandQty} on hand · reorder at {row.reorderThreshold}</span>
                    </div>
                    <span className={`ops-sev tone-${row.onHandQty <= 0 ? 'red' : 'amber'}`}>
                      {row.onHandQty <= 0 ? 'Out' : 'Low'}
                    </span>
                  </div>
                ))
              )}
            </section>

            <section className="ops-panel">
              <div className="ops-panel-head">
                <h3>Work order pipeline</h3>
                <button
                  type="button"
                  className="ops-link"
                  onClick={() => openChart('workOrders', 'Work orders by status')}
                >
                  View chart
                </button>
              </div>
              {pipelineTotal === 0 ? (
                <p className="ops-empty">No work orders recorded.</p>
              ) : (
                <>
                  <div className="ops-pipe-bar">
                    {pipeline.map((row) => (
                      <i
                        key={row.status}
                        style={{
                          width: `${percent(row.count, pipelineTotal)}%`,
                          background: STATUS_COLORS[row.status] ?? 'var(--muted)',
                        }}
                      >
                        {row.count}
                      </i>
                    ))}
                  </div>
                  <div className="ops-pipe-legend">
                    {pipeline.map((row) => (
                      <div key={row.status}>
                        <i style={{ background: STATUS_COLORS[row.status] ?? 'var(--muted)' }} />
                        {STATUS_LABELS[row.status] ?? row.status}
                        <b>{row.count}</b>
                      </div>
                    ))}
                  </div>
                  <div className="ops-pipe-note">
                    {bookedOrders} work order{bookedOrders === 1 ? '' : 's'} already booked ·{' '}
                    {workOrders.length} in the register
                  </div>
                </>
              )}
            </section>

            <section className="ops-panel">
              <div className="ops-panel-head">
                <h3>This week</h3>
                <Link className="ops-link" to="/scheduling">
                  Open calendar →
                </Link>
              </div>
              <div className="ops-week">
                {weekDays.map((dayKey) => (
                  <div
                    className={`ops-day ${dayKey === todayKey ? 'is-today' : ''}`.trim()}
                    key={dayKey}
                  >
                    <span>{dayKeyWeekday(dayKey).toUpperCase()}</span>
                    <b>{Number(dayKey.slice(-2))}</b>
                    <em>{bookingsOn(dayKey)}</em>
                  </div>
                ))}
              </div>
              <div className="ops-panel-head">
                <h3>Technician load</h3>
                <Link className="ops-link" to="/resources">
                  Open resources →
                </Link>
              </div>
              <div className="ops-periods">
                {PERIODS.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    className={`ops-period ${period === option.key ? 'is-active' : ''}`.trim()}
                    onClick={() => setPeriod(option.key)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {period === 'custom' ? (
                <div className="ops-custom-range">
                  <input
                    className="field"
                    type="date"
                    aria-label="From date"
                    value={customFrom}
                    onChange={(event) => setCustomFrom(event.target.value)}
                  />
                  <span aria-hidden="true">→</span>
                  <input
                    className="field"
                    type="date"
                    aria-label="To date"
                    value={customTo}
                    onChange={(event) => setCustomTo(event.target.value)}
                  />
                </div>
              ) : null}
              {status === 'loading' ? (
                Array.from({ length: 3 }, (_, row) => (
                  <div className="ops-load-skeleton-row" aria-hidden="true" key={row}>
                    <span className="skeleton" />
                    <span className="skeleton" />
                    <span className="skeleton" />
                  </div>
                ))
              ) : loadRows.length === 0 ? (
                <p className="ops-empty">No assigned hours in this period.</p>
              ) : (
                loadRows.map((row) => (
                  <div className="ops-load" key={row.technicianId ?? row.code ?? row.name}>
                    <span>{row.name ?? 'Technician'}</span>
                    <div className="ops-load-bar">
                      <i style={{ width: `${percent(row.hours ?? 0, maxHours)}%` }} />
                    </div>
                    <b>{row.hours ?? 0}h</b>
                  </div>
                ))
              )}
            </section>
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
