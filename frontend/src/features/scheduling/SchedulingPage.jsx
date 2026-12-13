import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../../shared/api.js';
import { useResource } from '../../shared/useResource.js';
import {
  Alert,
  Card,
  DataTable,
  EmptyState,
  Modal,
  PageHeader,
  SectionHeader,
  StatusTag,
  Tabs,
} from '../../shared/ui.jsx';

const STATUS_TONES = {
  proposed: 'proposed',
  approved: 'approved',
  rejected: 'draft',
  superseded: 'draft',
};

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

function shortId(id) {
  return `SCH-${String(id).slice(-6).toUpperCase()}`;
}

function localDayKey(value) {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

function startOfDay(value) {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function addDays(value, days) {
  const date = new Date(value);
  date.setDate(date.getDate() + days);
  return date;
}

function timeLabel(value) {
  return new Date(value).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function localInput(date) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 16);
}

function GenerateModal({ open, workOrders, onClose, onDone }) {
  const now = new Date();
  const [selected, setSelected] = useState([]);
  const [startAt, setStartAt] = useState(localInput(now));
  const [endAt, setEndAt] = useState(
    localInput(new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const toggle = (id) => {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.schedules.propose({
        workOrderIds: selected,
        horizon: {
          startAt: new Date(startAt).toISOString(),
          endAt: new Date(endAt).toISOString(),
        },
        slotMinutes: 30,
      });
      setSelected([]);
      onClose();
      await onDone();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title="Generate proposal" micro="CSP scheduling" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <p className="modal-context">
          Select the work orders to schedule. The solver proposes task times, technician teams and
          bays without reserving anything.
        </p>

        <div className="check-list">
          {workOrders.length === 0 ? (
            <p className="loading-line">No open work orders are available.</p>
          ) : (
            workOrders.map((order) => (
              <label className="checkbox-row" key={order.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(order.id)}
                  onChange={() => toggle(order.id)}
                />
                <span>
                  <span className="u-mono">{order.code}</span> · {order.title}
                  <span className="check-list-meta">
                    {order.aircraftId?.registration} · {order.taskCount} tasks
                  </span>
                </span>
              </label>
            ))
          )}
        </div>

        <div className="form-row">
          <div>
            <label className="field-label" htmlFor="horizon-start">
              Horizon start
            </label>
            <input
              id="horizon-start"
              className="field"
              type="datetime-local"
              value={startAt}
              onChange={(event) => setStartAt(event.target.value)}
              required
            />
          </div>
          <div>
            <label className="field-label" htmlFor="horizon-end">
              Horizon end
            </label>
            <input
              id="horizon-end"
              className="field"
              type="datetime-local"
              value={endAt}
              onChange={(event) => setEndAt(event.target.value)}
              required
            />
          </div>
        </div>

        {error ? <p className="form-error">{error}</p> : null}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving || selected.length === 0}
          >
            {saving ? 'Solving…' : 'Generate proposal'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function RepairModal({ schedule, onClose, onDone }) {
  const [selected, setSelected] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  if (!schedule) {
    return null;
  }

  const toggle = (id) => {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.schedules.repair(schedule.id, { affectedTaskIds: selected });
      setSelected([]);
      onClose();
      await onDone();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title="Request a repair"
      micro={`A* repair · ${shortId(schedule.id)}`}
      onClose={onClose}
    >
      <form className="form-grid" onSubmit={submit}>
        <p className="modal-context">
          Choose the tasks affected by the disruption. A* searches a bounded set of moves and
          returns a proposal; the approved schedule stays in force until you approve the repair.
        </p>

        <div className="check-list">
          {(schedule.assignments ?? []).map((assignment) => {
            const task = assignment.taskId;
            const taskId = String(task?.id ?? task?._id ?? assignment.taskId);
            return (
              <label className="checkbox-row" key={taskId}>
                <input
                  type="checkbox"
                  checked={selected.includes(taskId)}
                  onChange={() => toggle(taskId)}
                />
                <span>
                  <span className="u-mono">{task?.code ?? 'Task'}</span> · {task?.title ?? ''}
                  <span className="check-list-meta">
                    {formatWhen(assignment.startAt)} → {formatWhen(assignment.endAt)}
                  </span>
                </span>
              </label>
            );
          })}
        </div>

        {error ? <p className="form-error">{error}</p> : null}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving || selected.length === 0}
          >
            {saving ? 'Searching…' : 'Request repair'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ScheduleTaskModal({ item, onClose }) {
  if (!item) {
    return null;
  }
  return (
    <Modal
      open
      title={`${item.code} · ${item.title}`}
      micro={item.workOrderCode ? `Work order ${item.workOrderCode}` : 'Scheduled task'}
      onClose={onClose}
    >
      <dl className="detail-list">
        <div>
          <dt>Task</dt>
          <dd className="u-mono">{item.code}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{item.status ?? '—'}</dd>
        </div>
        <div>
          <dt>Scheduling state</dt>
          <dd>
            <StatusTag tone={item.scheduleStatus === 'approved' ? 'approved' : 'proposed'}>
              {item.scheduleStatus === 'approved' ? 'Approved booking' : 'Proposal'}
            </StatusTag>
          </dd>
        </div>
        <div>
          <dt>Time window</dt>
          <dd className="u-mono">
            {formatWhen(item.startAt)} → {formatWhen(item.endAt)}
          </dd>
        </div>
        <div>
          <dt>Technicians</dt>
          <dd>
            {item.technicians?.length
              ? item.technicians.map((technician) => technician.name ?? technician.code).join(', ')
              : 'None assigned'}
          </dd>
        </div>
        <div>
          <dt>Bay</dt>
          <dd>{item.bayName ?? 'None'}</dd>
        </div>
      </dl>
      <div className="form-actions">
        {item.workOrderId ? (
          <Link
            className="btn btn-secondary"
            to={`/work-orders/${item.workOrderId}`}
            onClick={onClose}
          >
            Open work order
          </Link>
        ) : null}
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

function ScheduleConflictModal({ item, onClose }) {
  if (!item) {
    return null;
  }
  return (
    <Modal
      open
      title={`${item.code} · conflict details`}
      micro={item.workOrderCode ? `Work order ${item.workOrderCode}` : 'Unscheduled task'}
      onClose={onClose}
    >
      <p className="modal-context">{item.reason ?? 'No feasible assignment was found.'}</p>
      {item.conflicts?.length ? (
        <ul className="detail-list">
          {item.conflicts.map((conflict) => (
            <li key={conflict}>{conflict}</li>
          ))}
        </ul>
      ) : (
        <p className="card-footnote">No resource or prerequisite detail was recorded.</p>
      )}
      {item.startAt ? (
        <p className="card-footnote u-mono">
          Requested window {formatWhen(item.startAt)} → {formatWhen(item.endAt)}
        </p>
      ) : null}
      <div className="form-actions">
        {item.workOrderId ? (
          <Link
            className="btn btn-secondary"
            to={`/work-orders/${item.workOrderId}`}
            onClick={onClose}
          >
            Open work order
          </Link>
        ) : null}
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

export default function SchedulingPage() {
  const [tab, setTab] = useState('Proposals');
  const [range, setRange] = useState(7);
  const [generating, setGenerating] = useState(false);
  const [repairing, setRepairing] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [taskPopup, setTaskPopup] = useState(null);
  const [conflictPopup, setConflictPopup] = useState(null);

  const { status, data, error, reload } = useResource(
    () => Promise.all([api.schedules.list(), api.workOrders.list({ status: 'open' })]),
    [],
  );

  const schedules = data?.[0] ?? [];
  const workOrders = data?.[1] ?? [];

  const proposed = schedules.filter((schedule) => schedule.status === 'proposed');
  const approved = schedules.filter((schedule) => schedule.status === 'approved');
  const conflicts = useMemo(
    () =>
      schedules.flatMap((schedule) =>
        (schedule.unscheduled ?? []).map((item) => ({ ...item, schedule })),
      ),
    [schedules],
  );
  const lastRuntime = schedules.reduce(
    (max, schedule) => Math.max(max, schedule.metrics?.runtimeMs ?? 0),
    0,
  );

  const calendarItems = schedules
    .filter((schedule) => ['approved', 'proposed'].includes(schedule.status))
    .flatMap((schedule) =>
      (schedule.assignments ?? []).map((assignment) => ({
        id: `${schedule.id}-${assignment.taskId?.id ?? assignment.taskId}`,
        kind: 'task',
        scheduleStatus: schedule.status,
        taskId: assignment.taskId?.id ?? assignment.taskId,
        code: assignment.taskId?.code ?? 'Task',
        title: assignment.taskId?.title ?? '',
        status: assignment.taskId?.status,
        workOrderId:
          assignment.taskId?.workOrderId?.id ?? assignment.taskId?.workOrderId ?? null,
        workOrderCode: assignment.taskId?.workOrderId?.code ?? null,
        technicians: assignment.technicianIds ?? [],
        bayName: assignment.bayId?.name ?? null,
        startAt: assignment.startAt,
        endAt: assignment.endAt,
      })),
    );

  const conflictCalendarItems = schedules.flatMap((schedule) =>
    (schedule.unscheduled ?? [])
      .filter((item) => item.taskId?.windowStart && item.taskId?.windowEnd)
      .map((item) => ({
        id: `${schedule.id}-${item.taskId.id ?? item.taskId}-conflict`,
        kind: 'conflict',
        scheduleStatus: 'conflict',
        code: item.taskId.code ?? 'Task',
        title: item.taskId.title ?? '',
        status: 'unscheduled',
        workOrderId: item.taskId.workOrderId?.id ?? item.taskId.workOrderId ?? null,
        workOrderCode: item.taskId.workOrderId?.code ?? null,
        reason: item.reason,
        conflicts: item.conflicts ?? [],
        startAt: item.taskId.windowStart,
        endAt: item.taskId.windowEnd,
      })),
  );

  const calendarEntries = [...calendarItems, ...conflictCalendarItems];

  const calendarStart = startOfDay(
    calendarEntries.length
      ? calendarEntries.reduce(
          (earliest, item) =>
            new Date(item.startAt) < earliest ? new Date(item.startAt) : earliest,
          new Date(calendarEntries[0].startAt),
        )
      : new Date(),
  );

  const calendarDays = Array.from({ length: range }, (_, index) =>
    addDays(calendarStart, index),
  );

  const byDay = new Map();
  for (const item of calendarEntries) {
    const key = localDayKey(item.startAt);
    byDay.set(key, [...(byDay.get(key) ?? []), item]);
  }

  const act = async (schedule, action) => {
    setBusyId(schedule.id);
    setActionError(null);
    try {
      if (action === 'approve') {
        await api.schedules.approve(schedule.id, schedule.version);
      } else {
        await api.schedules.reject(schedule.id);
      }
      await reload();
    } catch (failure) {
      const detailText = Array.isArray(failure.details)
        ? failure.details.join(' · ')
        : '';
      setActionError(detailText ? `${failure.message}: ${detailText}` : failure.message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="page">
      <PageHeader
        breadcrumb="Maintenance / Scheduling"
        title="Scheduling"
        context="Proposals require manager review; the backend revalidates before approval"
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setGenerating(true)}>
            Generate proposal
          </button>
        }
      />

      {actionError ? (
        <Alert tone="conflict" title="The scheduling action was rejected">
          {actionError}
        </Alert>
      ) : null}

      <div className="metric-grid metric-grid-4">
        <article className="metric metric-compact">
          <div className="metric-label"><span className="metric-square" />Approved schedules</div>
          <div className="metric-value u-tabular">{approved.length}</div>
        </article>
        <article className="metric metric-compact">
          <div className="metric-label"><span className="metric-square" />Proposals pending</div>
          <div className="metric-value u-tabular">{proposed.length}</div>
        </article>
        <article className="metric metric-compact">
          <div className="metric-label"><span className="metric-square" />Unscheduled tasks</div>
          <div className="metric-value u-tabular">{conflicts.length}</div>
        </article>
        <article className="metric metric-compact">
          <div className="metric-label"><span className="metric-square" />Last solver runtime</div>
          <div className="metric-value u-tabular">{lastRuntime} ms</div>
        </article>
      </div>

      <Tabs
        items={['Proposals', 'Calendar', 'Approved', 'Conflicts']}
        active={tab}
        onChange={setTab}
      />

      <Card>
        {status === 'loading' ? <p className="loading-line">Loading schedules…</p> : null}

        {status === 'error' ? (
          <Alert
            tone="conflict"
            title="Could not load schedules"
            action={
              <button type="button" className="link-button" onClick={reload}>
                Retry
              </button>
            }
          >
            {error?.message}
          </Alert>
        ) : null}

        {status === 'ready' && tab === 'Calendar' ? (
          <>
            <SectionHeader
              title="Schedule calendar"
              hint="Approved bookings are solid; proposals are dashed"
              action={
                <div className="range-row">
                  {[3, 7, 30].map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={`chip ${range === value ? 'is-active' : ''}`.trim()}
                      onClick={() => setRange(value)}
                    >
                      {value} days
                    </button>
                  ))}
                </div>
              }
            />

            {range === 30 ? (
              <div className="month-grid">
                {calendarDays.map((day) => {
                  const items = byDay.get(localDayKey(day)) ?? [];
                  return (
                    <div className="month-cell" key={localDayKey(day)}>
                      <span className="month-day u-mono">{day.getDate()}</span>
                      {items.slice(0, 2).map((item) => (
                        <button
                          type="button"
                          className="month-capsule-button u-mono"
                          key={item.id}
                          onClick={() =>
                            item.kind === 'conflict'
                              ? setConflictPopup(item)
                              : setTaskPopup(item)
                          }
                        >
                          {item.code}
                          {item.kind === 'conflict' ? ' !' : ''}
                        </button>
                      ))}
                      {items.length > 2 ? (
                        <span className="month-capsule">+{items.length - 2}</span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className={`calendar ${range === 3 ? 'calendar-3' : ''}`.trim()}>
                {calendarDays.map((day) => {
                  const items = byDay.get(localDayKey(day)) ?? [];
                  return (
                    <div className="calendar-day" key={localDayKey(day)}>
                      <div className="calendar-head u-mono">
                        {day.toLocaleDateString('en-GB', {
                          weekday: 'short',
                          day: 'numeric',
                        })}
                      </div>
                      <div className="calendar-body">
                        {items.length === 0 ? (
                          <span className="calendar-empty">No bookings</span>
                        ) : (
                          items.map((item) => (
                            <div
                              className={`capsule ${
                                item.kind === 'conflict'
                                  ? 'capsule-conflict'
                                  : item.scheduleStatus === 'approved'
                                    ? 'capsule-approved'
                                    : 'capsule-proposed'
                              }`}
                              key={item.id}
                            >
                              <button
                                type="button"
                                className="capsule-task-button"
                                onClick={() =>
                                  item.kind === 'conflict'
                                    ? setConflictPopup(item)
                                    : setTaskPopup(item)
                                }
                              >
                                <span className="capsule-code u-mono">
                                  {item.workOrderCode ? `${item.workOrderCode} · ` : ''}
                                  {item.code}
                                </span>
                                <span className="capsule-title">{item.title}</span>
                                <span className="capsule-time u-mono">
                                  {timeLabel(item.startAt)}–{timeLabel(item.endAt)}
                                </span>
                              </button>
                              {item.kind === 'conflict' ? (
                                <button
                                  type="button"
                                  className="capsule-conflict-note"
                                  onClick={() => setConflictPopup(item)}
                                >
                                  ! {item.conflicts?.[0] ?? item.reason}
                                </button>
                              ) : null}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="legend">
              <StatusTag tone="approved">Approved</StatusTag>
              <StatusTag tone="proposed">Proposed</StatusTag>
            </div>
          </>
        ) : null}

        {status === 'ready' && tab === 'Proposals' ? (
          proposed.length === 0 ? (
            <EmptyState title="No proposals waiting">
              Generate a proposal to schedule pending tasks.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'id',
                  label: 'Proposal',
                  render: (row) => <span className="u-mono">{shortId(row.id)}</span>,
                },
                { key: 'kind', label: 'Kind', render: (row) => (row.kind === 'repair' ? 'A* repair' : row.kind === 'manual' ? 'Manual' : 'CSP') },
                { key: 'assigned', label: 'Assigned', align: 'right', render: (row) => row.assignments.length },
                { key: 'unscheduled', label: 'Unscheduled', align: 'right', render: (row) => row.unscheduled?.length ?? 0 },
                {
                  key: 'runtime',
                  label: 'Runtime',
                  align: 'right',
                  render: (row) => `${row.metrics?.runtimeMs ?? 0} ms`,
                },
                { key: 'created', label: 'Created', render: (row) => formatWhen(row.createdAt) },
                {
                  key: 'actions',
                  label: '',
                  align: 'right',
                  render: (row) => (
                    <span className="row-actions">
                      <button
                        type="button"
                        className="link-button"
                        disabled={busyId === row.id}
                        onClick={() => act(row, 'approve')}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="link-button"
                        disabled={busyId === row.id}
                        onClick={() => act(row, 'reject')}
                      >
                        Reject
                      </button>
                    </span>
                  ),
                },
              ]}
              rows={proposed}
            />
          )
        ) : null}

        {status === 'ready' && tab === 'Approved' ? (
          approved.length === 0 ? (
            <EmptyState title="No approved schedules">
              Approve a proposal to create the active allocation.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'id',
                  label: 'Schedule',
                  render: (row) => <span className="u-mono">{shortId(row.id)}</span>,
                },
                { key: 'kind', label: 'Kind', render: (row) => (row.kind === 'repair' ? 'A* repair' : row.kind === 'manual' ? 'Manual' : 'CSP') },
                { key: 'assigned', label: 'Assigned', align: 'right', render: (row) => row.assignments.length },
                { key: 'approvedAt', label: 'Approved', render: (row) => formatWhen(row.approvedAt) },
                {
                  key: 'status',
                  label: 'Status',
                  render: (row) => <StatusTag tone="approved">Approved</StatusTag>,
                },
                {
                  key: 'actions',
                  label: '',
                  align: 'right',
                  render: (row) => (
                    <span className="row-actions">
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => setRepairing(row)}
                      >
                        Request repair
                      </button>
                    </span>
                  ),
                },
              ]}
              rows={approved}
            />
          )
        ) : null}

        {status === 'ready' && tab === 'Conflicts' ? (
          conflicts.length === 0 ? (
            <EmptyState title="No unresolved tasks">
              Every proposed task currently has an assignment.
            </EmptyState>
          ) : (
            <div className="alert-list">
              {conflicts.map((item, index) => (
                <Alert
                  key={`${item.taskId?.id ?? item.taskId ?? index}-${index}`}
                  tone="conflict"
                  title={`${item.taskId?.code ?? 'Task'} · unscheduled`}
                  action={
                    <button
                      type="button"
                      className="link-button"
                      onClick={() =>
                        setConflictPopup({
                          code: item.taskId?.code ?? 'Task',
                          title: item.taskId?.title ?? '',
                          workOrderId:
                            item.taskId?.workOrderId?.id ??
                            item.taskId?.workOrderId ??
                            null,
                          workOrderCode: item.taskId?.workOrderId?.code ?? null,
                          reason: item.reason,
                          conflicts: item.conflicts ?? [],
                          startAt: item.taskId?.windowStart,
                          endAt: item.taskId?.windowEnd,
                        })
                      }
                    >
                      Conflict details
                    </button>
                  }
                >
                  {item.reason}
                </Alert>
              ))}
            </div>
          )
        ) : null}
      </Card>

      <GenerateModal
        open={generating}
        workOrders={workOrders}
        onClose={() => setGenerating(false)}
        onDone={reload}
      />
      <RepairModal
        key={repairing?.id ?? 'repair-none'}
        schedule={repairing}
        onClose={() => setRepairing(null)}
        onDone={reload}
      />
      <ScheduleTaskModal item={taskPopup} onClose={() => setTaskPopup(null)} />
      <ScheduleConflictModal
        item={conflictPopup}
        onClose={() => setConflictPopup(null)}
      />
    </div>
  );
}
