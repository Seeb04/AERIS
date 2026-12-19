import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { api } from '../../shared/api.js';
import { useViewerRole } from '../../shared/auth.jsx';
import { money } from '../../shared/format.js';
import {
  canAdvanceTask,
  canManageRecords,
} from '../../shared/permissions.js';
import { useResource } from '../../shared/useResource.js';
import {
  Alert,
  Card,
  DataTable,
  EmptyState,
  FlightStrip,
  Modal,
  PageHeader,
  SectionHeader,
  StatusTag,
  Tabs,
} from '../../shared/ui.jsx';

const TONES = {
  draft: 'draft',
  open: 'requested',
  scheduled: 'proposed',
  in_progress: 'progress',
  completed: 'approved',
  cancelled: 'draft',
  pending: 'requested',
};

const LABELS = {
  draft: 'Draft',
  open: 'Open',
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
  pending: 'Pending',
};

function Status({ value }) {
  return <StatusTag tone={TONES[value] ?? 'requested'}>{LABELS[value] ?? value}</StatusTag>;
}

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

const SUPPLY_MARKUP_PERCENT = 15;

function supplyPriceMinor(part) {
  const purchaseCostMinor = part?.purchaseCostMinor ?? 0;
  if (purchaseCostMinor > 0) {
    return Math.round(purchaseCostMinor * (1 + SUPPLY_MARKUP_PERCENT / 100));
  }
  return part?.defaultBillingPriceMinor ?? 0;
}

function parseQualifications(value) {
  return value
    .split(',')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const [qualification, count] = chunk.split(':').map((part) => part.trim());
      return { qualification, count: Number(count ?? 1) };
    })
    .filter((item) => item.qualification && Number.isFinite(item.count) && item.count > 0);
}

function buildTaskPayload(form, requirements) {
  const payload = {
    title: form.title,
    durationMinutes: Number(form.durationMinutes),
    bayRequired: Boolean(form.bayRequired),
  };
  const qualifications = parseQualifications(form.qualifications);
  if (qualifications.length) {
    payload.qualificationRequirements = qualifications;
  }
  const selectedParts = requirements
    .filter((requirement) => requirement.partId)
    .map((requirement) => ({
      partId: requirement.partId,
      requiredQty: Number(requirement.quantity),
    }));
  if (selectedParts.length) {
    payload.parts = selectedParts;
  }
  return payload;
}

function TaskView({ id, onBack }) {
  const role = useViewerRole();
  const canWrite = canManageRecords(role);
  const canAdvance = canAdvanceTask(role);
  const { status, data: task, error, reload } = useResource(() => api.tasks.get(id), [id]);
  const workOrderId = task?.workOrderId?.id ?? task?.workOrderId;
  const availability = useResource(
    () =>
      workOrderId
        ? api.workOrders.availability(workOrderId)
        : Promise.resolve(null),
    [workOrderId],
  );
  const availabilityInfo = (availability.data?.tasks ?? []).find(
    (item) => String(item.taskId) === String(task?.id),
  );
  const relatedTasks = useResource(
    () => (workOrderId ? api.workOrders.tasks(workOrderId) : Promise.resolve([])),
    [workOrderId],
  );
  const schedules = useResource(() => api.schedules.list({ taskId: id }), [id]);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [prerequisiteId, setPrerequisiteId] = useState('');
  const [prereqSaving, setPrereqSaving] = useState(false);

  const transition = async (next) => {
    setBusy(true);
    setActionError(null);
    try {
      await api.tasks.transition(id, next);
      await reload();
    } catch (failure) {
      setActionError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  const savePrerequisites = async (nextIds) => {
    setPrereqSaving(true);
    setActionError(null);
    try {
      await api.tasks.setPrerequisites(id, nextIds);
      await reload();
    } catch (failure) {
      setActionError(failure.message);
    } finally {
      setPrereqSaving(false);
    }
  };

  if (status === 'loading') {
    return <p className="loading-line">Loading task…</p>;
  }
  if (status === 'error') {
    return (
      <Alert tone="conflict" title="Could not load the task">
        {error?.message}
      </Alert>
    );
  }

  const workOrder = task.workOrderId;
  return (
    <div className="page">
      <button type="button" className="back-link" onClick={onBack}>
        ← Back to tasks
      </button>
      <PageHeader
        breadcrumb={`Work Orders / ${workOrder?.code ?? ''} / ${task.code}`}
        title={task.title}
        context={`${task.code} · ${task.durationMinutes} minutes`}
        actions={<Status value={task.status} />}
      />

      {actionError ? (
        <Alert tone="conflict" title="The transition was rejected">
          {actionError}
        </Alert>
      ) : null}

      <div className="detail-split">
        <Card>
          <SectionHeader title="Task information" />
          <dl className="detail-list">
            <div>
              <dt>Work order</dt>
              <dd className="u-mono">{workOrder?.code ?? '—'}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                <Status value={task.status} />
              </dd>
            </div>
            <div>
              <dt>Duration</dt>
              <dd className="u-tabular">{task.durationMinutes} minutes</dd>
            </div>
            <div>
              <dt>Requested window</dt>
              <dd className="u-mono">
                {task.windowStart ? `${formatWhen(task.windowStart)} → ${formatWhen(task.windowEnd)}` : 'Not requested'}
              </dd>
            </div>
            <div>
              <dt>Bay required</dt>
              <dd>{task.bayRequired ? 'Yes' : 'No'}</dd>
            </div>
            <div>
              <dt>Prerequisites</dt>
              <dd>
                {task.prerequisites?.length ? (
                  <span className="prereq-chips">
                    {task.prerequisites.map((item) => (
                      <span className="prereq-chip" key={item.id ?? item.code}>
                        <span className="u-mono">{item.code}</span>
                        {canWrite && !['completed', 'cancelled'].includes(task.status) ? (
                          <button
                            type="button"
                            aria-label={`Remove prerequisite ${item.code}`}
                            disabled={prereqSaving}
                            onClick={() =>
                              savePrerequisites(
                                task.prerequisites
                                  .map((row) => String(row.id))
                                  .filter((value) => value !== String(item.id)),
                              )
                            }
                          >
                            ×
                          </button>
                        ) : null}
                      </span>
                    ))}
                  </span>
                ) : (
                  'None'
                )}
                {canWrite && !['completed', 'cancelled'].includes(task.status) ? (
                  <span className="prereq-add">
                    <select
                      className="field"
                      aria-label="Add prerequisite"
                      value={prerequisiteId}
                      onChange={(event) => setPrerequisiteId(event.target.value)}
                    >
                      <option value="">Add prerequisite…</option>
                      {(relatedTasks.data ?? [])
                        .filter(
                          (item) =>
                            String(item.id) !== String(id) &&
                            !(task.prerequisites ?? []).some(
                              (row) => String(row.id) === String(item.id),
                            ),
                        )
                        .map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.code} · {item.title}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary btn-small"
                      disabled={!prerequisiteId || prereqSaving}
                      onClick={() => {
                        savePrerequisites([
                          ...(task.prerequisites ?? []).map((row) => String(row.id)),
                          prerequisiteId,
                        ]);
                        setPrerequisiteId('');
                      }}
                    >
                      Add
                    </button>
                  </span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>Progress</dt>
              <dd className="u-tabular">{task.progressPercent}%</dd>
            </div>
          </dl>

          <div className="form-actions">
            {canAdvance && (task.status === 'pending' || task.status === 'scheduled') ? (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => transition('in_progress')}
              >
                Start work
              </button>
            ) : null}
            {canAdvance && task.status === 'in_progress' ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => transition('completed')}
              >
                Complete task
              </button>
            ) : null}
            {canWrite && ['pending', 'scheduled', 'in_progress'].includes(task.status) ? (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => transition('cancelled')}
              >
                Cancel
              </button>
            ) : null}
          </div>
        </Card>

        <Card>
          <SectionHeader
            title="Resource availability"
            hint="Checked against approved bookings for the requested window"
          />
          {availability.status === 'loading' ? (
            <p className="loading-line">Checking recorded availability…</p>
          ) : null}
          {availability.status === 'error' ? (
            <Alert tone="conflict" title="Could not check availability">
              {availability.error?.message}
            </Alert>
          ) : null}
          {availability.status === 'ready' ? (
            availabilityInfo ? (
              <>
                <p>
                  <StatusTag
                    tone={
                      availabilityInfo.status === 'available'
                        ? 'approved'
                        : availabilityInfo.status === 'conflict'
                          ? 'conflict'
                          : 'draft'
                    }
                  >
                    {availabilityInfo.status === 'available'
                      ? 'Available'
                      : availabilityInfo.status === 'conflict'
                        ? 'Conflict'
                        : 'Unchecked'}
                  </StatusTag>
                </p>
                {availabilityInfo.reasons?.length ? (
                  <ul className="detail-list">
                    {availabilityInfo.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="card-footnote">
                    No blocking resource is recorded for the requested window.
                  </p>
                )}
                {availabilityInfo.window?.startAt ? (
                  <p className="card-footnote u-mono">
                    Window {formatWhen(availabilityInfo.window.startAt)} →{' '}
                    {formatWhen(availabilityInfo.window.endAt)}
                  </p>
                ) : null}
              </>
            ) : (
              <p className="card-footnote">
                No availability result is recorded for this task yet.
              </p>
            )
          ) : null}
        </Card>

        <Card>
          <SectionHeader title="Staffing and parts" hint="Requirements recorded by Maintenance" />
          <dl className="detail-list">
            <div>
              <dt>Qualification slots</dt>
              <dd>
                {task.qualificationRequirements?.length
                  ? task.qualificationRequirements
                      .map((item) => `${item.count} × ${item.qualification}`)
                      .join(', ')
                  : 'None specified'}
              </dd>
            </div>
            <div>
              <dt>Parts</dt>
              <dd>
                {task.parts?.length
                  ? task.parts
                      .map((item) => `${item.requiredQty} × ${item.partId?.sku ?? 'part'}`)
                      .join(', ')
                  : 'No requirement'}
              </dd>
            </div>
          </dl>
          <p className="card-footnote">
            Resource checks and approved assignments are produced by the Scheduling layer. A
            requirement here is not a booking.
          </p>
        </Card>

        <Card>
          <SectionHeader
            title="Booking"
            hint="Approved schedule assignment for this task"
            action={
              <Link className="link-button" to="/scheduling">
                Open scheduling
              </Link>
            }
          />
          {schedules.status === 'ready' ? (
            (() => {
              const booking = (schedules.data ?? [])
                .flatMap((schedule) =>
                  (schedule.assignments ?? [])
                    .filter(
                      (assignment) =>
                        String(assignment.taskId?.id ?? assignment.taskId) === String(id),
                    )
                    .map((assignment) => ({ ...assignment, schedule })),
                )
                .at(0);
              if (!booking) {
                return (
                  <p className="card-footnote">
                    This task is not booked yet. Assign staff and a time from Scheduling.
                  </p>
                );
              }
              return (
                <dl className="detail-list">
                  <div>
                    <dt>Window</dt>
                    <dd className="u-mono">
                      {formatWhen(booking.startAt)} → {formatWhen(booking.endAt)}
                    </dd>
                  </div>
                  <div>
                    <dt>Technicians</dt>
                    <dd>
                      {(booking.technicianIds ?? [])
                        .map((tech) => tech.name ?? tech.code)
                        .join(', ') || 'None'}
                    </dd>
                  </div>
                  <div>
                    <dt>Bay</dt>
                    <dd>{booking.bayId?.code ?? 'None'}</dd>
                  </div>
                  <div>
                    <dt>Schedule</dt>
                    <dd>
                      <span className="u-mono">
                        {String(booking.schedule.id).slice(-6).toUpperCase()}
                      </span>{' '}
                      <StatusTag
                        tone={booking.schedule.status === 'approved' ? 'approved' : 'proposed'}
                      >
                        {booking.schedule.status}
                      </StatusTag>
                    </dd>
                  </div>
                </dl>
              );
            })()
          ) : (
            <p className="loading-line">Checking recorded bookings…</p>
          )}
        </Card>
      </div>
    </div>
  );
}

function AddTaskModal({ open, onClose, workOrderId, onCreated, parts = [] }) {
  const [form, setForm] = useState({
    title: '',
    durationMinutes: '60',
    qualifications: '',
    bayRequired: false,
  });
  const [requirements, setRequirements] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.workOrders.addTask(workOrderId, buildTaskPayload(form, requirements));
      setForm({ title: '', durationMinutes: '60', qualifications: '', bayRequired: false });
      setRequirements([]);
      onClose();
      await onCreated();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title="Add task" micro="Maintenance" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label className="field-label" htmlFor="task-title">
          Task title
        </label>
        <input
          id="task-title"
          className="field"
          value={form.title}
          onChange={(event) =>
            setForm((current) => ({ ...current, title: event.target.value }))
          }
          required
        />

        <label className="field-label" htmlFor="task-duration">
          Duration (minutes)
        </label>
        <input
          id="task-duration"
          className="field u-tabular"
          type="number"
          min="1"
          value={form.durationMinutes}
          onChange={(event) =>
            setForm((current) => ({ ...current, durationMinutes: event.target.value }))
          }
          required
        />

        <label className="field-label" htmlFor="task-qualifications">
          Qualification slots (name:count, comma separated)
        </label>
        <input
          id="task-qualifications"
          className="field"
          placeholder="Electrical:1, General:2"
          value={form.qualifications}
          onChange={(event) =>
            setForm((current) => ({ ...current, qualifications: event.target.value }))
          }
        />

        <label className="checkbox-row" htmlFor="task-bay">
          <input
            id="task-bay"
            type="checkbox"
            checked={form.bayRequired}
            onChange={(event) =>
              setForm((current) => ({ ...current, bayRequired: event.target.checked }))
            }
          />
          Requires a maintenance bay
        </label>

        <label className="field-label">Parts requirements</label>
        <div className="part-list">
          {requirements.map((requirement, index) => (
            <div className="part-row" key={index}>
              <select
                className="field"
                value={requirement.partId}
                aria-label={`Part ${index + 1}`}
                onChange={(event) =>
                  setRequirements((current) =>
                    current.map((item, position) =>
                      position === index ? { ...item, partId: event.target.value } : item,
                    ),
                  )
                }
              >
                <option value="">Select a part</option>
                {parts.map((part) => (
                  <option key={part.id} value={part.id}>
                    {part.sku} · {part.name}
                  </option>
                ))}
              </select>
              <input
                className="field u-tabular"
                type="number"
                min="1"
                value={requirement.quantity}
                aria-label={`Part ${index + 1} quantity`}
                onChange={(event) =>
                  setRequirements((current) =>
                    current.map((item, position) =>
                      position === index ? { ...item, quantity: event.target.value } : item,
                    ),
                  )
                }
              />
              <button
                type="button"
                className="line-remove"
                aria-label={`Remove part ${index + 1}`}
                onClick={() =>
                  setRequirements((current) => current.filter((_, position) => position !== index))
                }
              >
                ×
              </button>
            </div>
          ))}
        </div>
        {parts.length === 0 ? (
          <p className="section-hint">No catalog parts are recorded yet.</p>
        ) : (
          <button
            type="button"
            className="link-button part-add"
            onClick={() =>
              setRequirements((current) => [...current, { partId: '', quantity: '1' }])
            }
          >
            Add part requirement
          </button>
        )}

        {error ? <p className="form-error">{error}</p> : null}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Add task'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function WorkOrderView({ id, onBack, parts }) {
  const role = useViewerRole();
  const canWrite = canManageRecords(role);
  const { status, data, error, reload } = useResource(
    () =>
      Promise.all([
        api.workOrders.get(id),
        api.workOrders.tasks(id),
        api.workOrders.availability(id),
      ]),
    [id],
  );
  const [tab, setTab] = useState('Tasks');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  if (status === 'loading') {
    return <p className="loading-line">Loading work order…</p>;
  }
  if (status === 'error') {
    return (
      <Alert tone="conflict" title="Could not load the work order">
        {error?.message}
      </Alert>
    );
  }

  const [order, tasks, availability] = data;
  const completed = tasks.filter((task) => task.status === 'completed').length;
  const openTasks = tasks.filter(
    (task) => !['completed', 'cancelled'].includes(task.status),
  ).length;
  const availabilityByTask = new Map(
    (availability?.tasks ?? []).map((item) => [String(item.taskId), item]),
  );

  const partRows = tasks.flatMap((task) =>
    (task.parts ?? []).map((requirement) => {
      const unitPriceMinor = supplyPriceMinor(requirement.partId);
      return {
        id: `${task.id}-${requirement.partId?.id ?? requirement.partId}`,
        taskCode: task.code,
        sku: requirement.partId?.sku ?? '—',
        name: requirement.partId?.name ?? '',
        required: requirement.requiredQty,
        reserved: requirement.reservedQty,
        issued: requirement.issuedQty,
        unitPriceMinor,
        issuedValueMinor: Math.round(unitPriceMinor * requirement.issuedQty),
      };
    }),
  );
  const issuedChargeTotal = partRows.reduce(
    (sum, row) => sum + row.issuedValueMinor,
    0,
  );

  const activityRows = tasks
    .flatMap((task) => {
      const rows = [{ id: `${task.id}-created`, taskCode: task.code, event: 'Created', at: task.createdAt }];
      if (task.startedAt) {
        rows.push({ id: `${task.id}-started`, taskCode: task.code, event: 'Started', at: task.startedAt });
      }
      if (task.completedAt) {
        rows.push({
          id: `${task.id}-completed`,
          taskCode: task.code,
          event: 'Completed',
          at: task.completedAt,
        });
      }
      return rows;
    })
    .sort((left, right) => new Date(right.at) - new Date(left.at));

  const transition = async (next) => {
    setBusy(true);
    setActionError(null);
    try {
      await api.workOrders.transition(id, next);
      await reload();
    } catch (failure) {
      setActionError(failure.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <button type="button" className="back-link" onClick={onBack}>
        ← All work orders
      </button>
      <PageHeader
        breadcrumb={`Work Orders / ${order.code}`}
        title={order.title}
        context={`${order.aircraftId?.registration ?? '—'} · ${order.clientId?.displayName ?? '—'}`}
        actions={<Status value={order.status} />}
      />

      {actionError ? (
        <Alert tone="conflict" title="The transition was rejected">
          {actionError}
        </Alert>
      ) : null}

      <Card className="summary-strip">
        <div>
          <span className="summary-label">Aircraft</span>
          <span className="summary-value u-mono">{order.aircraftId?.registration ?? '—'}</span>
        </div>
        <div>
          <span className="summary-label">Client</span>
          <span className="summary-value">{order.clientId?.displayName ?? '—'}</span>
        </div>
        <div>
          <span className="summary-label">Tasks</span>
          <span className="summary-value u-tabular">{tasks.length}</span>
        </div>
        <div>
          <span className="summary-label">Completed</span>
          <span className="summary-value u-tabular">
            {completed} / {tasks.length}
          </span>
        </div>
      </Card>

      <div className="form-actions work-order-actions">
        {canWrite && order.status === 'draft' ? (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => transition('open')}>
            Open work order
          </button>
        ) : null}
        {canWrite && order.status === 'open' ? (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => transition('scheduled')}>
            Mark scheduled
          </button>
        ) : null}
        {canWrite && order.status === 'scheduled' ? (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => transition('in_progress')}>
            Start work
          </button>
        ) : null}
        {canWrite && ['scheduled', 'in_progress'].includes(order.status) ? (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy || openTasks > 0}
            title={
              openTasks > 0 ? 'Finish or cancel every task before completing' : undefined
            }
            onClick={() => transition('completed')}
          >
            Complete work order
          </button>
        ) : null}
        {canWrite && !['completed', 'cancelled'].includes(order.status) ? (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => transition('cancelled')}>
            Cancel
          </button>
        ) : null}
      </div>

      {canWrite && ['scheduled', 'in_progress'].includes(order.status) && openTasks > 0 ? (
        <p className="section-hint">
          {openTasks} task{openTasks === 1 ? ' is' : 's are'} still open before the work order
          can be completed.
        </p>
      ) : null}

      <Tabs items={['Tasks', 'Parts', 'Activity']} active={tab} onChange={setTab} />

      <Card>
        {tab === 'Tasks' ? (
          <>
            <SectionHeader
              title="Maintenance tasks"
              hint="Select a task to open its detail"
              action={
                canWrite ? (
                  <button type="button" className="btn btn-secondary" onClick={() => setAdding(true)}>
                    Add task
                  </button>
                ) : null
              }
            />
            {tasks.length === 0 ? (
              <EmptyState title="No tasks yet">
                Add the first task with its duration and staffing requirements.
              </EmptyState>
            ) : (
              <div className="task-list">
                {tasks.map((task) => {
                  const availabilityInfo = availabilityByTask.get(String(task.id));
                  const warning =
                    availabilityInfo?.status === 'conflict'
                      ? availabilityInfo.reasons.join(' · ')
                      : availabilityInfo?.status === 'unchecked'
                        ? availabilityInfo.reasons[0]
                        : null;
                  return (
                    <Link
                      key={task.id}
                      className="task-row"
                      to={`/work-orders/${id}/tasks/${task.id}`}
                    >
                      <span className="task-code u-mono">{task.code}</span>
                      <span className="task-main">
                        <span className="task-title">{task.title}</span>
                        <span className={`task-note ${warning ? 'is-warning' : ''}`.trim()}>
                          {warning ? `! ${warning}` : `${task.durationMinutes} min`}
                        </span>
                      </span>
                      <Status value={task.status} />
                    </Link>
                  );
                })}
              </div>
            )}
          </>
        ) : tab === 'Parts' ? (
          partRows.length === 0 ? (
            <EmptyState title="No parts required">
              Tasks on this work order do not currently require catalog parts.
            </EmptyState>
          ) : (
            <>
              <p className="section-hint">
                Issued charge total {money(issuedChargeTotal)} - the amount Finance will
                suggest for this work order's parts.
              </p>
              <DataTable
                columns={[
                  { key: 'taskCode', label: 'Task', render: (row) => <span className="u-mono">{row.taskCode}</span> },
                  { key: 'sku', label: 'SKU', render: (row) => <span className="u-mono">{row.sku}</span> },
                  { key: 'name', label: 'Part' },
                  { key: 'required', label: 'Required', align: 'right' },
                  { key: 'reserved', label: 'Reserved', align: 'right' },
                  { key: 'issued', label: 'Issued', align: 'right' },
                  {
                    key: 'unitPriceMinor',
                    label: `Supply price (+${SUPPLY_MARKUP_PERCENT}%)`,
                    align: 'right',
                    render: (row) => money(row.unitPriceMinor),
                  },
                  {
                    key: 'issuedValueMinor',
                    label: 'Issued charge',
                    align: 'right',
                    render: (row) => money(row.issuedValueMinor),
                  },
                ]}
                rows={partRows}
              />
            </>
          )
        ) : (
          activityRows.length === 0 ? (
            <EmptyState title="No task activity recorded" />
          ) : (
            <DataTable
              columns={[
                { key: 'taskCode', label: 'Task', render: (row) => <span className="u-mono">{row.taskCode}</span> },
                { key: 'event', label: 'Event' },
                {
                  key: 'at',
                  label: 'Recorded',
                  render: (row) =>
                    new Date(row.at).toLocaleString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                },
              ]}
              rows={activityRows}
            />
          )
        )}
      </Card>

      <AddTaskModal
        open={adding}
        onClose={() => setAdding(false)}
        workOrderId={id}
        parts={parts}
        onCreated={reload}
      />
    </div>
  );
}

function emptyInlineTask() {
  return {
    title: '',
    durationMinutes: '60',
    qualifications: '',
    bayRequired: false,
    requirements: [],
  };
}

function InlineTaskCard({ index, task, parts, onChange, onRemove }) {
  const updateRequirement = (requirementIndex, patch) => {
    onChange({
      requirements: task.requirements.map((requirement, position) =>
        position === requirementIndex ? { ...requirement, ...patch } : requirement,
      ),
    });
  };

  const idPrefix = `wo-task-${index}`;
  return (
    <div className="task-draft-card">
      <div className="task-draft-head">
        <strong>Task {index + 1}</strong>
        <button
          type="button"
          className="link-button"
          aria-label={`Remove task ${index + 1}`}
          onClick={onRemove}
        >
          Remove
        </button>
      </div>

      <div className="form-row">
        <div>
          <label className="field-label" htmlFor={`${idPrefix}-title`}>
            Task title
          </label>
          <input
            id={`${idPrefix}-title`}
            className="field"
            value={task.title}
            onChange={(event) => onChange({ title: event.target.value })}
            required
          />
        </div>
        <div>
          <label className="field-label" htmlFor={`${idPrefix}-duration`}>
            Duration (minutes)
          </label>
          <input
            id={`${idPrefix}-duration`}
            className="field u-tabular"
            type="number"
            min="1"
            value={task.durationMinutes}
            onChange={(event) => onChange({ durationMinutes: event.target.value })}
            required
          />
        </div>
      </div>

      <label className="field-label" htmlFor={`${idPrefix}-qualifications`}>
        Qualification slots (name:count, comma separated)
      </label>
      <input
        id={`${idPrefix}-qualifications`}
        className="field"
        placeholder="Electrical:1, General:2"
        value={task.qualifications}
        onChange={(event) => onChange({ qualifications: event.target.value })}
      />

      <label className="checkbox-row" htmlFor={`${idPrefix}-bay`}>
        <input
          id={`${idPrefix}-bay`}
          type="checkbox"
          checked={task.bayRequired}
          onChange={(event) => onChange({ bayRequired: event.target.checked })}
        />
        Requires a maintenance bay
      </label>

      <label className="field-label">Parts requirements</label>
      <div className="part-list">
        {task.requirements.map((requirement, requirementIndex) => (
          <div className="part-row" key={requirementIndex}>
            <select
              className="field"
              value={requirement.partId}
              aria-label={`Task ${index + 1} part ${requirementIndex + 1}`}
              onChange={(event) =>
                updateRequirement(requirementIndex, { partId: event.target.value })
              }
            >
              <option value="">Select a part</option>
              {parts.map((part) => (
                <option key={part.id} value={part.id}>
                  {part.sku} / {part.name}
                </option>
              ))}
            </select>
            <input
              className="field u-tabular"
              type="number"
              min="1"
              value={requirement.quantity}
              aria-label={`Quantity for task ${index + 1} part ${requirementIndex + 1}`}
              onChange={(event) =>
                updateRequirement(requirementIndex, { quantity: event.target.value })
              }
            />
            <button
              type="button"
              className="line-remove"
              aria-label={`Remove part ${requirementIndex + 1} from task ${index + 1}`}
              onClick={() =>
                onChange({
                  requirements: task.requirements.filter(
                    (_, position) => position !== requirementIndex,
                  ),
                })
              }
            >
              ×
            </button>
          </div>
        ))}
      </div>
      {parts.length === 0 ? (
        <p className="section-hint">No catalog parts are recorded yet.</p>
      ) : (
        <button
          type="button"
          className="link-button part-add"
          aria-label={`Add part requirement for task ${index + 1}`}
          onClick={() =>
            onChange({
              requirements: [...task.requirements, { partId: '', quantity: '1' }],
            })
          }
        >
          Add part requirement
        </button>
      )}
    </div>
  );
}

function CreateWorkOrderModal({ open, onClose, refs, parts = [], onCreated }) {
  const clients = refs?.[0] ?? [];
  const aircraft = refs?.[1] ?? [];
  const [form, setForm] = useState({ clientId: '', aircraftId: '', title: '', priority: 'normal' });
  const [tasks, setTasks] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const eligible = useMemo(
    () =>
      aircraft.filter(
        (item) => String(item.clientId?.id ?? item.clientId) === String(form.clientId),
      ),
    [aircraft, form.clientId],
  );

  const updateTask = (index, patch) => {
    setTasks((current) =>
      current.map((task, position) =>
        position === index ? { ...task, ...patch } : task,
      ),
    );
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const created = await api.workOrders.create({
        clientId: form.clientId,
        aircraftId: form.aircraftId,
        title: form.title,
        priority: form.priority,
        ...(tasks.length
          ? { tasks: tasks.map((task) => buildTaskPayload(task, task.requirements)) }
          : {}),
      });
      setForm({ clientId: '', aircraftId: '', title: '', priority: 'normal' });
      setTasks([]);
      onClose();
      await onCreated(created);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title="New work order" micro="Maintenance" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label className="field-label" htmlFor="wo-client">
          Client
        </label>
        <select
          id="wo-client"
          className="field"
          value={form.clientId}
          onChange={(event) => setForm({ ...form, clientId: event.target.value, aircraftId: '' })}
          required
        >
          <option value="">Select a client</option>
          {clients.map((client) => (
            <option key={client.id} value={client.id}>
              {client.displayName}
            </option>
          ))}
        </select>

        <label className="field-label" htmlFor="wo-aircraft">
          Aircraft
        </label>
        <select
          id="wo-aircraft"
          className="field"
          value={form.aircraftId}
          onChange={(event) => setForm({ ...form, aircraftId: event.target.value })}
          required
          disabled={!form.clientId}
        >
          <option value="">Select an aircraft</option>
          {eligible.map((item) => (
            <option key={item.id} value={item.id}>
              {item.registration} · {item.model}
            </option>
          ))}
        </select>

        <label className="field-label" htmlFor="wo-title">
          Title
        </label>
        <input
          id="wo-title"
          className="field"
          value={form.title}
          onChange={(event) => setForm({ ...form, title: event.target.value })}
          required
        />

        <label className="field-label" htmlFor="wo-priority">
          Priority
        </label>
        <select
          id="wo-priority"
          className="field"
          value={form.priority}
          onChange={(event) => setForm({ ...form, priority: event.target.value })}
        >
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High</option>
          <option value="urgent">Urgent</option>
        </select>

        <div className="task-draft-section">
          <div className="task-draft-section-head">
            <div>
              <span className="field-label">Tasks (optional)</span>
              <p className="field-hint">
                Add initial tasks now, or leave empty and add them on the work order later.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setTasks((current) => [...current, emptyInlineTask()])}
            >
              Add task
            </button>
          </div>
          {tasks.length === 0 ? (
            <p className="field-hint">No tasks added yet.</p>
          ) : (
            <div className="task-draft-list">
              {tasks.map((task, index) => (
                <InlineTaskCard
                  key={index}
                  index={index}
                  task={task}
                  parts={parts}
                  onChange={(patch) => updateTask(index, patch)}
                  onRemove={() =>
                    setTasks((current) => current.filter((_, position) => position !== index))
                  }
                />
              ))}
            </div>
          )}
        </div>

        {error ? <p className="form-error">{error}</p> : null}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Create work order'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function WorkOrdersPage() {
  const role = useViewerRole();
  const canWrite = canManageRecords(role);
  const navigate = useNavigate();
  const { workOrderId, taskId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get('q') ?? '';
  const filter = searchParams.get('status') ?? 'All';
  const [creating, setCreating] = useState(false);
  const [pageSize, setPageSize] = useState(200);

  const updateListParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === 'All') {
        next.delete(key);
      } else {
        next.set(key, value);
      }
    }
    setSearchParams(next, { replace: true });
  };

  const list = useResource(
    () =>
      api.workOrders.listPage({
        search: query.trim() || undefined,
        status: filter === 'All' ? undefined : filter,
        limit: pageSize,
      }),
    [query, filter, pageSize],
  );
  const refs = useResource(() => Promise.all([api.clients.list(), api.aircraft.list()]), []);
  const partsCatalog = useResource(() => api.parts.list(), []);
  const orders = list.data?.data ?? [];
  const ordersTotal = list.data?.meta?.total ?? orders.length;
  const listedKey = orders.map((row) => row.id).join(',');
  const availability = useResource(
    () =>
      listedKey
        ? api.workOrders.availabilityBatch(listedKey.split(','))
        : Promise.resolve([]),
    [listedKey],
  );

  if (workOrderId && taskId) {
    return (
      <TaskView
        id={taskId}
        onBack={() => navigate(`/work-orders/${workOrderId}`)}
      />
    );
  }

  if (workOrderId) {
    return (
      <WorkOrderView
        id={workOrderId}
        onBack={() => navigate('/work-orders')}
        parts={partsCatalog.data ?? []}
      />
    );
  }

  const alertByOrder = new Map(
    (availability.data ?? []).map((row) => [String(row.workOrderId), row]),
  );
  const filters = ['All', 'draft', 'open', 'scheduled', 'in_progress', 'completed'];

  const alertForOrder = (id) => {
    const row = alertByOrder.get(String(id));
    if (!row) {
      return undefined;
    }
    if (row.conflictCount > 0) {
      return `${row.conflictCount} task conflict${row.conflictCount === 1 ? '' : 's'}`;
    }
    if (row.uncheckedCount > 0) {
      return `${row.uncheckedCount} task${row.uncheckedCount === 1 ? '' : 's'} unchecked`;
    }
    return undefined;
  };

  return (
    <div className="page">
      <PageHeader
        breadcrumb="Maintenance / Work Orders"
        title="Work orders"
        context="Searchable job list across all open and recent maintenance work"
        actions={
          canWrite ? (
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              New work order
            </button>
          ) : null
        }
      />

      <div className="toolbar">
        <input
          className="field search"
          placeholder="Search by ID, title or description"
          value={query}
          onChange={(event) => updateListParams({ q: event.target.value })}
        />
        <div className="filter-row">
          {filters.map((item) => (
            <button
              key={item}
              type="button"
              className={`chip ${filter === item ? 'is-active' : ''}`.trim()}
              onClick={() => updateListParams({ status: item })}
            >
              {item === 'All' ? 'All' : LABELS[item]}
            </button>
          ))}
        </div>
      </div>

      {list.status === 'ready' ? (
        <p className="section-hint list-count">
          Showing {orders.length} of {ordersTotal} work order{ordersTotal === 1 ? '' : 's'}
          {query ? ` matching “${query}”` : ''}
        </p>
      ) : null}

      <Card>
        {list.status === 'loading' ? <p className="loading-line">Loading work orders…</p> : null}

        {list.status === 'error' ? (
          <Alert
            tone="conflict"
            title="Could not load work orders"
            action={
              <button type="button" className="link-button" onClick={list.reload}>
                Retry
              </button>
            }
          >
            {list.error?.message}
          </Alert>
        ) : null}

        {list.status === 'ready' ? (
          orders.length === 0 ? (
            <EmptyState title="No work orders match">
              Create a work order against a client aircraft, or clear the filters.
            </EmptyState>
          ) : (
            <div className="strip-list">
              {orders.map((order) => (
                <FlightStrip
                  key={order.id}
                  code={order.code}
                  title={order.title}
                  meta={`${order.aircraftId?.registration ?? '—'} · ${order.clientId?.displayName ?? '—'}`}
                  time={`${order.completedTaskCount}/${order.taskCount} tasks`}
                  status={LABELS[order.status] ?? order.status}
                  tone={TONES[order.status] ?? 'requested'}
                  alert={alertForOrder(order.id)}
                  onClick={() => navigate(`/work-orders/${order.id}`)}
                />
              ))}
            </div>
          )
        ) : null}

        {list.status === 'ready' && orders.length < ordersTotal ? (
          <div className="load-more">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setPageSize((size) => size + 200)}
            >
              Load more work orders ({ordersTotal - orders.length} remaining)
            </button>
          </div>
        ) : null}
      </Card>

      <CreateWorkOrderModal
        open={creating}
        onClose={() => setCreating(false)}
        refs={refs.data}
        parts={partsCatalog.data ?? []}
        onCreated={(created) => {
          list.reload();
          navigate(`/work-orders/${created.id}`);
        }}
      />
    </div>
  );
}
