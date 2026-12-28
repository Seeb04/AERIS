import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { api } from '../../shared/api.js';
import { useViewerRole } from '../../shared/auth.jsx';
import {
  addDaysToDayKey,
  dayKeyToPktDate,
  dayKeyToRangeLabel,
  facilityDayKey,
  facilityParts,
  facilityToday,
  formatDateTime as formatWhen,
  formatDayKey,
  formatLongDayKey,
  formatTime as timeLabel,
  fromFacilityInput,
  nowRoundedUp30,
  toFacilityInput,
} from '../../shared/time.js';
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

const TABS = ['Assign staff', 'Proposals', 'Approved', 'Conflicts'];
const ACTIVE_WORK_ORDER_STATUSES = new Set(['open', 'scheduled', 'in_progress']);
const EXCLUDED_TASK_STATUSES = new Set(['completed', 'cancelled']);

function shortId(id) {
  return `SCH-${String(id).slice(-6).toUpperCase()}`;
}

function kindLabel(kind) {
  if (kind === 'repair') {
    return 'A* repair';
  }
  if (kind === 'manual') {
    return 'Manual';
  }
  return 'CSP';
}

const PHONE_QUERY = '(max-width: 640px)';

function initialRange() {
  return typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches ? 1 : 7;
}

function rangeDaysLabel(value) {
  return value === 1 ? '1 day' : `${value} days`;
}

function manualDefaults(task, targetDayKey) {
  const durationMinutes = Number(task.durationMinutes) || 60;
  const durationMs = durationMinutes * 60000;
  const now = new Date();
  const step = 30 * 60000;
  const todayKey = facilityDayKey(now);
  let start;
  if (task.windowStart && new Date(task.windowStart).getTime() > now.getTime()) {
    start = new Date(task.windowStart);
  } else if (targetDayKey && targetDayKey !== todayKey) {
    start = dayKeyToPktDate(targetDayKey, 8, 0);
  } else {
    start = new Date(Math.ceil(now.getTime() / step) * step);
  }
  if (task.windowStart && task.windowEnd) {
    const windowStartMs = new Date(task.windowStart).getTime();
    const windowEndMs = new Date(task.windowEnd).getTime();
    if (start.getTime() < windowStartMs) {
      start = new Date(Math.ceil(windowStartMs / step) * step);
    }
    if (start.getTime() + durationMs > windowEndMs) {
      const latestStart = windowEndMs - durationMs;
      if (latestStart >= Math.max(windowStartMs, now.getTime() - 60000)) {
        start = new Date(latestStart);
      }
    }
  }
  return {
    startAt: start,
    endAt: new Date(start.getTime() + durationMinutes * 60000),
  };
}

function TimeCapsule({ label, startAt, endAt, durationMinutes = null, tone = 'proposed' }) {
  if (!startAt || !endAt) {
    return null;
  }
  const startKey = facilityDayKey(startAt);
  const endKey = facilityDayKey(endAt);
  const sameDay = startKey === endKey;
  const minutes =
    durationMinutes ??
    Math.max(1, Math.round((new Date(endAt).getTime() - new Date(startAt).getTime()) / 60000));
  return (
    <div className={`time-capsule time-capsule-${tone}`}>
      <span className="time-capsule-label">{label}</span>
      <div className="time-capsule-body">
        <span className="time-capsule-date">
          {formatDayKey(startKey, { weekday: true })}
        </span>
        <span className="time-capsule-times">
          <span className="time-capsule-time">{timeLabel(startAt)}</span>
          <span className="time-capsule-arrow" aria-hidden="true">
            →
          </span>
          {!sameDay ? (
            <span className="time-capsule-date">
              {formatDayKey(endKey, { weekday: true })}
            </span>
          ) : null}
          <span className="time-capsule-time">{timeLabel(endAt)}</span>
        </span>
        {tone === 'proposed' ? (
          <span className="time-capsule-duration">{minutes} min</span>
        ) : null}
      </div>
    </div>
  );
}

function executionState(item) {
  if (item.kind === 'conflict') {
    return 'conflict';
  }
  if (item.scheduleStatus === 'proposed') {
    return 'proposed';
  }
  if (item.status === 'in_progress') {
    return 'in_progress';
  }
  if (item.status === 'completed') {
    return 'completed';
  }
  return 'approved';
}

function capsuleClass(item) {
  const state = executionState(item);
  if (state === 'conflict') return 'capsule-conflict';
  if (state === 'proposed') return 'capsule-proposed';
  if (state === 'in_progress') return 'capsule-in-progress';
  if (state === 'completed') return 'capsule-completed';
  return 'capsule-approved';
}

function stateLabel(item) {
  const state = executionState(item);
  if (state === 'conflict') return 'Conflict';
  if (state === 'proposed') return 'Proposed';
  if (state === 'in_progress') return 'In progress';
  if (state === 'completed') return 'Completed';
  return 'Approved';
}

function stateTone(item) {
  const state = executionState(item);
  if (state === 'conflict') return 'conflict';
  if (state === 'proposed') return 'proposed';
  if (state === 'in_progress') return 'progress';
  if (state === 'completed') return 'approved';
  return 'approved';
}

function differs(left, right) {
  return left !== right;
}

function InlineConfirmAction({
  label,
  confirmLabel,
  busy = false,
  className = 'link-button',
  onConfirm,
}) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={() => setConfirming(true)}
      >
        {label}
      </button>
    );
  }
  return (
    <span
      className="inline-confirm"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setConfirming(false);
        }
      }}
    >
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={async () => {
          await onConfirm?.();
          setConfirming(false);
        }}
      >
        {confirmLabel}
      </button>
      <button
        type="button"
        className="link-button"
        disabled={busy}
        onClick={() => setConfirming(false)}
      >
        Cancel
      </button>
    </span>
  );
}

function GenerateModal({ workOrders, openTasks, preselectedWorkOrderId, onClose, onDone }) {
  const now = new Date();
  const eligible = workOrders.filter(
    (order) => order.status === 'open' && (order.pendingTaskCount ?? 0) > 0,
  );
  const [selected, setSelected] = useState(() => {
    if (
      preselectedWorkOrderId &&
      eligible.some((order) => String(order.id) === String(preselectedWorkOrderId))
    ) {
      return [preselectedWorkOrderId];
    }
    return [];
  });
  const [startAt, setStartAt] = useState(() => toFacilityInput(nowRoundedUp30(now)));
  const [endAt, setEndAt] = useState(() =>
    toFacilityInput(new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000)),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const toggle = (id) => {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const horizonStartIso = fromFacilityInput(startAt);
  const horizonEndIso = fromFacilityInput(endAt);
  let outsideCount = 0;
  if (horizonStartIso && horizonEndIso) {
    const horizonStartMs = new Date(horizonStartIso).getTime();
    const horizonEndMs = new Date(horizonEndIso).getTime();
    const selectedSet = new Set(selected.map(String));
    outsideCount = openTasks.filter((task) => {
      const workOrderId = String(task.workOrderId?.id ?? task.workOrderId ?? '');
      if (!selectedSet.has(workOrderId) || task.status !== 'pending') {
        return false;
      }
      if (!task.windowStart || !task.windowEnd) {
        return false;
      }
      return (
        new Date(task.windowEnd).getTime() < horizonStartMs ||
        new Date(task.windowStart).getTime() > horizonEndMs
      );
    }).length;
  }

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.schedules.propose({
        workOrderIds: selected,
        horizon: {
          startAt: horizonStartIso,
          endAt: horizonEndIso,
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
    <Modal open title="Generate proposal" micro="CSP scheduling" onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <p className="modal-context">
          Select the work orders to schedule. Tasks are placed on 30-minute slots inside their
          requested windows; the solver proposes times, technician teams and bays without
          reserving anything.
        </p>

        <div className="check-list">
          {eligible.length === 0 ? (
            <p className="loading-line">No open work orders have pending tasks.</p>
          ) : (
            eligible.map((order) => (
              <label className="checkbox-row" key={order.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(order.id)}
                  onChange={() => toggle(order.id)}
                />
                <span>
                  <span className="u-mono">{order.code}</span> · {order.title}
                  <span className="check-list-meta">
                    {order.pendingTaskCount} pending · {order.taskCount} tasks ·{' '}
                    {order.aircraftId?.registration ?? '—'}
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

        {outsideCount > 0 ? (
          <p className="section-hint">
            {outsideCount} task{outsideCount === 1 ? ' has a window' : 's have windows'} outside
            this horizon and may stay unscheduled.
          </p>
        ) : null}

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

  const assignments = (schedule.assignments ?? []).filter(
    (assignment) => assignment.status !== 'superseded',
  );
  const movable = assignments.filter((assignment) =>
    ['pending', 'scheduled'].includes(assignment.taskId?.status),
  );
  const locked = assignments.filter(
    (assignment) =>
      !['pending', 'scheduled'].includes(assignment.taskId?.status),
  );

  const toggle = (id) => {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const submit = async (event) => {
    event.preventDefault();
    if (selected.length === 0) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await api.schedules.repair(schedule.id, { affectedTaskIds: selected });
      setSelected([]);
      onClose();
      await onDone(created);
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
          {movable.map((assignment) => {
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
          {locked.map((assignment) => {
            const task = assignment.taskId;
            const taskId = String(task?.id ?? task?._id ?? assignment.taskId);
            return (
              <label className="checkbox-row is-disabled" key={`locked-${taskId}`}>
                <input type="checkbox" disabled checked={false} readOnly />
                <span>
                  <span className="u-mono">{task?.code ?? 'Task'}</span> · {task?.title ?? ''}
                  <span className="check-list-meta">
                    Locked · {task?.status ?? 'immutable'}
                  </span>
                </span>
              </label>
            );
          })}
        </div>

        {movable.length === 0 ? (
          <p className="card-footnote">
            No tasks on this schedule can be moved (in progress, completed or cancelled).
          </p>
        ) : null}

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
            <StatusTag tone={stateTone(item)}>{stateLabel(item)}</StatusTag>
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
    <Modal open title={formatLongDayKey(day)} micro="Day schedule" onClose={onClose}>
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
                  <StatusTag tone={stateTone(item)}>{stateLabel(item)}</StatusTag>
                </div>
                <span className="day-agenda-title">{item.title}</span>
                <span className="day-agenda-meta">
                  {item.kind === 'conflict'
                    ? item.reason ?? 'Unscheduled conflict'
                    : `${item.technicians?.length ? item.technicians.map((technician) => technician.name ?? technician.code).join(', ') : 'No technicians'}${item.bayName ? ` · ${item.bayName}` : ''}${item.status === 'in_progress' ? ` · ${item.progressPercent ?? 0}%` : ''}`}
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
  const [startAtInput, setStartAtInput] = useState(() => toFacilityInput(request.startAt));
  const [endAtInput, setEndAtInput] = useState(() => toFacilityInput(request.endAt));
  const [selectedTechIds, setSelectedTechIds] = useState([]);
  const [bayId, setBayId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const startTouched = useRef(false);
  const endTouched = useRef(false);

  const startIso = fromFacilityInput(startAtInput);
  const endIso = fromFacilityInput(endAtInput);
  const durationMinutes = Number(request.durationMinutes) || 60;
  let timeError = null;
  if (!startIso || !endIso) {
    timeError = 'Enter a valid start and end time.';
  } else {
    const startMs = new Date(startIso).getTime();
    const endMs = new Date(endIso).getTime();
    if (endMs - startMs !== durationMinutes * 60000) {
      timeError = `The slot must be exactly ${durationMinutes} minutes long.`;
    } else if (startMs < Date.now() - 60000) {
      timeError = 'The slot cannot start in the past.';
    } else if (
      request.windowStart &&
      request.windowEnd &&
      (startMs < new Date(request.windowStart).getTime() ||
        endMs > new Date(request.windowEnd).getTime())
    ) {
      timeError = 'The slot must stay inside the requested window.';
    }
  }
  const validWindow = !timeError;
  const isManual = request.kind === 'manual';

  // Start from the earliest feasible slot (manual scheduling, or moving an expired booking).
  useEffect(() => {
    if (!isManual && !request.autoFuture) {
      return undefined;
    }
    const qualifications = request.requirements ?? [];
    if (!qualifications.length) {
      return undefined;
    }
    let cancelled = false;
    const payload = {
      durationMinutes,
      windowStart: request.windowStart ?? null,
      windowEnd: request.windowEnd ?? null,
      bayRequired: Boolean(request.bayRequired),
      qualificationRequirements: qualifications,
      ...(request.parts?.length ? { parts: request.parts } : {}),
    };
    api.availability
      .feasibility(payload)
      .then((result) => {
        if (cancelled || !result || result.status !== 'available' || !result.suggestedStartAt) {
          return;
        }
        if (startTouched.current || endTouched.current) {
          return;
        }
        const suggested = new Date(result.suggestedStartAt);
        if (request.dayKey && facilityDayKey(suggested) !== request.dayKey) {
          return;
        }
        setStartAtInput(toFacilityInput(suggested));
        setEndAtInput(toFacilityInput(new Date(suggested.getTime() + durationMinutes * 60000)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isManual, request, durationMinutes]);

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
    if (!isManual || !validWindow || techAvailability.status !== 'ready') {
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
  }, [isManual, validWindow, request.requirements, techAvailability.status, techAvailability.data]);

  useEffect(() => {
    if (!isManual || !validWindow || bayAvailability.status !== 'ready') {
      return;
    }
    if (!request.bayRequired) {
      setBayId('');
      return;
    }
    const firstAvailable = (bayAvailability.data ?? []).find((bay) => bay.available);
    setBayId(firstAvailable?.id ?? '');
  }, [isManual, validWindow, request.bayRequired, bayAvailability.status, bayAvailability.data]);

  const toggleTechnician = (id) => {
    setSelectedTechIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const commit = async () => {
    setError(null);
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

  const submit = (event) => {
    event.preventDefault();
    setError(null);
    if (timeError) {
      setError(timeError);
      return;
    }
    if (isManual && selectedTechIds.length === 0) {
      setError('Select at least one technician for this task.');
      return;
    }
    if (isManual) {
      setReviewing(true);
      return;
    }
    void commit();
  };

  const selectedTechnicians = selectedTechIds
    .map((id) => technicians.find((technician) => technician.id === id))
    .filter(Boolean);
  const selectedBay =
    (bayAvailability.data ?? []).find((bay) => bay.id === bayId) ?? null;
  const hasWindow = Boolean(request.windowStart && request.windowEnd);
  const slotMatchesWindow =
    hasWindow &&
    Boolean(startIso && endIso) &&
    new Date(request.windowStart).getTime() === new Date(startIso).getTime() &&
    new Date(request.windowEnd).getTime() === new Date(endIso).getTime();

  if (isManual && reviewing) {
    return (
      <Modal
        open
        title="Proposed schedule"
        micro={`${request.workOrderCode ?? 'Work order'} · ${request.code}`}
        onClose={onClose}
      >
        <div className="form-grid">
          <p className="confirm-message">
            {`Approve this proposed schedule for ${request.code} · ${request.title}?`}
          </p>
          {hasWindow ? (
            <TimeCapsule
              label="Requested window"
              startAt={request.windowStart}
              endAt={request.windowEnd}
              tone="requested"
            />
          ) : null}
          <TimeCapsule
            label="Proposed slot"
            startAt={startIso}
            endAt={endIso}
            durationMinutes={durationMinutes}
          />
          {slotMatchesWindow ? (
            <p className="time-capsule-note">Matches the requested window.</p>
          ) : null}
          <dl className="detail-list">
            <div>
              <dt>Technicians</dt>
              <dd>
                {selectedTechnicians.length
                  ? selectedTechnicians
                      .map((technician) => technician.name ?? technician.code)
                      .join(', ')
                  : 'None'}
              </dd>
            </div>
            <div>
              <dt>Bay</dt>
              <dd>{selectedBay ? `${selectedBay.code} · ${selectedBay.name}` : 'None'}</dd>
            </div>
          </dl>
          <p className="card-footnote">
            Approving creates and approves the booking after the backend revalidates
            technicians, bays, prerequisites and parts. Denying leaves nothing booked.
          </p>
          {error ? (
            <div>
              <p className="form-error" role="alert">
                {error}
              </p>
              <button
                type="button"
                className="link-button"
                onClick={() => {
                  setError(null);
                  setReviewing(false);
                }}
              >
                Back to edit
              </button>
            </div>
          ) : null}
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              disabled={saving}
              onClick={onClose}
            >
              Deny
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving}
              onClick={commit}
            >
              {saving ? 'Saving…' : 'Approve schedule'}
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      title={isManual ? 'Schedule task' : 'Confirm reschedule'}
      micro={`${request.workOrderCode ?? 'Work order'} · ${request.code}`}
      onClose={onClose}
    >
      <form className="form-grid" onSubmit={submit}>
        <div className="schedule-form-context">
          <p className="confirm-message">
            <span className="u-mono">
              {request.workOrderCode ? `${request.workOrderCode} / ` : ''}
              {request.code}
            </span>
            {request.title ? ` · ${request.title}` : ''}
          </p>
          <p className="card-footnote">
            {isManual
              ? 'Compare the requested window with the proposed slot, then pick the team and bay.'
              : 'Compare the current booking with the new slot, then confirm the move.'}
          </p>
        </div>

        <div className="time-capsule-pair">
          {isManual ? (
            hasWindow ? (
              <TimeCapsule
                label="Requested window"
                startAt={request.windowStart}
                endAt={request.windowEnd}
                tone="requested"
              />
            ) : (
              <div className="time-capsule time-capsule-neutral">
                <span className="time-capsule-label">Requested window</span>
                <div className="time-capsule-body">
                  <span className="time-capsule-anytime">Any time</span>
                  <span className="time-capsule-duration">{durationMinutes} min task</span>
                </div>
              </div>
            )
          ) : (
            <TimeCapsule
              label="Current booking"
              startAt={request.originalStartAt}
              endAt={request.originalEndAt}
              tone="requested"
            />
          )}
          {startIso && endIso ? (
            <TimeCapsule label="Proposed slot" startAt={startIso} endAt={endIso} />
          ) : (
            <div className="time-capsule time-capsule-proposed">
              <span className="time-capsule-label">Proposed slot</span>
              <div className="time-capsule-body">
                <span className="time-capsule-anytime">Enter a valid start and end time</span>
              </div>
            </div>
          )}
        </div>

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
              onChange={(event) => {
                startTouched.current = true;
                setStartAtInput(event.target.value);
              }}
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
              onChange={(event) => {
                endTouched.current = true;
                setEndAtInput(event.target.value);
              }}
              required
            />
          </div>
        </div>

        {timeError ? (
          <p className="form-error" role="alert">
            {timeError}
          </p>
        ) : null}

        {isManual ? (
          <>
            <div>
              <span className="field-label">Required team</span>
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
              {!validWindow ? (
                <p className="card-footnote">
                  Fix the time slot to check technician availability.
                </p>
              ) : techAvailability.status === 'loading' ? (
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
              {validWindow && request.bayRequired && bays.length === 0 ? (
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
          <button type="submit" className="btn btn-primary" disabled={saving || Boolean(timeError)}>
            {saving ? 'Saving…' : isManual ? 'Review proposed schedule' : 'Confirm move'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ProposalDetailModal({ schedule, canWrite, busy, error, onClose, onApprove, onReject }) {
  const assignments = (schedule.assignments ?? []).filter(
    (assignment) => assignment.status !== 'superseded',
  );
  const unscheduled = schedule.unscheduled ?? [];
  const changes = schedule.changes ?? [];
  const metrics = schedule.metrics ?? {};
  const isProposed = schedule.status === 'proposed';
  const techName = (tech) => tech?.name ?? tech?.code ?? String(tech);
  const assignmentFor = (taskId) =>
    assignments.find((assignment) => String(assignment.taskId?.id ?? assignment.taskId) === String(taskId));

  return (
    <Modal
      open
      title={`${shortId(schedule.id)} · ${kindLabel(schedule.kind)}`}
      micro={schedule.status === 'proposed' ? 'Proposal' : 'Schedule'}
      onClose={onClose}
    >
      <dl className="detail-list">
        <div>
          <dt>Kind</dt>
          <dd>{kindLabel(schedule.kind)}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <StatusTag tone={STATUS_TONES[schedule.status] ?? 'requested'}>
              {schedule.status}
            </StatusTag>
          </dd>
        </div>
        <div>
          <dt>Created</dt>
          <dd>{formatWhen(schedule.createdAt)}</dd>
        </div>
        {schedule.approvedAt ? (
          <div>
            <dt>Approved</dt>
            <dd>{formatWhen(schedule.approvedAt)}</dd>
          </div>
        ) : null}
        <div>
          <dt>Runtime</dt>
          <dd>{metrics.runtimeMs != null ? `${metrics.runtimeMs} ms` : '—'}</dd>
        </div>
        {schedule.kind === 'repair' && metrics.changedTaskCount != null ? (
          <div>
            <dt>Moved tasks</dt>
            <dd>{metrics.changedTaskCount}</dd>
          </div>
        ) : null}
        {schedule.kind === 'manual' && metrics.activityCategory?.name ? (
          <div>
            <dt>Activity</dt>
            <dd>{metrics.activityCategory.name}</dd>
          </div>
        ) : null}
      </dl>

      <SectionHeader title="Assignments" />
      {assignments.length === 0 ? (
        <p className="card-footnote">No live assignments in this schedule.</p>
      ) : (
        <DataTable
          columns={[
            {
              key: 'task',
              label: 'Task',
              render: (row) => (
                <span>
                  <span className="u-mono">{row.taskId?.code ?? 'Task'}</span> ·{' '}
                  {row.taskId?.title ?? ''}
                </span>
              ),
            },
            {
              key: 'when',
              label: 'When',
              render: (row) => (
                <span className="u-mono">
                  {formatWhen(row.startAt)} → {timeLabel(row.endAt)}
                </span>
              ),
            },
            {
              key: 'team',
              label: 'Technicians',
              render: (row) => (row.technicianIds ?? []).map(techName).join(', ') || '—',
            },
            {
              key: 'bay',
              label: 'Bay',
              render: (row) => row.bayId?.name ?? row.bayId?.code ?? '—',
            },
          ]}
          rows={assignments}
        />
      )}

      {unscheduled.length > 0 ? (
        <>
          <SectionHeader title="Unscheduled" />
          <ul className="detail-list">
            {unscheduled.map((item) => (
              <li key={item.taskId?.id ?? item.taskId}>
                <span className="u-mono">{item.taskId?.code ?? 'Task'}</span> — {item.reason}
                {item.conflicts?.length ? (
                  <span className="section-hint"> · {item.conflicts.join(' · ')}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {schedule.kind === 'repair' ? (
        <>
          <SectionHeader title="Moves" hint="What changes if this repair is approved" />
          {changes.length === 0 ? (
            <p className="card-footnote">No moves recorded.</p>
          ) : (
            <ul className="repair-moves">
              {changes.map((change) => {
                const taskId = String(change.taskId);
                const newAssignment = assignmentFor(taskId);
                const from = change.from;
                const to = change.to;
                const taskRef = newAssignment?.taskId;
                const lines = [];
                const timeChanged =
                  !from ||
                  !to ||
                  new Date(from.startAt).getTime() !== new Date(to.startAt).getTime() ||
                  new Date(from.endAt).getTime() !== new Date(to.endAt).getTime();
                if (timeChanged) {
                  lines.push(
                    `Time: ${
                      from
                        ? `${formatWhen(from.startAt)} → ${formatWhen(from.endAt)}`
                        : 'Not booked'
                    } → ${
                      to ? `${formatWhen(to.startAt)} → ${formatWhen(to.endAt)}` : 'Not booked'
                    }`,
                  );
                }
                const teamChanged =
                  !from ||
                  !to ||
                  differs(
                    (from.technicianIds ?? []).map(String).sort().join(','),
                    (to.technicianIds ?? []).map(String).sort().join(','),
                  );
                if (teamChanged) {
                  const toNames = newAssignment
                    ? (newAssignment.technicianIds ?? []).map(techName).join(', ')
                    : (to?.technicianIds ?? []).map(String).join(', ');
                  lines.push(
                    `Team: ${
                      from?.technicianIds?.length
                        ? from.technicianIds.map(String).join(', ')
                        : 'None'
                    } → ${toNames || 'None'}`,
                  );
                }
                const bayChanged =
                  !from || !to || String(from.bayId ?? '') !== String(to.bayId ?? '');
                if (bayChanged) {
                  lines.push(
                    `Bay: ${from?.bayId ?? 'None'} → ${
                      newAssignment?.bayId
                        ? newAssignment.bayId.name ?? newAssignment.bayId.code
                        : to?.bayId ?? 'None'
                    }`,
                  );
                }
                return (
                  <li key={taskId} className="repair-move">
                    <strong className="u-mono">{taskRef?.code ?? 'Task'}</strong>
                    {taskRef?.title ? ` · ${taskRef.title}` : ''}
                    {lines.length ? (
                      lines.map((line) => (
                        <span key={line} className="repair-move-line">
                          {line}
                        </span>
                      ))
                    ) : (
                      <span className="repair-move-line">unchanged</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : null}

      {error ? (
        <Alert tone="conflict" title="The proposal could not be updated">
          {error}
        </Alert>
      ) : null}

      <div className="form-actions">
        {canWrite && isProposed ? (
          <>
            <InlineConfirmAction
              label="Approve proposal"
              confirmLabel="Confirm approve"
              className="btn btn-primary"
              busy={busy}
              onConfirm={onApprove}
            />
            <InlineConfirmAction
              label="Reject"
              confirmLabel="Confirm reject"
              className="btn btn-secondary"
              busy={busy}
              onConfirm={onReject}
            />
          </>
        ) : null}
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

export default function SchedulingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState(() => {
    const requested = searchParams.get('tab');
    return TABS.includes(requested) ? requested : 'Assign staff';
  });
  const [range, setRange] = useState(initialRange);
  const canWrite = canManageRecords(useViewerRole());
  const [calendarAnchor, setCalendarAnchor] = useState(() => facilityToday().dayKey);
  const [generating, setGenerating] = useState(false);
  const [repairing, setRepairing] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [taskPopup, setTaskPopup] = useState(null);
  const [conflictPopup, setConflictPopup] = useState(null);
  const [dayPopup, setDayPopup] = useState(null);
  const [manualRequest, setManualRequest] = useState(null);
  const [dragOverKey, setDragOverKey] = useState(null);
  const [notice, setNotice] = useState(null);
  const [targetedTaskId, setTargetedTaskId] = useState(null);
  const handledTaskRef = useRef(null);
  const handledWorkOrderRef = useRef(null);

  const deepTaskId = searchParams.get('task');
  const deepAssign = searchParams.get('assign');
  const deepReschedule = searchParams.get('reschedule');
  const deepWorkOrderId = searchParams.get('workOrder');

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

  const workOrderById = useMemo(
    () => new Map(workOrders.map((order) => [String(order.id), order])),
    [workOrders],
  );

  const proposed = schedules.filter((schedule) => schedule.status === 'proposed');
  const approved = schedules.filter((schedule) => schedule.status === 'approved');

  const { liveApprovedItems, completedItems, proposedItems } = useMemo(() => {
    const live = [];
    const completed = [];
    const proposedList = [];
    for (const schedule of schedules) {
      for (const assignment of schedule.assignments ?? []) {
        const task = assignment.taskId;
        const taskId = String(task?.id ?? task?._id ?? assignment.taskId);
        const item = {
          id: `${schedule.id}-${taskId}`,
          kind: 'task',
          scheduleId: schedule.id,
          scheduleStatus: schedule.status,
          taskId,
          code: task?.code ?? 'Task',
          title: task?.title ?? '',
          status: task?.status,
          progressPercent: task?.progressPercent ?? 0,
          workOrderId: task?.workOrderId?.id ?? task?.workOrderId ?? null,
          workOrderCode: task?.workOrderId?.code ?? null,
          technicians: assignment.technicianIds ?? [],
          technicianIds: (assignment.technicianIds ?? []).map(
            (technician) => technician.id ?? technician,
          ),
          bayId: assignment.bayId?.id ?? assignment.bayId ?? null,
          bayName: assignment.bayId?.name ?? null,
          windowStart: task?.windowStart ?? null,
          windowEnd: task?.windowEnd ?? null,
          startAt: assignment.startAt,
          endAt: assignment.endAt,
        };
        if (schedule.status === 'approved' && assignment.status === 'approved') {
          if (task?.status === 'completed') {
            completed.push(item);
          } else if (!EXCLUDED_TASK_STATUSES.has(task?.status)) {
            live.push(item);
          }
        } else if (schedule.status === 'proposed' && assignment.status !== 'superseded') {
          if (!EXCLUDED_TASK_STATUSES.has(task?.status)) {
            proposedList.push(item);
          }
        }
      }
    }
    return { liveApprovedItems: live, completedItems: completed, proposedItems: proposedList };
  }, [schedules]);

  const approvedTaskIds = useMemo(
    () => new Set(liveApprovedItems.map((item) => String(item.taskId))),
    [liveApprovedItems],
  );
  const proposedTaskIds = useMemo(
    () => new Set(proposedItems.map((item) => String(item.taskId))),
    [proposedItems],
  );

  const schedulableTasks = useMemo(
    () =>
      openTasks.filter((task) => {
        const workOrderId = String(task.workOrderId?.id ?? task.workOrderId ?? '');
        const workOrder = workOrderById.get(workOrderId);
        return !workOrder || ACTIVE_WORK_ORDER_STATUSES.has(workOrder.status);
      }),
    [openTasks, workOrderById],
  );

  const conflictTasks = useMemo(
    () => schedulableTasks.filter((task) => !approvedTaskIds.has(String(task.id))),
    [schedulableTasks, approvedTaskIds],
  );

  const unscheduledReasons = useMemo(() => {
    const map = new Map();
    const ordered = [...proposed].sort(
      (left, right) => new Date(right.createdAt ?? 0) - new Date(left.createdAt ?? 0),
    );
    for (const schedule of ordered) {
      for (const entry of schedule.unscheduled ?? []) {
        const taskId = String(entry.taskId?.id ?? entry.taskId ?? '');
        if (taskId && !map.has(taskId)) {
          map.set(taskId, entry);
        }
      }
    }
    return map;
  }, [proposed]);

  const conflictItems = useMemo(
    () =>
      conflictTasks.map((task) => {
        const entry = unscheduledReasons.get(String(task.id));
        return {
          id: `conflict-${task.id}`,
          kind: 'conflict',
          scheduleStatus: 'conflict',
          taskId: String(task.id),
          code: task.code ?? 'Task',
          title: task.title ?? '',
          status: task.status ?? 'unscheduled',
          workOrderId: task.workOrderId?.id ?? task.workOrderId ?? null,
          workOrderCode: task.workOrderId?.code ?? null,
          reason: entry?.reason ?? 'Not scheduled yet',
          conflicts: entry?.conflicts ?? [],
          startAt: task.windowStart ?? null,
          endAt: task.windowEnd ?? null,
          windowStart: task.windowStart ?? null,
          windowEnd: task.windowEnd ?? null,
        };
      }),
    [conflictTasks, unscheduledReasons],
  );

  const calendarItems = useMemo(
    () => [...liveApprovedItems, ...completedItems, ...proposedItems],
    [liveApprovedItems, completedItems, proposedItems],
  );

  const calendarEntries = useMemo(
    () => [...calendarItems, ...conflictItems.filter((item) => item.startAt && item.endAt)],
    [calendarItems, conflictItems],
  );

  const manualTasks = useMemo(
    () => schedulableTasks.filter((task) => !approvedTaskIds.has(String(task.id))),
    [schedulableTasks, approvedTaskIds],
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

  const runtimeSchedule = useMemo(() => {
    return [...schedules]
      .filter((schedule) => schedule.metrics?.runtimeMs != null)
      .sort((left, right) => new Date(right.createdAt ?? 0) - new Date(left.createdAt ?? 0))[0];
  }, [schedules]);
  const lastRuntime = runtimeSchedule?.metrics?.runtimeMs ?? null;

  const calendarDays = useMemo(
    () => Array.from({ length: range }, (_, index) => addDaysToDayKey(calendarAnchor, index)),
    [calendarAnchor, range],
  );
  const rangeUnit = range === 1 ? 'day' : `${range} days`;

  const shiftCalendar = (days) => {
    setCalendarAnchor((current) => addDaysToDayKey(current, days));
  };

  const resetCalendar = () => {
    setCalendarAnchor(facilityToday().dayKey);
  };

  const byDay = new Map();
  for (const item of calendarEntries) {
    const key = facilityDayKey(item.startAt);
    byDay.set(key, [...(byDay.get(key) ?? []), item]);
  }
  const dayPopupItems = dayPopup ? byDay.get(dayPopup) ?? [] : [];

  const clearDeepParams = () => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('task');
        next.delete('assign');
        next.delete('reschedule');
        return next;
      },
      { replace: true },
    );
  };

  const act = async (schedule, action) => {
    setBusyId(schedule.id);
    setActionError(null);
    try {
      if (action === 'approve') {
        const approvedSchedule = await api.schedules.approve(schedule.id, schedule.version);
        const liveCount = (approvedSchedule?.assignments ?? []).filter(
          (assignment) => assignment.status === 'approved',
        ).length;
        setNotice(
          `${shortId(schedule.id)} approved — ${liveCount} booking${liveCount === 1 ? ' is' : 's are'} live.`,
        );
      } else {
        await api.schedules.reject(schedule.id);
        setNotice(`${shortId(schedule.id)} rejected.`);
      }
      setDetailId(null);
      await reload();
    } catch (failure) {
      const detailText = Array.isArray(failure.details) ? failure.details.join(' · ') : '';
      setActionError(detailText ? `${failure.message}: ${detailText}` : failure.message);
    } finally {
      setBusyId(null);
    }
  };

  const openReschedule = (item, targetDayKey) => {
    if (!item?.scheduleId || !item?.taskId) {
      return;
    }
    const task =
      openTasks.find((candidate) => String(candidate.id) === String(item.taskId)) ?? null;
    const originalStart = new Date(item.startAt);
    const originalEnd = new Date(item.endAt);
    const durationMinutes = Math.max(1, Math.round((originalEnd - originalStart) / 60000));
    const windowStart = task?.windowStart ?? item.windowStart ?? null;
    const windowEnd = task?.windowEnd ?? item.windowEnd ?? null;
    let startAt = originalStart;
    if (targetDayKey && targetDayKey !== facilityDayKey(item.startAt)) {
      const parts = facilityParts(item.startAt);
      startAt = dayKeyToPktDate(targetDayKey, parts.hour, parts.minute);
    }
    let autoFuture = false;
    if (startAt.getTime() < Date.now() - 60000) {
      autoFuture = true;
      startAt = manualDefaults(
        { durationMinutes, windowStart, windowEnd },
        null,
      ).startAt;
    }
    const endAt = new Date(startAt.getTime() + durationMinutes * 60000);
    const fallbackOrder = workOrderById.get(String(item.workOrderId));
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
      durationMinutes,
      windowStart,
      windowEnd,
      originalStartAt: item.startAt,
      originalEndAt: item.endAt,
      startAt,
      endAt,
      autoFuture,
      dayKey: autoFuture ? null : targetDayKey ?? null,
      requirements: task?.qualificationRequirements ?? [],
      bayRequired: Boolean(task?.bayRequired),
      parts: (task?.parts ?? [])
        .map((requirement) => ({
          partId: String(
            requirement.partId?.id ?? requirement.partId?._id ?? requirement.partId ?? '',
          ),
          requiredQty: requirement.requiredQty,
        }))
        .filter((requirement) => requirement.partId && requirement.requiredQty > 0),
      technicians: item.technicians ?? [],
      bayName: item.bayName ?? null,
    });
  };

  const openManual = (task, targetDayKey) => {
    const defaults = manualDefaults(task, targetDayKey);
    setManualRequest({
      kind: 'manual',
      taskId: task.id,
      code: task.code,
      title: task.title,
      workOrderId: task.workOrderId?.id ?? task.workOrderId ?? null,
      workOrderCode: task.workOrderId?.code ?? null,
      durationMinutes: Number(task.durationMinutes) || 60,
      windowStart: task.windowStart ?? null,
      windowEnd: task.windowEnd ?? null,
      requirements: task.qualificationRequirements ?? [],
      bayRequired: Boolean(task.bayRequired),
      dayKey: targetDayKey ?? null,
      parts: (task.parts ?? [])
        .map((item) => ({
          partId: String(item.partId?.id ?? item.partId?._id ?? item.partId ?? ''),
          requiredQty: item.requiredQty,
        }))
        .filter((item) => item.partId && item.requiredQty > 0),
      startAt: defaults.startAt,
      endAt: defaults.endAt,
    });
  };

  // Deep links: /scheduling?task=<id>[&assign=1|&reschedule=1]
  useEffect(() => {
    if (!deepTaskId) {
      handledTaskRef.current = null;
      return undefined;
    }
    if (status !== 'ready' || handledTaskRef.current === deepTaskId) {
      return undefined;
    }
    const taskId = String(deepTaskId);
    const task = schedulableTasks.find((item) => String(item.id) === taskId) ?? null;
    const rawTask = openTasks.find((item) => String(item.id) === taskId) ?? null;
    const liveItem = liveApprovedItems.find((item) => String(item.taskId) === taskId) ?? null;
    const proposedItem = proposedItems.find((item) => String(item.taskId) === taskId) ?? null;
    const inPalette = manualTasks.some((item) => String(item.id) === taskId);

    if (!task && !rawTask && !liveItem && !proposedItem) {
      handledTaskRef.current = deepTaskId;
      setNotice('That task is not available for manual scheduling.');
      clearDeepParams();
      return undefined;
    }

    if (rawTask && !task) {
      const workOrderId = String(rawTask.workOrderId?.id ?? rawTask.workOrderId ?? '');
      const workOrder = workOrderById.get(workOrderId);
      if (workOrder?.status === 'draft' && canWrite) {
        handledTaskRef.current = deepTaskId;
        (async () => {
          try {
            await api.workOrders.transition(workOrderId, 'open');
            setNotice(`${workOrder.code ?? 'Work order'} opened for scheduling.`);
            await reload();
            openManual(rawTask);
          } catch (failure) {
            setActionError(failure.message);
            clearDeepParams();
          }
        })();
        return undefined;
      }
      handledTaskRef.current = deepTaskId;
      setNotice(
        workOrder?.status
          ? `${rawTask.code} can't be scheduled while ${workOrder.code ?? 'its work order'} is ${workOrder.status}.`
          : 'That task is not available for manual scheduling.',
      );
      clearDeepParams();
      return undefined;
    }

    handledTaskRef.current = deepTaskId;

    if (liveItem) {
      if (canWrite && !['in_progress', 'completed'].includes(liveItem.status)) {
        openReschedule(liveItem, facilityDayKey(liveItem.startAt));
      } else {
        setTargetedTaskId(taskId);
      }
      return undefined;
    }

    if (proposedItem) {
      if (canWrite && (deepAssign === '1' || deepReschedule === '1')) {
        openReschedule(proposedItem, facilityDayKey(proposedItem.startAt));
      } else {
        setTab('Proposals');
      }
      return undefined;
    }

    if (task && inPalette) {
      if (canWrite && (deepAssign === '1' || deepReschedule === '1')) {
        openManual(task);
      } else {
        setTargetedTaskId(taskId);
      }
      return undefined;
    }

    if (task) {
      setTargetedTaskId(taskId);
      return undefined;
    }

    setNotice('That task is not available for manual scheduling.');
    clearDeepParams();
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, deepTaskId, deepAssign, deepReschedule, canWrite]);

  // Scroll to and briefly highlight a deep-linked task.
  useEffect(() => {
    if (!targetedTaskId) {
      return undefined;
    }
    const selector = `[data-task-id="${targetedTaskId}"]`;
    const element = document.querySelector(selector);
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    const timer = setTimeout(() => {
      setTargetedTaskId((current) => (current === targetedTaskId ? null : current));
    }, 3000);
    return () => clearTimeout(timer);
  }, [targetedTaskId, tab, range, calendarAnchor]);

  // /scheduling?workOrder=<id> opens Generate proposal with that order preselected.
  useEffect(() => {
    if (status !== 'ready' || !deepWorkOrderId || !canWrite) {
      return;
    }
    if (handledWorkOrderRef.current === deepWorkOrderId) {
      return;
    }
    handledWorkOrderRef.current = deepWorkOrderId;
    setGenerating(true);
  }, [status, deepWorkOrderId, canWrite]);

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

  const handleDrop = (event, dayKey) => {
    event.preventDefault();
    setDragOverKey(null);
    const payload = readDrag(event);
    if (!payload) {
      return;
    }
    if (payload.kind === 'reschedule') {
      openReschedule(payload, dayKey);
    } else if (payload.kind === 'manual') {
      const task = schedulableTasks.find((item) => String(item.id) === String(payload.taskId));
      if (task && !proposedTaskIds.has(String(task.id))) {
        openManual(task, dayKey);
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
    clearDeepParams();
    await reload();
  };

  const detailSchedule = detailId
    ? schedules.find((schedule) => String(schedule.id) === String(detailId)) ?? null
    : null;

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
        <Alert tone="info" title="Scheduling update">
          {notice}
        </Alert>
      ) : null}

      <div className="ops-tiles">
        <div className="ops-tile">
          <span className="ops-tile-label">Approved bookings</span>
          <span className="ops-tile-value">{liveApprovedItems.length}</span>
          <span className="ops-tile-hint">Live approved assignments</span>
        </div>
        <div className="ops-tile is-warning">
          <span className="ops-tile-label">Proposals waiting</span>
          <span className="ops-tile-value">{proposed.length}</span>
          <span className="ops-tile-hint">Waiting for review</span>
        </div>
        <div className="ops-tile is-warning">
          <span className="ops-tile-label">Unscheduled tasks</span>
          <span className="ops-tile-value">{conflictTasks.length}</span>
          <span className="ops-tile-hint">Active tasks without a live booking</span>
        </div>
        <div className="ops-tile">
          <span className="ops-tile-label">Last solver runtime</span>
          <span className="ops-tile-value">
            {lastRuntime == null ? '—' : `${lastRuntime} ms`}
          </span>
          <span className="ops-tile-hint">Most recent proposal</span>
        </div>
      </div>

      <Tabs items={TABS} active={tab} onChange={setTab} />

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
                        const proposedItem =
                          proposedItems.find(
                            (item) => String(item.taskId) === String(task.id),
                          ) ?? null;
                        const targeted = String(targetedTaskId ?? '') === String(task.id);
                        return (
                          <div
                            key={task.id}
                            data-task-id={task.id}
                            className={`manual-task-item ${inProposal ? 'is-locked' : ''} ${targeted ? 'is-targeted' : ''}`.trim()}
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
                              canWrite && proposedItem ? (
                                <span className="row-actions">
                                  <StatusTag tone="proposed">In proposal</StatusTag>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-small"
                                    onClick={() =>
                                      openReschedule(
                                        proposedItem,
                                        facilityDayKey(proposedItem.startAt),
                                      )
                                    }
                                  >
                                    Reschedule
                                  </button>
                                </span>
                              ) : (
                                <StatusTag tone="proposed">In proposal</StatusTag>
                              )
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
                    {dayKeyToRangeLabel(calendarDays[0], calendarDays[calendarDays.length - 1])}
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
                {calendarDays.map((dayKey) => {
                  const items = byDay.get(dayKey) ?? [];
                  return (
                    <div
                      className={`month-cell is-clickable ${dragOverKey === dayKey ? 'is-drop-target' : ''}`.trim()}
                      key={dayKey}
                      onClick={() => setDayPopup(dayKey)}
                      onDragOver={(event) => dragOver(event, dayKey)}
                      onDragLeave={(event) => dragLeave(event, dayKey)}
                      onDrop={(event) => handleDrop(event, dayKey)}
                    >
                      <button
                        type="button"
                        className="month-day month-day-button u-mono"
                        onClick={(event) => {
                          event.stopPropagation();
                          setDayPopup(dayKey);
                        }}
                        aria-label={`View schedule for ${formatLongDayKey(dayKey, { year: false })}`}
                      >
                        {Number(dayKey.slice(-2))}
                      </button>
                      {items.slice(0, 2).map((item) => (
                        <button
                          type="button"
                          data-task-id={item.taskId}
                          className={`month-capsule-button u-mono ${String(targetedTaskId ?? '') === String(item.taskId) ? 'is-targeted' : ''}`.trim()}
                          key={item.id}
                          draggable={
                            canWrite &&
                            item.kind === 'task' &&
                            !['in_progress', 'completed'].includes(item.status)
                          }
                          onDragStart={(event) => {
                            if (
                              canWrite &&
                              item.kind === 'task' &&
                              !['in_progress', 'completed'].includes(item.status)
                            ) {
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
                {calendarDays.map((dayKey) => {
                  const items = byDay.get(dayKey) ?? [];
                  return (
                    <div
                      className={`calendar-day is-clickable ${dragOverKey === dayKey ? 'is-drop-target' : ''}`.trim()}
                      key={dayKey}
                      onClick={() => setDayPopup(dayKey)}
                      onDragOver={(event) => dragOver(event, dayKey)}
                      onDragLeave={(event) => dragLeave(event, dayKey)}
                      onDrop={(event) => handleDrop(event, dayKey)}
                    >
                      <button
                        type="button"
                        className="calendar-head calendar-head-button u-mono"
                        onClick={(event) => {
                          event.stopPropagation();
                          setDayPopup(dayKey);
                        }}
                      >
                        {formatDayKey(dayKey, { weekday: true, year: false })}
                      </button>
                      <div className="calendar-body">
                        {items.length === 0 ? (
                          <span className="calendar-empty">No bookings</span>
                        ) : (
                          items.map((item) => {
                            const draggable =
                              canWrite &&
                              item.kind === 'task' &&
                              !['in_progress', 'completed'].includes(item.status);
                            return (
                              <div
                                className={`capsule ${capsuleClass(item)} ${
                                  draggable ? 'is-draggable' : ''
                                } ${String(targetedTaskId ?? '') === String(item.taskId) ? 'is-targeted' : ''}`.trim()}
                                key={item.id}
                                data-task-id={item.taskId}
                                draggable={draggable}
                                onDragStart={(event) => {
                                  if (draggable) {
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
                                    {item.kind === 'task' &&
                                    item.scheduleStatus === 'approved' &&
                                    item.status === 'in_progress' ? (
                                      <span className="capsule-progress">
                                        {item.progressPercent ?? 0}%
                                      </span>
                                    ) : null}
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
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="legend">
              <StatusTag tone="proposed">Proposed</StatusTag>
              <StatusTag tone="approved">Approved</StatusTag>
              <StatusTag tone="progress">In progress</StatusTag>
              <StatusTag tone="approved">Completed</StatusTag>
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
                  { key: 'kind', label: 'Kind', render: (row) => kindLabel(row.kind) },
                  {
                    key: 'assigned',
                    label: 'Assigned',
                    align: 'right',
                    render: (row) => row.assignments.length,
                  },
                  {
                    key: 'unscheduled',
                    label: 'Unscheduled',
                    align: 'right',
                    render: (row) => row.unscheduled?.length ?? 0,
                  },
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
                          onClick={() => setDetailId(row.id)}
                        >
                          View
                        </button>
                        {canWrite ? (
                          <>
                            <InlineConfirmAction
                              label="Approve"
                              confirmLabel="Confirm approve"
                              busy={busyId === row.id}
                              onConfirm={() => act(row, 'approve')}
                            />
                            <InlineConfirmAction
                              label="Reject"
                              confirmLabel="Confirm reject"
                              busy={busyId === row.id}
                              onConfirm={() => act(row, 'reject')}
                            />
                          </>
                        ) : null}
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
                  { key: 'kind', label: 'Kind', render: (row) => kindLabel(row.kind) },
                  {
                    key: 'assigned',
                    label: 'Assigned',
                    align: 'right',
                    render: (row) => row.assignments.length,
                  },
                  {
                    key: 'approvedAt',
                    label: 'Approved',
                    render: (row) => formatWhen(row.approvedAt),
                  },
                  {
                    key: 'status',
                    label: 'Status',
                    render: () => <StatusTag tone="approved">Approved</StatusTag>,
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
                          onClick={() => setDetailId(row.id)}
                        >
                          View
                        </button>
                        {canWrite ? (
                          <button
                            type="button"
                            className="link-button"
                            onClick={() => setRepairing(row)}
                          >
                            Request repair
                          </button>
                        ) : null}
                      </span>
                    ),
                  },
                ]}
                rows={approved}
              />
            )
          ) : null}

          {tab === 'Conflicts' ? (
            conflictItems.length === 0 ? (
              <EmptyState title="No unresolved tasks">
                Every active task has a live approved booking.
              </EmptyState>
            ) : (
              <div className="alert-list">
                {conflictItems.map((item) => (
                  <Alert
                    key={item.id}
                    tone="conflict"
                    title={`${item.code} · ${item.title || 'unscheduled'}`}
                    action={
                      <span className="row-actions">
                        {canWrite ? (
                          <Link
                            className="link-button"
                            to={`/scheduling?task=${item.taskId}&assign=1`}
                          >
                            Schedule task
                          </Link>
                        ) : null}
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => setConflictPopup(item)}
                        >
                          Conflict details
                        </button>
                      </span>
                    }
                  >
                    {item.reason}
                    {item.conflicts?.length ? ` · ${item.conflicts.join(' · ')}` : ''}
                  </Alert>
                ))}
              </div>
            )
          ) : null}
        </Card>
      ) : null}

      {generating ? (
        <GenerateModal
          workOrders={workOrders}
          openTasks={openTasks}
          preselectedWorkOrderId={deepWorkOrderId}
          onClose={() => setGenerating(false)}
          onDone={() => {
            setTab('Proposals');
            return reload();
          }}
        />
      ) : null}

      {repairing ? (
        <RepairModal
          key={repairing.id}
          schedule={repairing}
          onClose={() => setRepairing(null)}
          onDone={async (created) => {
            setTab('Proposals');
            setNotice(
              `${shortId(created?.id ?? repairing.id)} repair proposal created — review the proposed moves.`,
            );
            await reload();
          }}
        />
      ) : null}

      {detailSchedule ? (
        <ProposalDetailModal
          schedule={detailSchedule}
          canWrite={canWrite}
          busy={busyId === detailSchedule.id}
          error={actionError}
          onClose={() => {
            setDetailId(null);
            setActionError(null);
          }}
          onApprove={() => act(detailSchedule, 'approve')}
          onReject={() => act(detailSchedule, 'reject')}
        />
      ) : null}

      <ScheduleTaskModal
        item={taskPopup}
        onClose={() => setTaskPopup(null)}
        onReschedule={
          canWrite && taskPopup && !['in_progress', 'completed'].includes(taskPopup.status)
            ? (item) => openReschedule(item, facilityDayKey(item.startAt))
            : undefined
        }
      />
      <ScheduleConflictModal item={conflictPopup} onClose={() => setConflictPopup(null)} />
      <DayScheduleModal day={dayPopup} items={dayPopupItems} onClose={() => setDayPopup(null)} />
      {manualRequest ? (
        <ManualScheduleModal
          key={`${manualRequest.kind}-${manualRequest.taskId}-${new Date(manualRequest.startAt).getTime()}`}
          request={manualRequest}
          onClose={() => {
            setManualRequest(null);
            clearDeepParams();
          }}
          onDone={finishManual}
        />
      ) : null}
    </div>
  );
}
