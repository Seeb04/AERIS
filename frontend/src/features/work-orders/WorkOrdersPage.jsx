import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { api } from '../../shared/api.js';
import AssignmentChip from '../../shared/AssignmentChip.jsx';
import TimeCapsule from '../../shared/TimeCapsule.jsx';
import { useViewerRole } from '../../shared/auth.jsx';
import { money } from '../../shared/format.js';
import {
  canAdvanceTask,
  canManageRecords,
} from '../../shared/permissions.js';
import {
  FACILITY_WORKING_HOURS_LABEL,
  fitsFacilityWorkingHours,
  formatDateTime as formatWhen,
  formatTime,
  fromFacilityInput,
} from '../../shared/time.js';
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
  BlockSkeleton,
  TableSkeleton,
  Tabs,
} from '../../shared/ui.jsx';

import FeasibilityPanel from './FeasibilityPanel.jsx';
import TaskFormFields, { emptyTaskForm, parseTaskForm } from './TaskFormFields.jsx';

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

const PRIORITY_LABELS = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
};

const BOOKING_LOCKED_FIELDS = [
  'durationMinutes',
  'windowStart',
  'windowEnd',
  'bayRequired',
  'qualifications',
  'parts',
];

function Status({ value }) {
  return <StatusTag tone={TONES[value] ?? 'requested'}>{LABELS[value] ?? value}</StatusTag>;
}

const SUPPLY_MARKUP_PERCENT = 15;
const ACTIVITY_PAGE_SIZE = 50;

function supplyPriceMinor(part) {
  const purchaseCostMinor = part?.purchaseCostMinor ?? 0;
  if (purchaseCostMinor > 0) {
    return Math.round(purchaseCostMinor * (1 + SUPPLY_MARKUP_PERCENT / 100));
  }
  return part?.defaultBillingPriceMinor ?? 0;
}

function taskIdOf(assignment) {
  return String(assignment?.taskId?.id ?? assignment?.taskId ?? '');
}

function approvedBookingFor(taskId, schedules) {
  const matches = [];
  for (const schedule of schedules ?? []) {
    if (schedule.status !== 'approved') {
      continue;
    }
    for (const assignment of schedule.assignments ?? []) {
      if (assignment.status !== 'approved' || taskIdOf(assignment) !== String(taskId)) {
        continue;
      }
      matches.push({ ...assignment, schedule });
    }
  }
  matches.sort(
    (left, right) =>
      new Date(right.schedule.approvedAt ?? 0) - new Date(left.schedule.approvedAt ?? 0),
  );
  return matches[0] ?? null;
}

function liveBookingFor(taskId, schedules, task) {
  if (task && ['completed', 'cancelled'].includes(task.status)) {
    return null;
  }
  return approvedBookingFor(taskId, schedules);
}

function latestProposalFor(taskId, schedules) {
  const matches = [];
  for (const schedule of schedules ?? []) {
    if (schedule.status !== 'proposed') {
      continue;
    }
    for (const assignment of schedule.assignments ?? []) {
      if (assignment.status === 'superseded' || taskIdOf(assignment) !== String(taskId)) {
        continue;
      }
      matches.push({ ...assignment, schedule });
    }
  }
  matches.sort(
    (left, right) =>
      new Date(right.schedule.createdAt ?? 0) - new Date(left.schedule.createdAt ?? 0),
  );
  return matches[0] ?? null;
}

function technicianNames(assignment) {
  return (assignment?.technicianIds ?? []).map(
    (technician) => technician?.name ?? technician?.code ?? String(technician),
  );
}

function chipForTask(task, schedules) {
  if (task.status === 'completed') {
    return { state: 'completed' };
  }
  if (task.status === 'cancelled') {
    return null;
  }
  if (task.status === 'in_progress') {
    return { state: 'in_progress', progress: task.progressPercent ?? 0 };
  }
  const live = liveBookingFor(task.id, schedules, task);
  if (live) {
    return { state: 'booked', at: live.startAt, technician: technicianNames(live)[0] ?? null };
  }
  const proposal = latestProposalFor(task.id, schedules);
  if (proposal) {
    return { state: 'proposed', at: proposal.startAt };
  }
  return { state: 'unassigned' };
}

function chipKey(task, schedules) {
  if (task.status === 'completed') return 'completed';
  if (task.status === 'cancelled') return 'cancelled';
  if (task.status === 'in_progress') return 'in_progress';
  const live = liveBookingFor(task.id, schedules, task);
  if (live) return 'booked';
  return latestProposalFor(task.id, schedules) ? 'proposed' : 'unassigned';
}

function ConfirmButton({
  label,
  confirmLabel = 'Confirm',
  busy = false,
  disabled = false,
  className = 'btn btn-secondary',
  onConfirm,
}) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button
        type="button"
        className={className}
        disabled={busy || disabled}
        onClick={() => setConfirming(true)}
      >
        {label}
      </button>
    );
  }
  return (
    <span className="row-actions">
      <button
        type="button"
        className="btn btn-primary"
        disabled={busy}
        onClick={async () => {
          await onConfirm();
          setConfirming(false);
        }}
      >
        {confirmLabel}
      </button>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={busy}
        onClick={() => setConfirming(false)}
      >
        Keep
      </button>
    </span>
  );
}

function startVarianceLabel(plannedStart, actualStart) {
  if (!plannedStart || !actualStart) {
    return '—';
  }
  const minutes = Math.round(
    (new Date(actualStart).getTime() - new Date(plannedStart).getTime()) / 60000,
  );
  if (minutes === 0) {
    return 'On time';
  }
  return minutes > 0 ? `${minutes} min late` : `${-minutes} min early`;
}

function taskDraftFromTask(task) {
  return {
    durationMinutes: task.durationMinutes,
    windowStart: task.windowStart ?? null,
    windowEnd: task.windowEnd ?? null,
    bayRequired: Boolean(task.bayRequired),
    qualificationRequirements: task.qualificationRequirements ?? [],
    parts: (task.parts ?? [])
      .map((item) => ({
        partId: String(item.partId?.id ?? item.partId?._id ?? item.partId ?? ''),
        requiredQty: item.requiredQty,
      }))
      .filter((item) => item.partId && item.requiredQty > 0),
  };
}

function TaskFormModal({
  heading,
  submitLabel,
  initialForm,
  excludeTaskId = null,
  lockedFields = [],
  lockNote = '',
  parts = [],
  onClose,
  onSubmit,
}) {
  const [form, setForm] = useState(initialForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [showErrors, setShowErrors] = useState(false);
  const [feasibility, setFeasibility] = useState(null);
  const reference = useResource(() => api.reference.qualifications(), []);
  const { payload, errors } = parseTaskForm(form);

  const submit = async (event) => {
    event.preventDefault();
    setShowErrors(true);
    if (errors.length > 0) {
      setError(errors[0]);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(payload, feasibility);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open title={heading} micro="Maintenance" onClose={onClose}>
      <form className="form-grid" onSubmit={submit} noValidate>
        <TaskFormFields
          form={form}
          onChange={setForm}
          qualifications={reference.data ?? []}
          qualificationsFailed={reference.status === 'error'}
          parts={parts}
          lockedFields={lockedFields}
          lockNote={lockNote}
          titleLabel="Task title"
        />
        <FeasibilityPanel
          draft={errors.length === 0 ? payload : null}
          excludeTaskId={excludeTaskId}
          onResult={setFeasibility}
        />
        {showErrors && errors.length > 0 ? (
          <p className="form-error">{errors.join(' ')}</p>
        ) : null}
        {error ? <p className="form-error">{error}</p> : null}
        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function TaskView({ id, onBack, parts = [] }) {
  const role = useViewerRole();
  const canWrite = canManageRecords(role);
  const canAdvance = canAdvanceTask(role);
  const { status, data: task, error, reload } = useResource(() => api.tasks.get(id), [id]);
  const workOrderId = task?.workOrderId?.id ?? task?.workOrderId;
  const relatedTasks = useResource(
    () => (workOrderId ? api.workOrders.tasks(workOrderId) : Promise.resolve([])),
    [workOrderId],
  );
  const schedules = useResource(
    () => api.schedules.list({ taskId: id, status: 'approved,proposed' }),
    [id],
  );
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [prerequisiteId, setPrerequisiteId] = useState('');
  const [prereqSaving, setPrereqSaving] = useState(false);
  const [progressInput, setProgressInput] = useState('');
  const [progressSaving, setProgressSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState(null);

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

  const saveProgress = async () => {
    const value = Number(progressInput);
    if (!Number.isInteger(value) || value < 1 || value > 99) {
      setActionError('Progress must be a whole number from 1 to 99.');
      return;
    }
    setProgressSaving(true);
    setActionError(null);
    try {
      await api.tasks.progress(id, value);
      await reload();
    } catch (failure) {
      setActionError(failure.message);
    } finally {
      setProgressSaving(false);
    }
  };

  if (status === 'loading') {
    return <BlockSkeleton />;
  }
  if (status === 'error') {
    return (
      <Alert tone="conflict" title="Could not load the task">
        {error?.message}
      </Alert>
    );
  }

  const workOrder = task.workOrderId;
  const scheduleList = schedules.data ?? [];
  const liveBooking = liveBookingFor(id, scheduleList, task);
  const agreedBooking = approvedBookingFor(id, scheduleList);
  const proposal = latestProposalFor(id, scheduleList);
  const isClosed = ['completed', 'cancelled'].includes(task.status);
  const liveTeam = liveBooking ? technicianNames(liveBooking) : [];
  const agreedTeam = agreedBooking ? technicianNames(agreedBooking) : [];
  const hasStarted = Boolean(task.startedAt);
  const showTiming = Boolean(agreedBooking && (liveBooking || hasStarted));
  let actualDuration = '—';
  if (task.startedAt && task.completedAt) {
    const minutes = Math.round(
      (new Date(task.completedAt).getTime() - new Date(task.startedAt).getTime()) / 60000,
    );
    actualDuration = `${minutes} min (planned ${task.durationMinutes} min)`;
  }
  const progressValue =
    progressInput === '' ? String(task.progressPercent ?? 50) : progressInput;

  return (
    <div className="page">
      <button type="button" className="back-link" onClick={onBack}>
        ← Back to tasks
      </button>
      <PageHeader
        breadcrumb={`Work Orders / ${workOrder?.code ?? ''} / ${task.code}`}
        title={task.title}
        context={`${task.code} · ${task.durationMinutes} minutes`}
        actions={
          <span className="row-actions">
            {canWrite && !isClosed ? (
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={() => setEditing(true)}
              >
                Edit task
              </button>
            ) : null}
            <Status value={task.status} />
          </span>
        }
      />

      {actionError ? (
        <Alert tone="conflict" title="The task update was rejected">
          {actionError}
        </Alert>
      ) : null}

      {notice ? (
        <Alert tone="info" title="Task updated">
          {notice}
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
                {task.windowStart
                  ? `${formatWhen(task.windowStart)} → ${formatWhen(task.windowEnd)}`
                  : 'Not requested'}
              </dd>
            </div>
            <div>
              <dt>Bay required</dt>
              <dd>{task.bayRequired ? 'Yes' : 'No'}</dd>
            </div>
            {task.description ? (
              <div>
                <dt>Description</dt>
                <dd>{task.description}</dd>
              </div>
            ) : null}
            <div>
              <dt>Prerequisites</dt>
              <dd>
                {task.prerequisites?.length ? (
                  <span className="prereq-chips">
                    {task.prerequisites.map((item) => (
                      <span className="prereq-chip" key={item.id ?? item.code}>
                        <span className="u-mono">{item.code}</span>
                        {canWrite && !isClosed ? (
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
                {canWrite && !isClosed ? (
                  <span className="prereq-add">
                    <select
                      className="field"
                      aria-label="Add prerequisite"
                      value={prerequisiteId}
                      disabled={Boolean(liveBooking)}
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
                      disabled={!prerequisiteId || prereqSaving || Boolean(liveBooking)}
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
                    {liveBooking ? (
                      <span className="card-footnote">
                        Reschedule the booking before adding prerequisites.
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>Progress</dt>
              <dd className="u-tabular">{task.progressPercent}%</dd>
            </div>
          </dl>

          {task.status === 'in_progress' && canAdvance ? (
            <div className="form-inline-actions">
              <label className="field-label" htmlFor="task-progress-input">
                Update progress
              </label>
              <input
                id="task-progress-input"
                className="field u-tabular"
                type="number"
                min="1"
                max="99"
                value={progressValue}
                onChange={(event) => setProgressInput(event.target.value)}
                aria-label="Progress percent"
              />
              <button
                type="button"
                className="btn btn-secondary btn-small"
                disabled={progressSaving}
                onClick={saveProgress}
              >
                Update progress
              </button>
            </div>
          ) : null}

          <div className="form-actions">
            {canAdvance && (task.status === 'pending' || task.status === 'scheduled') && liveBooking ? (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => transition('in_progress')}
              >
                Start work
              </button>
            ) : null}
            {canAdvance && (task.status === 'pending' || task.status === 'scheduled') && !liveBooking ? (
              <span className="section-hint">A live booking is required before work can start.</span>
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
              <ConfirmButton
                label="Cancel"
                confirmLabel="Confirm cancel"
                busy={busy}
                onConfirm={() => transition('cancelled')}
              />
            ) : null}
          </div>
        </Card>

        <Card>
          <SectionHeader title="Assignment" hint="The live booking or the best available slot" />
          {isClosed ? (
            agreedBooking ? (
              <dl className="detail-list">
                <div>
                  <dt>Booked slot</dt>
                  <dd className="u-mono">
                    {formatWhen(agreedBooking.startAt)} → {formatWhen(agreedBooking.endAt)}
                  </dd>
                </div>
                <div>
                  <dt>Technicians</dt>
                  <dd>{agreedTeam.join(', ') || 'None'}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>
                    <Status value={task.status} />
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="card-footnote">No approved booking is recorded for this task.</p>
            )
          ) : liveBooking ? (
            <>
              <dl className="detail-list">
                <div>
                  <dt>Booked slot</dt>
                  <dd className="u-mono">
                    {formatWhen(liveBooking.startAt)} → {formatWhen(liveBooking.endAt)}
                  </dd>
                </div>
                <div>
                  <dt>Technicians</dt>
                  <dd>{liveTeam.join(', ') || 'None'}</dd>
                </div>
                <div>
                  <dt>Bay</dt>
                  <dd>{liveBooking.bayId?.code ?? 'None'}</dd>
                </div>
                <div>
                  <dt>Schedule</dt>
                  <dd>
                    <span className="u-mono">
                      {String(liveBooking.schedule.id).slice(-6).toUpperCase()}
                    </span>{' '}
                    <StatusTag tone="approved">Approved</StatusTag>
                  </dd>
                </div>
              </dl>
              {canWrite ? (
                <div className="form-actions">
                  <Link
                    className="btn btn-secondary btn-small"
                    to={`/scheduling?task=${id}&reschedule=1`}
                  >
                    Reschedule
                  </Link>
                </div>
              ) : null}
            </>
          ) : proposal ? (
            <>
              <dl className="detail-list">
                <div>
                  <dt>Proposed slot</dt>
                  <dd className="u-mono">
                    {formatWhen(proposal.startAt)} → {formatWhen(proposal.endAt)}
                  </dd>
                </div>
                <div>
                  <dt>Technicians</dt>
                  <dd>{technicianNames(proposal).join(', ') || 'None'}</dd>
                </div>
                <div>
                  <dt>Bay</dt>
                  <dd>{proposal.bayId?.code ?? 'None'}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>
                    <StatusTag tone="proposed">Awaiting approval</StatusTag>
                  </dd>
                </div>
              </dl>
              {canWrite ? (
                <div className="form-actions">
                  <Link
                    className="btn btn-secondary btn-small"
                    to={`/scheduling?task=${id}&reschedule=1`}
                  >
                    Reschedule
                  </Link>
                  <Link className="btn btn-secondary btn-small" to="/scheduling?tab=Proposals">
                    Review proposal
                  </Link>
                </div>
              ) : null}
            </>
          ) : (
            <>
              <FeasibilityPanel
                draft={taskDraftFromTask(task)}
                excludeTaskId={task.id}
              />
              {canWrite ? (
                <div className="form-actions">
                  <Link
                    className="btn btn-primary btn-small"
                    to={`/scheduling?task=${id}&assign=1`}
                  >
                    Schedule task
                  </Link>
                </div>
              ) : null}
            </>
          )}
        </Card>

        {showTiming ? (
          <Card>
            <SectionHeader title="Timing" hint="Planned slot against what actually happened" />
            <dl className="detail-list">
              <div>
                <dt>Planned slot</dt>
                <dd className="u-mono">
                  {formatWhen(agreedBooking.startAt)} → {formatTime(agreedBooking.endAt)}
                </dd>
              </div>
              <div>
                <dt>Started (actual)</dt>
                <dd className="u-mono">{task.startedAt ? formatWhen(task.startedAt) : '—'}</dd>
              </div>
              <div>
                <dt>Finished (actual)</dt>
                <dd className="u-mono">{task.completedAt ? formatWhen(task.completedAt) : '—'}</dd>
              </div>
              <div>
                <dt>Start variance</dt>
                <dd>{startVarianceLabel(agreedBooking.startAt, task.startedAt)}</dd>
              </div>
              <div>
                <dt>Actual duration</dt>
                <dd>{actualDuration}</dd>
              </div>
            </dl>
          </Card>
        ) : null}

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
          </dl>
          {task.parts?.length ? (
            <DataTable
              columns={[
                {
                  key: 'sku',
                  label: 'Part',
                  render: (row) => (
                    <span className="u-mono">{row.partId?.sku ?? '—'}</span>
                  ),
                },
                { key: 'requiredQty', label: 'Required', align: 'right' },
                { key: 'reservedQty', label: 'Reserved', align: 'right' },
                { key: 'issuedQty', label: 'Issued', align: 'right' },
              ]}
              rows={task.parts}
            />
          ) : (
            <p className="card-footnote">No parts required.</p>
          )}
        </Card>
      </div>

      {editing ? (
        <TaskFormModal
          heading="Edit task"
          submitLabel="Save task"
          initialForm={emptyTaskForm(task)}
          excludeTaskId={task.id}
          lockedFields={liveBooking ? BOOKING_LOCKED_FIELDS : []}
          lockNote={
            liveBooking
              ? 'Cancel or reschedule the booking before changing timing, requirements or parts.'
              : ''
          }
          parts={parts}
          onClose={() => setEditing(false)}
          onSubmit={async (payload) => {
            await api.tasks.update(id, payload);
            setEditing(false);
            await reload();
            setNotice(`${task.code} updated.`);
          }}
        />
      ) : null}
    </div>
  );
}

function activityLabel(row) {
  const meta = row.metadata ?? {};
  const code = meta.taskCode ?? meta.code;
  switch (row.action) {
    case 'work_order.created':
      return 'Work order created';
    case 'work_order.opened':
      return 'Work order opened';
    case 'work_order.completed':
      return 'Work order completed';
    case 'work_order.cancelled':
      return 'Work order cancelled';
    case 'task.created':
      return `${code ?? 'Task'} created`;
    case 'task.updated':
      return `${code ?? 'Task'} updated`;
    case 'task.started':
      return `${code ?? 'Task'} started`;
    case 'task.completed':
      return `${code ?? 'Task'} completed`;
    case 'task.cancelled':
      return `${code ?? 'Task'} cancelled`;
    case 'task.progress_updated':
      return `${code ?? 'Task'} progress ${meta.progressPercent ?? ''}%`;
    case 'task.prerequisites_updated':
      return `${code ?? 'Task'} prerequisites updated`;
    case 'schedule.approved':
      return 'Schedule approved';
    case 'schedule.rescheduled':
      return 'Schedule rescheduled';
    case 'schedule.repair_proposed':
      return 'Repair proposed';
    case 'parts.issued':
      return 'Parts issued';
    case 'parts.released':
      return 'Parts released';
    default: {
      const text = String(row.action ?? '').replace(/[._]/g, ' ');
      return text ? text[0].toUpperCase() + text.slice(1) : 'Event';
    }
  }
}

function activityDetails(row) {
  const meta = row.metadata ?? {};
  const bits = [];
  if (row.action === 'work_order.created') {
    if (meta.code) bits.push(meta.code);
    if (meta.taskCount != null) bits.push(`${meta.taskCount} task${meta.taskCount === 1 ? '' : 's'}`);
    return bits.join(' · ');
  }
  if (row.action.startsWith('work_order.')) {
    return meta.code ?? '';
  }
  if (row.action.startsWith('task.')) {
    if (meta.title) bits.push(meta.title);
    if (meta.fields?.length) bits.push(`changed ${meta.fields.join(', ')}`);
    if (row.action === 'task.progress_updated' && meta.progressPercent != null) {
      bits.push(`${meta.progressPercent}%`);
    }
    if (row.action === 'task.prerequisites_updated' && Array.isArray(meta.prerequisites)) {
      bits.push(`${meta.prerequisites.length} prerequisite${meta.prerequisites.length === 1 ? '' : 's'}`);
    }
    return bits.join(' · ');
  }
  if (meta.taskCode) bits.push(meta.taskCode);
  if (meta.startAt && meta.endAt) {
    bits.push(`${formatWhen(meta.startAt)} → ${formatTime(meta.endAt)}`);
  }
  if (meta.kind && row.action === 'schedule.approved') bits.push(meta.kind);
  if (meta.assigned != null && row.action === 'schedule.approved') {
    bits.push(`${meta.assigned} booking${meta.assigned === 1 ? '' : 's'}`);
    if (meta.manual) bits.push('manual');
  }
  if (meta.changedTaskCount != null && row.action === 'schedule.repair_proposed') {
    bits.push(`${meta.changedTaskCount} move${meta.changedTaskCount === 1 ? '' : 's'}`);
  }
  if (Array.isArray(meta.released) && meta.released.length) {
    bits.push(
      meta.released
        .map((item) => `${item.quantity} × ${item.sku ?? item.partId}`)
        .join(', '),
    );
  }
  if (row.action === 'parts.issued') {
    bits.push(`${meta.quantity ?? 0} × ${meta.sku ?? meta.partId ?? 'part'}`);
  }
  return bits.join(' · ');
}

function WorkOrderView({ id, onBack, parts }) {
  const role = useViewerRole();
  const canWrite = canManageRecords(role);
  const { status, data, error, reload } = useResource(
    () =>
      Promise.all([
        api.workOrders.get(id),
        api.workOrders.tasks(id),
        api.schedules.list({ status: 'approved,proposed' }),
      ]),
    [id],
  );
  const [tab, setTab] = useState('Tasks');
  const [activity, setActivity] = useState({
    status: 'loading',
    items: [],
    meta: null,
    error: null,
  });
  const [loadingMoreActivity, setLoadingMoreActivity] = useState(false);
  const [activityMoreError, setActivityMoreError] = useState(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const [rescheduleStep, setRescheduleStep] = useState(null);
  const [reschedulePlan, setReschedulePlan] = useState(null);
  const [rescheduleError, setRescheduleError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [taskNotice, setTaskNotice] = useState(null);

  useEffect(() => {
    if (!notice) {
      return undefined;
    }
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (tab !== 'Activity') {
      return undefined;
    }
    let cancelled = false;
    setActivity({ status: 'loading', items: [], meta: null, error: null });
    setLoadingMoreActivity(false);
    setActivityMoreError(null);
    api.workOrders
      .activity(id, { limit: ACTIVITY_PAGE_SIZE, offset: 0 })
      .then((payload) => {
        if (cancelled) {
          return;
        }
        setActivity({
          status: 'ready',
          items: payload?.data ?? [],
          meta: payload?.meta ?? null,
          error: null,
        });
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }
        setActivity({ status: 'error', items: [], meta: null, error });
      });
    return () => {
      cancelled = true;
    };
  }, [id, tab]);

  if (status === 'loading') {
    return <BlockSkeleton />;
  }
  if (status === 'error') {
    return (
      <Alert tone="conflict" title="Could not load the work order">
        {error?.message}
      </Alert>
    );
  }

  const [order, tasks, schedules] = data;
  const scheduleList = schedules ?? [];
  const completed = tasks.filter((task) => task.status === 'completed').length;
  const cancelled = tasks.filter((task) => task.status === 'cancelled').length;
  const active = tasks.length - cancelled;
  const activeOpen = tasks.filter(
    (task) => !['completed', 'cancelled'].includes(task.status),
  );
  const openTasks = activeOpen.length;
  const allClosed = openTasks === 0;
  const pendingTasks = tasks.filter((task) => task.status === 'pending');
  const bookedCount = tasks.filter(
    (task) => chipKey(task, scheduleList) === 'booked' || chipKey(task, scheduleList) === 'in_progress',
  ).length;
  const isClosed = ['completed', 'cancelled'].includes(order.status);
  const reschedulableBookings = tasks.filter(
    (task) =>
      ['pending', 'scheduled'].includes(task.status) &&
      liveBookingFor(task.id, scheduleList, task),
  );
  const requestedWindow =
    order.requestedStart || order.requestedEnd
      ? `${order.requestedStart ? formatWhen(order.requestedStart) : '…'} → ${
          order.requestedEnd ? formatWhen(order.requestedEnd) : '…'
        }`
      : 'Not set';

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

  const failureText = (failure) => {
    const detailText = Array.isArray(failure.details) ? failure.details.join(' · ') : '';
    return detailText ? `${failure.message}: ${detailText}` : failure.message;
  };

  const openRescheduleConfirm = () => {
    setRescheduleStep('confirm');
    setReschedulePlan(null);
    setRescheduleError(null);
  };

  const closeReschedule = () => {
    if (rescheduling) {
      return;
    }
    setRescheduleStep(null);
    setReschedulePlan(null);
    setRescheduleError(null);
  };

  const loadReschedulePlan = async () => {
    setRescheduling(true);
    setRescheduleError(null);
    try {
      const plan = await api.workOrders.reschedulePreview(id);
      setReschedulePlan(plan);
      setRescheduleStep('preview');
    } catch (failure) {
      setRescheduleError(failureText(failure));
    } finally {
      setRescheduling(false);
    }
  };

  const applyReschedulePlan = async () => {
    setRescheduling(true);
    setRescheduleError(null);
    setNotice(null);
    try {
      const result = await api.workOrders.rescheduleAll(id, reschedulePlan?.moved);
      const count = result?.count ?? 0;
      setNotice(
        count > 0
          ? `${count} task${count === 1 ? '' : 's'} rescheduled to the next future slots.`
          : 'Every booked task is already in the future.',
      );
      setRescheduleStep(null);
      setReschedulePlan(null);
      await reload();
    } catch (failure) {
      if (failure.code === 'STALE_RESCHEDULE_PLAN') {
        try {
          const plan = await api.workOrders.reschedulePreview(id);
          setReschedulePlan(plan);
          setRescheduleStep('preview');
          setRescheduleError(failure.message);
        } catch (refreshFailure) {
          setReschedulePlan(null);
          setRescheduleStep('confirm');
          setRescheduleError(failureText(refreshFailure));
        }
        return;
      }
      setRescheduleError(failureText(failure));
    } finally {
      setRescheduling(false);
    }
  };

  const firstPending = pendingTasks[0] ?? null;

  const loadMoreActivity = async () => {
    setLoadingMoreActivity(true);
    setActivityMoreError(null);
    try {
      const payload = await api.workOrders.activity(id, {
        limit: ACTIVITY_PAGE_SIZE,
        offset: activity.items.length,
      });
      setActivity((current) => ({
        ...current,
        items: [...current.items, ...(payload?.data ?? [])],
        meta: payload?.meta ?? current.meta,
      }));
    } catch (failure) {
      setActivityMoreError(failure.message);
    } finally {
      setLoadingMoreActivity(false);
    }
  };

  const activityRemaining = Math.max(
    0,
    (activity.meta?.count ?? activity.items.length) - activity.items.length,
  );

  return (
    <div className="page">
      <button type="button" className="back-link" onClick={onBack}>
        ← All work orders
      </button>
      <PageHeader
        breadcrumb={`Work Orders / ${order.code}`}
        title={order.title}
        actions={<Status value={order.status} />}
      />

      <div className="work-order-meta">
        <span className="work-order-priority">
          Priority:{' '}
          <strong>{PRIORITY_LABELS[order.priority] ?? order.priority ?? 'Normal'}</strong>
        </span>
        {order.requestedStart && order.requestedEnd ? (
          <TimeCapsule
            compact
            label="Requested window"
            tone="plain"
            startAt={order.requestedStart}
            endAt={order.requestedEnd}
          />
        ) : (
          <span className="section-hint">
            Requested window: <span className="u-mono">{requestedWindow}</span>
          </span>
        )}
      </div>

      {actionError ? (
        <Alert tone="conflict" title="The transition was rejected">
          {actionError}
        </Alert>
      ) : null}

      {notice ? (
        <Alert
          tone="info"
          title="Work order updated"
          action={
            <button
              type="button"
              className="link-button"
              aria-label="Dismiss notice"
              onClick={() => setNotice(null)}
            >
              ×
            </button>
          }
        >
          {notice}
        </Alert>
      ) : null}

      {taskNotice ? (
        <Alert
          tone="info"
          title="Task created"
          action={
            <Link
              className="btn btn-secondary btn-small"
              to={`/scheduling?task=${taskNotice.taskId}&assign=1`}
            >
              Schedule task
            </Link>
          }
        >
          {taskNotice.code} created.
          {taskNotice.reasons?.length
            ? ` Assignment check: ${taskNotice.reasons.join(' · ')}`
            : ''}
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
          <span className="summary-value u-tabular">
            {completed}/{active} done
            {cancelled > 0 ? ` · ${cancelled} cancelled` : ''}
          </span>
        </div>
        <div>
          <span className="summary-label">Booked</span>
          <span className="summary-value u-tabular">
            {bookedCount}/{active}
          </span>
        </div>
      </Card>

      <div className="form-actions work-order-actions">
        {canWrite && !isClosed && reschedulableBookings.length > 0 ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={rescheduling || busy}
            onClick={openRescheduleConfirm}
          >
            Reschedule all tasks
          </button>
        ) : null}
        {canWrite && order.status === 'draft' ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => transition('open')}
          >
            Open work order
          </button>
        ) : null}
        {canWrite && !isClosed && allClosed && ['open', 'scheduled', 'in_progress'].includes(order.status) ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => transition('completed')}
          >
            Complete work order
          </button>
        ) : null}
        {canWrite && !isClosed ? (
          <ConfirmButton
            label="Cancel"
            confirmLabel="Confirm cancel"
            busy={busy}
            onConfirm={() => transition('cancelled')}
          />
        ) : null}
      </div>

      {openTasks > 0 ? (
        <p className="section-hint">
          {openTasks} task{openTasks === 1 ? '' : 's'} still open — start a task from its task
          page.
        </p>
      ) : null}

      {pendingTasks.length > 0 && !isClosed ? (
        <p className="section-hint">
          {pendingTasks.length} task{pendingTasks.length === 1 ? '' : 's'} not scheduled yet.{' '}
          {firstPending && canWrite ? (
            <Link
              className="link-button"
              to={`/scheduling?task=${firstPending.id}&assign=1`}
            >
              Schedule task
            </Link>
          ) : null}{' '}
          {canWrite && order.status === 'open' ? (
            <Link className="link-button" to={`/scheduling?workOrder=${id}`}>
              Generate proposal
            </Link>
          ) : null}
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
                canWrite && !isClosed ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setAdding(true)}
                  >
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
                  const chip = chipForTask(task, scheduleList);
                  const live = liveBookingFor(task.id, scheduleList, task);
                  const proposal = latestProposalFor(task.id, scheduleList);
                  const isClosedTask = ['completed', 'cancelled'].includes(task.status);
                  let timing = null;
                  if (live && !isClosedTask) {
                    timing = (
                      <TimeCapsule
                        compact
                        tone="plain"
                        label={
                          task.status === 'in_progress'
                            ? `In progress · ${task.progressPercent ?? 0}%`
                            : 'Booked'
                        }
                        startAt={live.startAt}
                        endAt={live.endAt}
                        meta={technicianNames(live).join(', ')}
                      />
                    );
                  } else if (proposal && !live && task.status === 'pending') {
                    timing = (
                      <TimeCapsule
                        compact
                        tone="plain"
                        label="Proposed"
                        startAt={proposal.startAt}
                        endAt={proposal.endAt}
                        meta={technicianNames(proposal).join(', ')}
                      />
                    );
                  }
                  return (
                    <Link
                      key={task.id}
                      className="task-row"
                      to={`/work-orders/${id}/tasks/${task.id}`}
                    >
                      <span className="task-code u-mono">{task.code}</span>
                      <span className="task-main">
                        <span className="task-title">{task.title}</span>
                        <span className="task-note">
                          {timing ?? (
                            <>
                              {chip ? <AssignmentChip {...chip} /> : null}
                              {chip ? ' · ' : ''}
                              {task.durationMinutes} min
                            </>
                          )}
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
          <div>
            {activity.status === 'loading' ? <p className="loading-line">Loading activity…</p> : null}
            {activity.status === 'error' ? (
              <Alert tone="conflict" title="Could not load activity">
                {activity.error?.message}
              </Alert>
            ) : null}
            {activity.status === 'ready' ? (
              activity.items.length === 0 ? (
                <EmptyState title="No activity recorded" />
              ) : (
                <>
                  <DataTable
                    columns={[
                      {
                        key: 'at',
                        label: 'When',
                        render: (row) => <span className="u-mono">{formatWhen(row.at)}</span>,
                      },
                      { key: 'event', label: 'Event', render: (row) => activityLabel(row) },
                      {
                        key: 'by',
                        label: 'By',
                        render: (row) => row.actorName ?? 'System',
                      },
                      { key: 'details', label: 'Details', render: (row) => activityDetails(row) },
                    ]}
                    rows={activity.items}
                  />
                  {activityMoreError ? <p className="form-error">{activityMoreError}</p> : null}
                  {activity.meta?.hasMore ? (
                    <div className="load-more">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={loadingMoreActivity}
                        onClick={loadMoreActivity}
                      >
                        {loadingMoreActivity
                          ? 'Loading more activity…'
                          : `Load more activity (${activityRemaining} remaining)`}
                      </button>
                    </div>
                  ) : null}
                </>
              )
            ) : null}
          </div>
        )}
      </Card>

      {adding ? (
        <TaskFormModal
          heading="Add task"
          submitLabel="Add task"
          initialForm={emptyTaskForm()}
          parts={parts}
          onClose={() => setAdding(false)}
          onSubmit={async (payload, feasibility) => {
            const created = await api.workOrders.addTask(id, payload);
            setAdding(false);
            await reload();
            setTaskNotice({
              code: created.code,
              taskId: created.id,
              reasons:
                feasibility?.status === 'conflict' ? feasibility.reasons ?? [] : [],
            });
          }}
        />
      ) : null}

      {rescheduleStep ? (
        <Modal
          open
          title={rescheduleStep === 'preview' ? 'Proposed reschedule' : 'Reschedule all tasks'}
          micro={order.code}
          onClose={closeReschedule}
        >
          {rescheduleStep === 'confirm' ? (
            <div className="form-grid">
              <p className="confirm-message">
                Move all booked tasks on this work order to the next feasible future slots?
              </p>
              <p className="card-footnote">
                Expired bookings move automatically, keeping each task&apos;s technicians and bay.
                Tasks already booked in the future stay where they are. Nothing changes until you
                confirm.
              </p>
              {rescheduleError ? (
                <p className="form-error" role="alert">
                  {rescheduleError}
                </p>
              ) : null}
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={rescheduling}
                  onClick={closeReschedule}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={rescheduling}
                  onClick={loadReschedulePlan}
                >
                  {rescheduling ? 'Finding slots…' : 'Confirm reschedule'}
                </button>
              </div>
            </div>
          ) : (
            <div className="form-grid">
              <p className="confirm-message">
                {reschedulePlan?.count
                  ? 'These tasks will move. Approve to apply the reschedule.'
                  : 'Every booked task is already in the future.'}
              </p>
              {rescheduleError ? (
                <p className="form-error" role="alert">
                  {rescheduleError}
                </p>
              ) : null}
              {reschedulePlan?.count ? (
                <ul className="reschedule-plan">
                  {(reschedulePlan.moved ?? []).map((move) => (
                    <li key={move.taskId} className="reschedule-plan-item">
                      <div className="reschedule-plan-task">
                        <span className="u-mono">{move.code}</span> {move.title}
                      </div>
                      <div className="reschedule-plan-times">
                        <TimeCapsule
                          compact
                          tone="requested"
                          label="Before"
                          startAt={move.previousStartAt}
                          endAt={move.previousEndAt}
                        />
                        <TimeCapsule
                          compact
                          tone="proposed"
                          label="After"
                          startAt={move.startAt}
                          endAt={move.endAt}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="form-actions">
                {reschedulePlan?.count ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={rescheduling}
                      onClick={closeReschedule}
                    >
                      Deny
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={rescheduling}
                      onClick={applyReschedulePlan}
                    >
                      {rescheduling ? 'Applying…' : 'Approve reschedule'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={rescheduling}
                    onClick={closeReschedule}
                  >
                    Close
                  </button>
                )}
              </div>
            </div>
          )}
        </Modal>
      ) : null}
    </div>
  );
}

function CreateWorkOrderModal({ open, onClose, refs, parts = [], onCreated }) {
  const clients = refs?.[0] ?? [];
  const aircraft = refs?.[1] ?? [];
  const reference = useResource(
    () => (open ? api.reference.qualifications() : Promise.resolve([])),
    [open],
  );
  const [form, setForm] = useState({
    clientId: '',
    aircraftId: '',
    title: '',
    description: '',
    priority: 'normal',
    requestedStart: '',
    requestedEnd: '',
  });
  const [tasks, setTasks] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const eligible = aircraft.filter(
    (item) => String(item.clientId?.id ?? item.clientId) === String(form.clientId),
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
    setError(null);
    if (Boolean(form.requestedStart) !== Boolean(form.requestedEnd)) {
      setError('Set both requested dates or leave both empty.');
      return;
    }
    const requestedStart = fromFacilityInput(form.requestedStart);
    const requestedEnd = fromFacilityInput(form.requestedEnd);
    if (requestedStart && requestedEnd && new Date(requestedEnd) <= new Date(requestedStart)) {
      setError('The requested end must be after the requested start.');
      return;
    }
    if (
      requestedStart &&
      requestedEnd &&
      !fitsFacilityWorkingHours(requestedStart, requestedEnd, 1)
    ) {
      setError(`The requested window must fit within working hours (${FACILITY_WORKING_HOURS_LABEL}).`);
      return;
    }
    const parsedTasks = [];
    for (let index = 0; index < tasks.length; index += 1) {
      const parsed = parseTaskForm(tasks[index]);
      if (parsed.errors.length > 0) {
        setError(`Task ${index + 1}: ${parsed.errors[0]}`);
        return;
      }
      parsedTasks.push(parsed.payload);
    }
    setSaving(true);
    try {
      const created = await api.workOrders.create({
        clientId: form.clientId,
        aircraftId: form.aircraftId,
        title: form.title,
        description: form.description.trim() || undefined,
        priority: form.priority,
        ...(requestedStart ? { requestedStart } : {}),
        ...(requestedEnd ? { requestedEnd } : {}),
        ...(parsedTasks.length ? { tasks: parsedTasks } : {}),
      });
      setForm({
        clientId: '',
        aircraftId: '',
        title: '',
        description: '',
        priority: 'normal',
        requestedStart: '',
        requestedEnd: '',
      });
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
      <form className="form-grid" onSubmit={submit} noValidate>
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

        <label className="field-label" htmlFor="wo-description">
          Description
        </label>
        <textarea
          id="wo-description"
          className="field"
          rows={2}
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
        />

        <div className="form-row">
          <div>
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
          </div>
          <div>
            <label className="field-label" htmlFor="wo-requested-start">
              Requested start
            </label>
            <input
              id="wo-requested-start"
              className="field"
              type="datetime-local"
              value={form.requestedStart}
              onChange={(event) => setForm({ ...form, requestedStart: event.target.value })}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="wo-requested-end">
              Requested end
            </label>
            <input
              id="wo-requested-end"
              className="field"
              type="datetime-local"
              value={form.requestedEnd}
              onChange={(event) => setForm({ ...form, requestedEnd: event.target.value })}
            />
          </div>
        </div>
        <p className="field-hint">
          Requested windows must fit within working hours ({FACILITY_WORKING_HOURS_LABEL}).
        </p>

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
              onClick={() => setTasks((current) => [...current, emptyTaskForm()])}
            >
              Add task
            </button>
          </div>
          {tasks.length === 0 ? (
            <p className="field-hint">No tasks added yet.</p>
          ) : (
            <div className="task-draft-list">
              {tasks.map((task, index) => {
                const parsed = parseTaskForm(task);
                return (
                  <div className="task-draft-card" key={index}>
                    <div className="task-draft-head">
                      <strong>Task {index + 1}</strong>
                      <button
                        type="button"
                        className="link-button"
                        aria-label={`Remove task ${index + 1}`}
                        onClick={() =>
                          setTasks((current) =>
                            current.filter((_, position) => position !== index),
                          )
                        }
                      >
                        Remove
                      </button>
                    </div>
                    <TaskFormFields
                      form={task}
                      onChange={(next) => updateTask(index, next)}
                      qualifications={reference.data ?? []}
                      qualificationsFailed={reference.status === 'error'}
                      parts={parts}
                      titleLabel="Task title"
                    />
                    <FeasibilityPanel draft={parsed.errors.length ? null : parsed.payload} />
                  </div>
                );
              })}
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
  const parts = partsCatalog.data ?? [];

  if (workOrderId && taskId) {
    return (
      <TaskView
        key={taskId}
        id={taskId}
        onBack={() => navigate(`/work-orders/${workOrderId}`)}
        parts={parts}
      />
    );
  }

  if (workOrderId) {
    return (
      <WorkOrderView
        key={workOrderId}
        id={workOrderId}
        onBack={() => navigate('/work-orders')}
        parts={parts}
      />
    );
  }

  const filters = ['All', 'draft', 'open', 'scheduled', 'in_progress', 'completed', 'cancelled'];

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
        {list.status === 'loading' ? <TableSkeleton /> : null}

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
              {orders.map((order) => {
                const cancelledCount = order.cancelledTaskCount ?? 0;
                const activeCount = Math.max(0, (order.taskCount ?? 0) - cancelledCount);
                return (
                  <FlightStrip
                    key={order.id}
                    code={order.code}
                    title={order.title}
                    meta={`${order.aircraftId?.registration ?? '—'} · ${order.clientId?.displayName ?? '—'}`}
                    time={`${order.bookedTaskCount ?? 0}/${activeCount} booked`}
                    status={LABELS[order.status] ?? order.status}
                    tone={TONES[order.status] ?? 'requested'}
                    alert={
                      order.pendingTaskCount > 0
                        ? `${order.pendingTaskCount} task${order.pendingTaskCount === 1 ? '' : 's'} not scheduled`
                        : undefined
                    }
                    onClick={() => navigate(`/work-orders/${order.id}`)}
                  />
                );
              })}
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

      {creating ? (
        <CreateWorkOrderModal
          open
          onClose={() => setCreating(false)}
          refs={refs.data}
          parts={parts}
          onCreated={(created) => {
            list.reload();
            navigate(`/work-orders/${created.id}`);
          }}
        />
      ) : null}
    </div>
  );
}
