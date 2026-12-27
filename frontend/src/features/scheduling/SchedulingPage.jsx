import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../../shared/api.js';
import { useViewerRole } from '../../shared/auth.jsx';
import { canManageRecords } from '../../shared/permissions.js';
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
  TableSkeleton,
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
  const date = new Date(value);
  return `${date.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
  })} · ${timeLabel(value)}`;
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

function formatRange(start, end) {
  const endLabel = end.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  if (start.toDateString() === end.toDateString()) {
    return endLabel;
  }
  const sameYear = start.getFullYear() === end.getFullYear();
  const startLabel = start.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  return `${startLabel} – ${endLabel}`;
}

const PHONE_QUERY = '(max-width: 640px)';

function initialRange() {
  return typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches ? 1 : 7;
}

function rangeDaysLabel(value) {
  return value === 1 ? '1 day' : `${value} days`;
}

function timeLabel(value) {
  return new Date(value).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function localInput(date) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 16);
}

function moveToDay(startAt, endAt, day) {
  const originalStart = new Date(startAt);
  const originalEnd = new Date(endAt);
  const duration = Math.max(30 * 60000, originalEnd.getTime() - originalStart.getTime());
  const target = new Date(day);
  target.setHours(originalStart.getHours(), originalStart.getMinutes(), 0, 0);
  return {
    startAt: target,
    endAt: new Date(target.getTime() + duration),
  };
}

function defaultWindowForTask(task, day) {
  const duration = Math.max(30, Number(task.durationMinutes) || 60);
  const target = new Date(day);
  if (task.windowStart) {
    const requested = new Date(task.windowStart);
    target.setHours(requested.getHours(), requested.getMinutes(), 0, 0);
  } else {
    target.setHours(8, 0, 0, 0);
  }
  return {
    startAt: target,
    endAt: new Date(target.getTime() + duration * 60000),
  };
}

function isoOrNull(value) {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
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
          {workOrders.filter((order) => !['completed', 'cancelled'].includes(order.status))
            .length === 0 ? (
            <p className="loading-line">No work orders are waiting for scheduling.</p>
          ) : (
            workOrders
              .filter((order) => !['completed', 'cancelled'].includes(order.status))
              .map((order) => (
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

function ScheduleTaskModal({ item, onClose, onReschedule }) {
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
        {onReschedule ? (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onReschedule(item)}
          >
            Reschedule
          </button>
        ) : null}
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

function DayScheduleModal({ day, items, onClose }) {
  if (!day) {
    return null;
  }
  const sorted = [...items].sort((left, right) => new Date(left.startAt) - new Date(right.startAt));
  return (
    <Modal
      open
      title={day.toLocaleDateString('en-GB', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      })}
      micro="Day schedule"
      onClose={onClose}
    >
      {sorted.length === 0 ? (
        <EmptyState title="No bookings">Nothing is assigned for this day.</EmptyState>
      ) : (
        <div className="day-agenda">
          {sorted.map((item) => (
            <div className="day-agenda-item" key={item.id}>
              <span className="day-agenda-time u-mono">
                <span>{timeLabel(item.startAt)}</span>
                <span className="day-agenda-time-sep">to</span>
                <span>{timeLabel(item.endAt)}</span>
              </span>
              <div className="day-agenda-main">
                <div className="day-agenda-head">
                  <span className="u-mono">
                    {item.workOrderCode ? `${item.workOrderCode} · ` : ''}
                    {item.code}
                  </span>
                  <StatusTag
                    tone={
                      item.kind === 'conflict'
                        ? 'conflict'
                        : item.scheduleStatus === 'approved'
                          ? 'approved'
                          : 'proposed'
                    }
                  >
                    {item.kind === 'conflict'
                      ? 'Conflict'
                      : item.scheduleStatus === 'approved'
                        ? 'Approved'
                        : 'Proposed'}
                  </StatusTag>
                </div>
                <span className="day-agenda-title">{item.title}</span>
                <span className="day-agenda-meta">
                  {item.kind === 'conflict'
                    ? item.reason ?? 'Unscheduled conflict'
                    : `${item.technicians?.length ? item.technicians.map((technician) => technician.name ?? technician.code).join(', ') : 'No technicians'}${item.bayName ? ` · ${item.bayName}` : ''}`}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="form-actions">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

function ManualScheduleModal({ request, onClose, onDone }) {
  const [startAtInput, setStartAtInput] = useState(() => localInput(new Date(request.startAt)));
  const [endAtInput, setEndAtInput] = useState(() => localInput(new Date(request.endAt)));
  const [selectedTechIds, setSelectedTechIds] = useState([]);
  const [bayId, setBayId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const startIso = isoOrNull(startAtInput);
  const endIso = isoOrNull(endAtInput);
  const validWindow = Boolean(startIso && endIso && new Date(endIso) > new Date(startIso));
  const isManual = request.kind === 'manual';

  const techAvailability = useResource(
    () =>
      isManual && validWindow
        ? api.resources.availability({ startAt: startIso, endAt: endIso, type: 'technician' })
        : Promise.resolve([]),
    [isManual, startIso, endIso],
  );
  const bayAvailability = useResource(
    () =>
      isManual && validWindow
        ? api.resources.availability({ startAt: startIso, endAt: endIso, type: 'bay' })
        : Promise.resolve([]),
    [isManual, startIso, endIso],
  );

  const technicians = techAvailability.data ?? [];
  const bays = (bayAvailability.data ?? []).filter((bay) => bay.available);

  useEffect(() => {
    if (!isManual || techAvailability.status !== 'ready') {
      return;
    }
    const available = (techAvailability.data ?? []).filter((tech) => tech.available);
    const picked = [];
    const requirements = request.requirements ?? [];
    if (requirements.length) {
      for (const requirement of requirements) {
        for (let index = 0; index < requirement.count; index += 1) {
          const match = available.find(
            (tech) =>
              !picked.includes(tech.id) &&
              (tech.qualifications ?? []).includes(requirement.qualification),
          );
          if (match) {
            picked.push(match.id);
          }
        }
      }
    } else if (available[0]) {
      picked.push(available[0].id);
    }
    setSelectedTechIds(picked);
  }, [isManual, request.requirements, techAvailability.status, techAvailability.data]);

  useEffect(() => {
    if (!isManual || bayAvailability.status !== 'ready') {
      return;
    }
    if (!request.bayRequired) {
      setBayId('');
      return;
    }
    const firstAvailable = (bayAvailability.data ?? []).find((bay) => bay.available);
    setBayId(firstAvailable?.id ?? '');
  }, [isManual, request.bayRequired, bayAvailability.status, bayAvailability.data]);

  const toggleTechnician = (id) => {
    setSelectedTechIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const submit = async (event) => {
    event.preventDefault();
    setError(null);
    if (!validWindow) {
      setError('The end time must be after the start time.');
      return;
    }
    if (isManual && selectedTechIds.length === 0) {
      setError('Select at least one technician for this task.');
      return;
    }
    setSaving(true);
    try {
      if (request.kind === 'reschedule') {
        await api.schedules.reschedule(request.scheduleId, request.taskId, {
          startAt: startIso,
          endAt: endIso,
        });
      } else {
        await api.schedules.manualAssign({
          taskId: request.taskId,
          technicianIds: selectedTechIds,
          bayId: bayId || null,
          startAt: startIso,
          endAt: endIso,
        });
      }
      onDone(
        request.kind === 'reschedule'
          ? `${request.code} moved to ${formatWhen(startIso)}.`
          : `${request.code} scheduled for ${formatWhen(startIso)}.`,
      );
    } catch (failure) {
      const detailText = Array.isArray(failure.details) ? failure.details.join(' · ') : '';
      setError(detailText ? `${failure.message}: ${detailText}` : failure.message);
    } finally {
      setSaving(false);
    }
  };

  const intro = isManual
    ? `Schedule ${request.workOrderCode ? `${request.workOrderCode} / ` : ''}${request.code} · ${request.title} from ${formatWhen(startIso)} to ${formatWhen(endIso)}?`
    : `Move ${request.workOrderCode ? `${request.workOrderCode} / ` : ''}${request.code} · ${request.title} from ${formatWhen(request.originalStartAt)} to ${formatWhen(startIso)}?`;

  return (
    <Modal
      open
      title={isManual ? 'Confirm manual schedule' : 'Confirm reschedule'}
      micro={`${request.workOrderCode ?? 'Work order'} · ${request.code}`}
      onClose={onClose}
    >
      <form className="form-grid" onSubmit={submit}>
        <p className="confirm-message">{intro}</p>
        <p className="card-footnote">
          {isManual
            ? 'Confirming creates and approves the booking after the backend revalidates technicians, bays, prerequisites and parts.'
            : 'Confirming updates the existing booking after the backend revalidates technicians, bays, prerequisites and parts.'}
        </p>

        <div className="form-row">
          <div>
            <label className="field-label" htmlFor="manual-schedule-start">
              Start
            </label>
            <input
              id="manual-schedule-start"
              className="field"
              type="datetime-local"
              value={startAtInput}
              onChange={(event) => setStartAtInput(event.target.value)}
              required
            />
          </div>
          <div>
            <label className="field-label" htmlFor="manual-schedule-end">
              End
            </label>
            <input
              id="manual-schedule-end"
              className="field"
              type="datetime-local"
              value={endAtInput}
              onChange={(event) => setEndAtInput(event.target.value)}
              required
            />
          </div>
        </div>

        {isManual ? (
          <>
            <div>
              <span className="field-label">
                Required team
              </span>
              <p className="manual-requirements">
                {request.requirements?.length
                  ? request.requirements
                      .map((item) => `${item.count} × ${item.qualification}`)
                      .join(', ')
                  : 'Any available technician'}
                {request.bayRequired ? ' · Bay required' : ''}
              </p>
            </div>

            <div>
              <span className="field-label">Technicians for this window</span>
              {techAvailability.status === 'loading' ? (
                <p className="loading-line">Checking technician availability…</p>
              ) : techAvailability.status === 'error' ? (
                <Alert tone="conflict" title="Could not check technicians">
                  {techAvailability.error?.message}
                </Alert>
              ) : technicians.length === 0 ? (
                <p className="card-footnote">No active technicians are recorded.</p>
              ) : (
                <div className="manual-tech-list">
                  {technicians.map((technician) => (
                    <label
                      key={technician.id}
                      className={`manual-tech-option ${technician.available ? '' : 'is-disabled'}`.trim()}
                    >
                      <input
                        type="checkbox"
                        checked={selectedTechIds.includes(technician.id)}
                        disabled={!technician.available}
                        onChange={() => toggleTechnician(technician.id)}
                      />
                      <span>
                        <strong>{technician.name}</strong>{' '}
                        <span className="u-mono">{technician.code}</span>
                        <span className="manual-tech-meta">
                          {(technician.qualifications ?? []).join(', ') || 'No qualifications'}
                          {technician.available ? '' : ` · ${technician.availabilityReason}`}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="field-label" htmlFor="manual-schedule-bay">
                Maintenance bay
              </label>
              <select
                id="manual-schedule-bay"
                className="field"
                value={bayId}
                onChange={(event) => setBayId(event.target.value)}
              >
                <option value="">No bay</option>
                {(bayAvailability.data ?? []).map((bay) => (
                  <option key={bay.id} value={bay.id} disabled={!bay.available}>
                    {bay.code} · {bay.name}
                    {bay.available ? '' : ' (unavailable)'}
                  </option>
                ))}
              </select>
              {request.bayRequired && bays.length === 0 ? (
                <p className="card-footnote">No bay is available in this window.</p>
              ) : null}
            </div>
          </>
        ) : (
          <dl className="detail-list">
            <div>
              <dt>Technicians</dt>
              <dd>
                {request.technicians?.length
                  ? request.technicians.map((tech) => tech.name ?? tech.code).join(', ')
                  : 'None assigned'}
              </dd>
            </div>
            <div>
              <dt>Bay</dt>
              <dd>{request.bayName ?? 'None'}</dd>
            </div>
            <div>
              <dt>Previous window</dt>
              <dd className="u-mono">
                {formatWhen(request.originalStartAt)} → {formatWhen(request.originalEndAt)}
              </dd>
            </div>
          </dl>
        )}

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving
              ? 'Saving…'
              : isManual
                ? 'Confirm schedule'
                : 'Confirm move'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function SchedulingPage() {
  const [tab, setTab] = useState('Assign staff');
  const [range, setRange] = useState(initialRange);
  const canWrite = canManageRecords(useViewerRole());
  const [calendarAnchor, setCalendarAnchor] = useState(() => startOfDay(new Date()));
  const [generating, setGenerating] = useState(false);
  const [repairing, setRepairing] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [taskPopup, setTaskPopup] = useState(null);
  const [conflictPopup, setConflictPopup] = useState(null);
  const [dayPopup, setDayPopup] = useState(null);
  const [manualRequest, setManualRequest] = useState(null);
  const [dragOverKey, setDragOverKey] = useState(null);
  const [notice, setNotice] = useState(null);

  const { status, data, error, reload } = useResource(
    () =>
      Promise.all([
        api.schedules.list({ status: 'approved,proposed' }),
        api.workOrders.list(),
        api.tasks.list({ status: 'pending,scheduled' }),
      ]),
    [],
  );

  const schedules = data?.[0] ?? [];
  const workOrders = data?.[1] ?? [];
  const openTasks = data?.[2] ?? [];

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
        scheduleId: schedule.id,
        scheduleStatus: schedule.status,
        taskId: assignment.taskId?.id ?? assignment.taskId,
        code: assignment.taskId?.code ?? 'Task',
        title: assignment.taskId?.title ?? '',
        status: assignment.taskId?.status,
        workOrderId:
          assignment.taskId?.workOrderId?.id ?? assignment.taskId?.workOrderId ?? null,
        workOrderCode: assignment.taskId?.workOrderId?.code ?? null,
        technicians: assignment.technicianIds ?? [],
        technicianIds: (assignment.technicianIds ?? []).map(
          (technician) => technician.id ?? technician,
        ),
        bayId: assignment.bayId?.id ?? assignment.bayId ?? null,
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

  const { approvedTaskIds, proposedTaskIds } = useMemo(() => {
    const approvedIds = new Set();
    const proposedIds = new Set();
    for (const schedule of schedules) {
      const target =
        schedule.status === 'approved'
          ? approvedIds
          : schedule.status === 'proposed'
            ? proposedIds
            : null;
      if (!target) {
        continue;
      }
      for (const assignment of schedule.assignments ?? []) {
        target.add(String(assignment.taskId?.id ?? assignment.taskId));
      }
    }
    return { approvedTaskIds: approvedIds, proposedTaskIds: proposedIds };
  }, [schedules]);

  const manualTasks = useMemo(
    () => openTasks.filter((task) => !approvedTaskIds.has(String(task.id))),
    [openTasks, approvedTaskIds],
  );

  const manualTaskGroups = useMemo(() => {
    const groups = new Map();
    for (const task of manualTasks) {
      const key = String(task.workOrderId?.id ?? task.workOrderId ?? 'unassigned');
      const group = groups.get(key) ?? {
        key,
        code: task.workOrderId?.code ?? 'Work order',
        title: task.workOrderId?.title ?? '',
        tasks: [],
      };
      group.tasks.push(task);
      groups.set(key, group);
    }
    return [...groups.values()].sort((left, right) => left.code.localeCompare(right.code));
  }, [manualTasks]);

  const calendarStart = startOfDay(calendarAnchor);

  const calendarDays = Array.from({ length: range }, (_, index) =>
    addDays(calendarStart, index),
  );
  const calendarEnd = addDays(calendarStart, range - 1);
  const rangeUnit = range === 1 ? 'day' : `${range} days`;

  const shiftCalendar = (days) => {
    setCalendarAnchor((current) => addDays(current, days));
  };

  const resetCalendar = () => {
    setCalendarAnchor(startOfDay(new Date()));
  };

  const byDay = new Map();
  for (const item of calendarEntries) {
    const key = localDayKey(item.startAt);
    byDay.set(key, [...(byDay.get(key) ?? []), item]);
  }
  const dayPopupItems = dayPopup ? byDay.get(localDayKey(dayPopup)) ?? [] : [];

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

  const openReschedule = (item, targetDay) => {
    if (!item?.scheduleId || !item?.taskId) {
      return;
    }
    const window = moveToDay(item.startAt, item.endAt, targetDay);
    const fallbackOrder = workOrders.find(
      (order) => String(order.id) === String(item.workOrderId),
    );
    setTaskPopup(null);
    setManualRequest({
      kind: 'reschedule',
      scheduleId: item.scheduleId,
      scheduleStatus: item.scheduleStatus,
      taskId: item.taskId,
      code: item.code,
      title: item.title,
      workOrderId: item.workOrderId,
      workOrderCode: item.workOrderCode ?? fallbackOrder?.code ?? null,
      originalStartAt: item.startAt,
      originalEndAt: item.endAt,
      startAt: window.startAt,
      endAt: window.endAt,
      technicians: item.technicians ?? [],
      bayName: item.bayName ?? null,
    });
  };

  const openManual = (task, targetDay) => {
    const window = defaultWindowForTask(task, targetDay ?? calendarStart);
    setManualRequest({
      kind: 'manual',
      taskId: task.id,
      code: task.code,
      title: task.title,
      workOrderId: task.workOrderId?.id ?? task.workOrderId ?? null,
      workOrderCode: task.workOrderId?.code ?? null,
      durationMinutes: task.durationMinutes,
      requirements: task.qualificationRequirements ?? [],
      bayRequired: Boolean(task.bayRequired),
      startAt: window.startAt,
      endAt: window.endAt,
    });
  };

  const startDrag = (event, payload) => {
    const raw = JSON.stringify(payload);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-aeris-schedule', raw);
    event.dataTransfer.setData('text/plain', raw);
  };

  const readDrag = (event) => {
    const raw =
      event.dataTransfer.getData('application/x-aeris-schedule') ||
      event.dataTransfer.getData('text/plain');
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };

  const handleDrop = (event, day) => {
    event.preventDefault();
    setDragOverKey(null);
    const payload = readDrag(event);
    if (!payload) {
      return;
    }
    if (payload.kind === 'reschedule') {
      openReschedule(payload, day);
    } else if (payload.kind === 'manual') {
      const task = openTasks.find((item) => String(item.id) === String(payload.taskId));
      if (task && !proposedTaskIds.has(String(task.id))) {
        openManual(task, day);
      }
    }
  };

  const dragOver = (event, key) => {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    setDragOverKey(key);
  };

  const dragLeave = (event, key) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setDragOverKey((current) => (current === key ? null : current));
    }
  };

  const finishManual = async (message) => {
    setManualRequest(null);
    setNotice(message);
    await reload();
  };

  return (
    <div className="page">
      <PageHeader
        breadcrumb="Maintenance / Scheduling"
        title="Scheduling"
        context="Assign staff to pending tasks, or use Generate proposal for a bulk auto-suggestion. Bookings are revalidated on confirm."
        actions={
          canWrite ? (
            <button type="button" className="btn btn-primary" onClick={() => setGenerating(true)}>
              Generate proposal
            </button>
          ) : undefined
        }
      />

      {actionError ? (
        <Alert tone="conflict" title="The scheduling action was rejected">
          {actionError}
        </Alert>
      ) : null}

      {notice ? (
        <Alert tone="info" title="Manual schedule updated">
          {notice}
        </Alert>
      ) : null}

      <div className="ops-tiles">
        <div className="ops-tile">
          <span className="ops-tile-label">Approved schedules</span>
          <span className="ops-tile-value">{approved.length}</span>
          <span className="ops-tile-hint">Active allocations</span>
        </div>
        <div className="ops-tile is-warning">
          <span className="ops-tile-label">Proposals pending</span>
          <span className="ops-tile-value">{proposed.length}</span>
          <span className="ops-tile-hint">Waiting for review</span>
        </div>
        <div className="ops-tile is-warning">
          <span className="ops-tile-label">Unscheduled tasks</span>
          <span className="ops-tile-value">{conflicts.length}</span>
          <span className="ops-tile-hint">With recorded conflicts</span>
        </div>
        <div className="ops-tile">
          <span className="ops-tile-label">Last solver runtime</span>
          <span className="ops-tile-value">{lastRuntime} ms</span>
          <span className="ops-tile-hint">Most recent proposal</span>
        </div>
      </div>

      <Tabs
        items={['Assign staff', 'Proposals', 'Approved', 'Conflicts']}
        active={tab}
        onChange={setTab}
      />

      {status === 'loading' ? (
        <Card>
          <TableSkeleton columns={5} />
        </Card>
      ) : null}

      {status === 'error' ? (
        <Card>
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
        </Card>
      ) : null}

      {status === 'ready' && tab === 'Assign staff' ? (
        <div className="scheduling-assign-layout">
        <div className="manual-palette scroll-panel scroll-panel-lg">
              <SectionHeader
                title="Assign staff"
                hint={
                  canWrite
                    ? 'Pick an unscheduled task, drag it onto a day, or use Schedule… to choose time, technicians and bay. Tasks held in a proposed schedule wait for approval.'
                    : 'View-only: unscheduled tasks and the current allocation. Tasks held in a proposed schedule wait for approval.'
                }
              />
              {manualTasks.length === 0 ? (
                <EmptyState title="No unscheduled tasks">
                  Every open task already has an approved assignment.
                </EmptyState>
              ) : (
                <div className="manual-task-groups">
                  {manualTaskGroups.map((group) => (
                    <div key={group.key} className="manual-task-group">
                      <div className="manual-task-group-head">
                        <span className="u-mono">{group.code}</span>
                        {group.title ? <span>{group.title}</span> : null}
                        <span className="manual-task-group-count">
                          {group.tasks.length} task{group.tasks.length === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="manual-task-list">
                        {group.tasks.map((task) => {
                          const inProposal = proposedTaskIds.has(String(task.id));
                          return (
                            <div
                              key={task.id}
                              className={`manual-task-item ${inProposal ? 'is-locked' : ''}`.trim()}
                              draggable={canWrite && !inProposal}
                              onDragStart={(event) => {
                                if (canWrite && !inProposal) {
                                  startDrag(event, { kind: 'manual', taskId: task.id });
                                }
                              }}
                            >
                              <div className="manual-task-main">
                                <span className="manual-task-code u-mono">{task.code}</span>
                                <span className="manual-task-title">{task.title}</span>
                                <span className="manual-task-meta">
                                  {task.durationMinutes} min
                                  {task.qualificationRequirements?.length
                                    ? ` · ${task.qualificationRequirements
                                        .map((item) => `${item.count} × ${item.qualification}`)
                                        .join(', ')}`
                                    : ''}
                                  {task.bayRequired ? ' · bay required' : ''}
                                </span>
                              </div>
                              {inProposal ? (
                                <StatusTag tone="proposed">In proposal</StatusTag>
                              ) : canWrite ? (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-small"
                                  onClick={() => openManual(task)}
                                >
                                  Schedule…
                                </button>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
        </div>

        <div className="calendar-panel scroll-panel scroll-panel-lg">
            <SectionHeader
              title="Schedule calendar"
              hint="Approved bookings are solid; proposals are dashed"
              action={
                <div className="calendar-actions">
                  <span className="calendar-range u-mono">
                    {formatRange(calendarStart, calendarEnd)}
                  </span>
                  <div className="calendar-nav">
                    <button
                      type="button"
                      className="chip"
                      onClick={() => shiftCalendar(-range)}
                      aria-label={`Previous ${rangeUnit}`}
                    >
                      Prev
                    </button>
                    <button type="button" className="chip" onClick={resetCalendar}>
                      Today
                    </button>
                    <button
                      type="button"
                      className="chip"
                      onClick={() => shiftCalendar(range)}
                      aria-label={`Next ${rangeUnit}`}
                    >
                      Next
                    </button>
                  </div>
                  <div className="range-row">
                    {[1, 3, 7, 30].map((value) => (
                      <button
                        key={value}
                        type="button"
                        className={`chip ${range === value ? 'is-active' : ''}`.trim()}
                        onClick={() => setRange(value)}
                      >
                        {rangeDaysLabel(value)}
                      </button>
                    ))}
                  </div>
                </div>
              }
            />

            {range === 30 ? (
              <div className="month-grid">
                {calendarDays.map((day) => {
                  const key = localDayKey(day);
                  const items = byDay.get(key) ?? [];
                  return (
                    <div
                      className={`month-cell is-clickable ${dragOverKey === key ? 'is-drop-target' : ''}`.trim()}
                      key={key}
                      onClick={() => setDayPopup(day)}
                      onDragOver={(event) => dragOver(event, key)}
                      onDragLeave={(event) => dragLeave(event, key)}
                      onDrop={(event) => handleDrop(event, day)}
                    >
                      <button
                        type="button"
                        className="month-day month-day-button u-mono"
                        onClick={(event) => {
                          event.stopPropagation();
                          setDayPopup(day);
                        }}
                        aria-label={`View schedule for ${day.toLocaleDateString('en-GB', {
                          weekday: 'long',
                          day: 'numeric',
                          month: 'long',
                        })}`}
                      >
                        {day.getDate()}
                      </button>
                      {items.slice(0, 2).map((item) => (
                        <button
                          type="button"
                          className="month-capsule-button u-mono"
                          key={item.id}
                          draggable={canWrite && item.kind === 'task'}
                          onDragStart={(event) => {
                            if (canWrite && item.kind === 'task') {
                              startDrag(event, { ...item, kind: 'reschedule' });
                            }
                          }}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (item.kind === 'conflict') {
                              setConflictPopup(item);
                            } else {
                              setTaskPopup(item);
                            }
                          }}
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
              <div
                className={`calendar ${
                  range === 1 ? 'calendar-1' : range === 3 ? 'calendar-3' : ''
                }`.trim()}
              >
                {calendarDays.map((day) => {
                  const key = localDayKey(day);
                  const items = byDay.get(key) ?? [];
                  return (
                    <div
                      className={`calendar-day is-clickable ${dragOverKey === key ? 'is-drop-target' : ''}`.trim()}
                      key={key}
                      onClick={() => setDayPopup(day)}
                      onDragOver={(event) => dragOver(event, key)}
                      onDragLeave={(event) => dragLeave(event, key)}
                      onDrop={(event) => handleDrop(event, day)}
                    >
                      <button
                        type="button"
                        className="calendar-head calendar-head-button u-mono"
                        onClick={(event) => {
                          event.stopPropagation();
                          setDayPopup(day);
                        }}
                      >
                        {day.toLocaleDateString('en-GB', {
                          weekday: 'short',
                          day: 'numeric',
                        })}
                      </button>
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
                              } ${canWrite && item.kind === 'task' ? 'is-draggable' : ''}`.trim()}
                              key={item.id}
                              draggable={canWrite && item.kind === 'task'}
                              onDragStart={(event) => {
                                if (canWrite && item.kind === 'task') {
                                  startDrag(event, { ...item, kind: 'reschedule' });
                                }
                              }}
                            >
                              <button
                                type="button"
                                className="capsule-task-button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  if (item.kind === 'conflict') {
                                    setConflictPopup(item);
                                  } else {
                                    setTaskPopup(item);
                                  }
                                }}
                              >
                                <span className="capsule-code u-mono">
                                  {item.workOrderCode ? `${item.workOrderCode} · ` : ''}
                                  {item.code}
                                </span>
                                <span className="capsule-title">{item.title}</span>
                                <span className="capsule-time u-mono">
                                  <span>{timeLabel(item.startAt)}</span>
                                  <span>{timeLabel(item.endAt)}</span>
                                </span>
                              </button>
                              {item.kind === 'conflict' ? (
                                <button
                                  type="button"
                                  className="capsule-conflict-note"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setConflictPopup(item);
                                  }}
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
        </div>
        </div>
      ) : null}

      {status === 'ready' && tab !== 'Assign staff' ? (
        <Card>
        {tab === 'Proposals' ? (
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
                  render: (row) =>
                    !canWrite ? null : (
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

        {tab === 'Approved' ? (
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
                  render: (row) =>
                    !canWrite ? null : (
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

        {tab === 'Conflicts' ? (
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
      ) : null}

      <GenerateModal
        open={generating}
        workOrders={workOrders}
        onClose={() => setGenerating(false)}
        onDone={() => {
          setTab('Proposals');
          return reload();
        }}
      />
      <RepairModal
        key={repairing?.id ?? 'repair-none'}
        schedule={repairing}
        onClose={() => setRepairing(null)}
        onDone={reload}
      />
      <ScheduleTaskModal
        item={taskPopup}
        onClose={() => setTaskPopup(null)}
        onReschedule={
          canWrite ? (item) => openReschedule(item, new Date(item.startAt)) : undefined
        }
      />
      <ScheduleConflictModal
        item={conflictPopup}
        onClose={() => setConflictPopup(null)}
      />
      <DayScheduleModal
        day={dayPopup}
        items={dayPopupItems}
        onClose={() => setDayPopup(null)}
      />
      {manualRequest ? (
        <ManualScheduleModal
          key={`${manualRequest.kind}-${manualRequest.taskId}-${new Date(manualRequest.startAt).getTime()}`}
          request={manualRequest}
          onClose={() => setManualRequest(null)}
          onDone={finishManual}
        />
      ) : null}
    </div>
  );
}
