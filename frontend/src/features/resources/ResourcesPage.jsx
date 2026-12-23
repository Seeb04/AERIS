import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { api } from '../../shared/api.js';
import { useViewerRole } from '../../shared/auth.jsx';
import { canManageRecords } from '../../shared/permissions.js';
import { useResource } from '../../shared/useResource.js';
import {
  Alert,
  BlockSkeleton,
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

const EMPTY_FORM = { type: 'technician', code: '', name: '', qualifications: '' };

function localInput(date) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 16);
}

function dateInput(date) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 10);
}

function dayKey(value) {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`;
}

function timeLabel(value) {
  return new Date(value).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function CalendarSkeleton() {
  return (
    <div className="skeleton-days" aria-hidden="true">
      {Array.from({ length: 3 }, (_, day) => (
        <div className="skeleton-day" key={day}>
          <span className="skeleton skeleton-cell" style={{ width: '45%' }} />
          <span className="skeleton skeleton-cell" style={{ width: '85%' }} />
          <span className="skeleton skeleton-cell" style={{ width: '65%' }} />
        </div>
      ))}
    </div>
  );
}

const BOOKING_VIEWS = [
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'custom', label: 'Custom' },
];

function bookingRange(view, date, customFrom, customTo) {
  const selected = new Date(`${date}T00:00:00`);
  if (view === 'custom') {
    const start = new Date(`${customFrom}T00:00:00`);
    const end = new Date(`${customTo}T00:00:00`);
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end > start) {
      return { start, end: new Date(end.getTime() + 24 * 60 * 60 * 1000) };
    }
  }
  if (view === 'month') {
    return {
      start: new Date(selected.getFullYear(), selected.getMonth(), 1),
      end: new Date(selected.getFullYear(), selected.getMonth() + 1, 1),
    };
  }
  const length = view === 'day' ? 1 : 7;
  return {
    start: selected,
    end: new Date(selected.getTime() + length * 24 * 60 * 60 * 1000),
  };
}

function ResourceBookings({ resource }) {
  const [view, setView] = useState('week');
  const [date, setDate] = useState(() => dateInput(new Date()));
  const [customFrom, setCustomFrom] = useState(() => dateInput(new Date()));
  const [customTo, setCustomTo] = useState(() =>
    dateInput(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)),
  );

  const { start: base, end } = bookingRange(view, date, customFrom, customTo);
  const span = Math.round((end - base) / (24 * 60 * 60 * 1000));
  const from = base.toISOString();
  const to = end.toISOString();

  const { status, data, error } = useResource(
    () =>
      resource
        ? api.resources.bookings(resource.id, { from, to })
        : Promise.resolve(null),
    [resource?.id, from, to],
  );

  if (!resource) {
    return null;
  }

  const bookings = data?.bookings ?? [];
  const days = Array.from({ length: span }, (_, index) =>
    new Date(base.getTime() + index * 24 * 60 * 60 * 1000),
  );
  const byDay = new Map();
  for (const booking of bookings) {
    const key = dayKey(booking.startAt);
    byDay.set(key, [...(byDay.get(key) ?? []), booking]);
  }

  const hours = Array.from({ length: 10 }, (_, index) => 8 + index);

  return (
    <>
      <div className="calendar-controls">
        <div className="range-row">
          {BOOKING_VIEWS.map((option) => (
            <button
              key={option.key}
              type="button"
              className={`chip ${view === option.key ? 'is-active' : ''}`.trim()}
              onClick={() => setView(option.key)}
            >
              {option.label}
            </button>
          ))}
        </div>
        {view === 'custom' ? (
          <div className="range-row">
            <input
              className="field"
              type="date"
              aria-label="From date"
              value={customFrom}
              onChange={(event) => setCustomFrom(event.target.value)}
            />
            <input
              className="field"
              type="date"
              aria-label="To date"
              value={customTo}
              onChange={(event) => setCustomTo(event.target.value)}
            />
          </div>
        ) : (
          <input
            className="field"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            aria-label="Calendar date"
          />
        )}
      </div>

      {status === 'loading' && !data ? <CalendarSkeleton /> : null}
      {status === 'loading' && data ? <div className="skeleton skeleton-bar" aria-hidden="true" /> : null}
      {status === 'error' ? (
        <Alert tone="conflict" title="Could not load bookings">
          {error?.message}
        </Alert>
      ) : null}

      {data && view === 'week' ? (
        <div className="calendar">
          {days.map((day) => {
            const items = byDay.get(dayKey(day)) ?? [];
            return (
              <div className="calendar-day" key={dayKey(day)}>
                <div className="calendar-head u-mono">
                  {day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}
                </div>
                <div className="calendar-body">
                  {items.length === 0 ? (
                    <span className="calendar-empty">Free</span>
                  ) : (
                    items.map((booking) => (
                      <div className="capsule capsule-approved" key={`${booking.scheduleId}-${booking.taskCode}-${booking.startAt}`}>
                        <span className="capsule-code u-mono">
                          {booking.workOrderCode ?? 'WO'} / {booking.taskCode}
                        </span>
                        <span className="capsule-title">{booking.taskTitle}</span>
                        <span className="capsule-time u-mono">
                          {timeLabel(booking.startAt)}–{timeLabel(booking.endAt)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {data && (view === 'month' || view === 'custom') ? (
        <div className="month-grid">
          {days.map((day) => {
            const items = byDay.get(dayKey(day)) ?? [];
            return (
              <div className="month-cell" key={dayKey(day)}>
                <span className="month-day u-mono">{day.getDate()}</span>
                {items.slice(0, 2).map((booking) => (
                  <span
                    className="month-capsule"
                    key={`${booking.scheduleId}-${booking.taskCode}-${booking.startAt}`}
                    title={`${booking.workOrderCode ?? 'WO'} / ${booking.taskCode} · ${booking.taskTitle} · ${timeLabel(booking.startAt)}–${timeLabel(booking.endAt)}`}
                  >
                    {booking.workOrderCode ?? 'WO'} / {booking.taskCode}
                  </span>
                ))}
                {items.length > 2 ? (
                  <span className="month-capsule">+{items.length - 2}</span>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {data && view === 'day' ? (
        <div className="day-agenda">
          {hours.map((hour) => {
            const items = bookings.filter((booking) => {
              const start = new Date(booking.startAt);
              return dayKey(start) === date && start.getHours() <= hour && start.getHours() + 1 > hour;
            });
            return (
              <div className="day-row" key={hour}>
                <span className="day-hour u-mono">{String(hour).padStart(2, '0')}:00</span>
                <div className="day-slot">
                  {items.length === 0 ? (
                    <span className="calendar-empty">Free</span>
                  ) : (
                    items.map((booking) => (
                      <span className="day-booking" key={`${booking.scheduleId}-${booking.taskCode}-${hour}`}>
                        {booking.workOrderCode ?? 'WO'} / {booking.taskCode} · {booking.taskTitle}
                      </span>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </>
  );
}

function ResourceCalendarModal({ resource, onClose }) {
  if (!resource) {
    return null;
  }
  return (
    <Modal
      open
      title={`${resource.name} schedule`}
      micro={`${resource.code} · approved bookings`}
      onClose={onClose}
      wide
    >
      <ResourceBookings resource={resource} />
    </Modal>
  );
}

function availabilityTag(candidate) {
  if (candidate.available) {
    return { tone: 'approved', label: 'No recorded booking' };
  }
  if (candidate.availabilityReason === 'Booked') {
    return { tone: 'conflict', label: 'Booked' };
  }
  return { tone: 'requested', label: 'Outside hours' };
}

// Default to the next hour inside the Mon-Sat 08:00-18:00 shift, so the page
// does not open on "outside hours" for everyone after the shift ends.
function defaultWindow() {
  const start = new Date();
  const at = (date) => date.getHours() * 60 + date.getMinutes();
  const isWorkingDay = (date) => date.getDay() !== 0;
  if (!isWorkingDay(start) || at(start) < 8 * 60) {
    if (!isWorkingDay(start)) {
      start.setDate(start.getDate() + 1);
    }
    start.setHours(8, 0, 0, 0);
  } else if (at(start) >= 18 * 60) {
    start.setDate(start.getDate() + 1);
    start.setHours(8, 0, 0, 0);
    if (!isWorkingDay(start)) {
      start.setDate(start.getDate() + 1);
      start.setHours(8, 0, 0, 0);
    }
  }
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  if (at(end) > 18 * 60) {
    end.setHours(18, 0, 0, 0);
  }
  return { start, end };
}

function ResourceDetailView({ resource, candidate, canWrite, onAssign, onBack, windowStart, windowEnd }) {
  const isTechnician = resource.type === 'technician';
  const availability = candidate
    ? availabilityTag(candidate)
    : { tone: 'draft', label: 'Not checked in this window' };
  return (
    <>
      <button type="button" className="back-link" onClick={onBack}>
        ← All resources
      </button>
      <PageHeader
        breadcrumb={`Management / Resources / ${resource.code}`}
        title={resource.name}
        context={
          isTechnician
            ? `Technician · ${(resource.qualifications ?? []).join(', ') || 'No qualifications recorded'}`
            : `Maintenance bay · ${resource.location ?? 'No location recorded'}`
        }
        actions={
          canWrite && isTechnician ? (
            <button type="button" className="btn btn-primary" onClick={onAssign}>
              Assign to task
            </button>
          ) : null
        }
      />

      <Card>
        <SectionHeader title="Resource overview" hint="Recorded identity and availability context" />
        <dl className="detail-list">
          <div>
            <dt>Code</dt>
            <dd className="u-mono">{resource.code}</dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd>{isTechnician ? 'Technician' : 'Maintenance bay'}</dd>
          </div>
          <div>
            <dt>{isTechnician ? 'Qualifications' : 'Location'}</dt>
            <dd>
              {isTechnician
                ? (resource.qualifications ?? []).join(', ') || '—'
                : resource.location ?? '—'}
            </dd>
          </div>
          <div>
            <dt>Availability</dt>
            <dd>
              <StatusTag tone={availability.tone}>{availability.label}</StatusTag>
            </dd>
          </div>
          <div>
            <dt>Selected window</dt>
            <dd className="u-mono">
              {new Date(windowStart).toLocaleString('en-GB')} →{' '}
              {new Date(windowEnd).toLocaleString('en-GB')}
            </dd>
          </div>
        </dl>
      </Card>

      <Card>
        <SectionHeader
          title="Availability calendar"
          hint="Approved bookings with work-order and task context"
        />
        <ResourceBookings resource={resource} />
      </Card>
    </>
  );
}

export default function ResourcesPage() {
  const role = useViewerRole();
  const canWrite = canManageRecords(role);
  const navigate = useNavigate();
  const { resourceId } = useParams();
  const [tab, setTab] = useState('Technicians');
  const [query, setQuery] = useState('');
  const [qualification, setQualification] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState('');
  const [windowStart, setWindowStart] = useState(() => localInput(defaultWindow().start));
  const [windowEnd, setWindowEnd] = useState(() => localInput(defaultWindow().end));
  const [creating, setCreating] = useState(false);
  const [preview, setPreview] = useState(null);
  const [calendarResource, setCalendarResource] = useState(null);
  const [editingResource, setEditingResource] = useState(null);
  const [resourceEdit, setResourceEdit] = useState({
    name: '',
    qualifications: '',
    location: '',
  });
  const [resourceSaving, setResourceSaving] = useState(false);
  const [previewTaskId, setPreviewTaskId] = useState('');
  const [previewCategoryId, setPreviewCategoryId] = useState('');
  const [previewSaving, setPreviewSaving] = useState(false);
  const [previewError, setPreviewError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState(null);

  const windowReady =
    Boolean(windowStart && windowEnd) &&
    !Number.isNaN(new Date(windowStart).getTime()) &&
    !Number.isNaN(new Date(windowEnd).getTime());
  const windowOrdered =
    windowReady && new Date(windowEnd).getTime() > new Date(windowStart).getTime();
  const reference = useResource(
    () => Promise.all([api.reference.qualifications(), api.reference.activityCategories()]),
    [],
  );
  const tasks = useResource(() => api.tasks.list({ status: 'pending' }), []);
  // While the window is half-edited (end before start) keep the last result
  // instead of erroring, so the table does not vanish on every keystroke.
  const lastCandidates = useRef([]);
  const availability = useResource(
    () => {
      if (!windowReady) {
        return Promise.resolve([]);
      }
      if (!windowOrdered) {
        return Promise.resolve(lastCandidates.current);
      }
      return api.resources
        .availability({
          startAt: new Date(windowStart).toISOString(),
          endAt: new Date(windowEnd).toISOString(),
          qualification: qualification || undefined,
        })
        .then((rows) => {
          lastCandidates.current = rows;
          return rows;
        });
    },
    [windowStart, windowEnd, qualification],
  );

  const resourceDetail = useResource(
    () => (resourceId ? api.resources.detail(resourceId) : Promise.resolve(null)),
    [resourceId],
  );

  const qualifications = reference.data?.[0] ?? [];
  const candidates = availability.data ?? [];
  const pendingTasks = tasks.data ?? [];
  const activityCategories = reference.data?.[1] ?? [];
  const needle = query.trim().toLowerCase();

  const filtered = useMemo(
    () =>
      candidates
        .filter((resource) =>
          [resource.name, resource.code, ...(resource.qualifications ?? [])]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(needle),
        )
        .filter(
          (resource) =>
            !availabilityFilter ||
            (availabilityFilter === 'available'
              ? resource.available
              : !resource.available),
        )
        .sort(
          (left, right) =>
            Number(right.available) - Number(left.available) ||
            String(left.name).localeCompare(String(right.name)),
        ),
    [candidates, needle, availabilityFilter],
  );

  const technicians = filtered.filter((resource) => resource.type === 'technician');
  const bays = filtered.filter((resource) => resource.type === 'bay');

  const selectedCandidate = resourceId
    ? candidates.find((resource) => String(resource.id) === String(resourceId))
    : null;
  const selectedResource = selectedCandidate ?? resourceDetail.data ?? null;

  const openPreview = (candidate) => {
    setPreview(candidate);
    setPreviewTaskId('');
    setPreviewCategoryId('');
    setPreviewError(null);
  };

  const previewCategories = activityCategories.filter(
    (category) =>
      !category.qualification ||
      (preview?.qualifications ?? []).includes(category.qualification),
  );
  const singleSlotTasks = pendingTasks.filter(
    (task) =>
      (task.qualificationRequirements ?? []).reduce(
        (sum, item) => sum + item.count,
        0,
      ) <= 1,
  );

  const saveManualProposal = async (event) => {
    event.preventDefault();
    setPreviewSaving(true);
    setPreviewError(null);
    try {
      await api.schedules.manualPropose({
        taskId: previewTaskId,
        technicianId: preview.id,
        activityCategoryId: previewCategoryId,
        startAt: new Date(windowStart).toISOString(),
        endAt: new Date(windowEnd).toISOString(),
      });
      setNotice(`Proposal saved for ${preview.name}. Review it in Scheduling.`);
      setPreview(null);
    } catch (failure) {
      setPreviewError(failure.message);
    } finally {
      setPreviewSaving(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const payload = { type: form.type, code: form.code, name: form.name };
      if (form.type === 'technician') {
        payload.qualifications = form.qualifications
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean);
      }
      await api.resources.create(payload);
      setCreating(false);
      setForm(EMPTY_FORM);
      await Promise.all([availability.reload(), reference.reload()]);
    } catch (failure) {
      setFormError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  const saveResourceEdit = async (event) => {
    event.preventDefault();
    setResourceSaving(true);
    try {
      await api.resources.update(editingResource.id, {
        name: resourceEdit.name,
        ...(editingResource.type === 'technician'
          ? {
              qualifications: resourceEdit.qualifications
                .split(',')
                .map((value) => value.trim())
                .filter(Boolean),
            }
          : { location: resourceEdit.location }),
      });
      setEditingResource(null);
      await Promise.all([availability.reload(), reference.reload()]);
    } finally {
      setResourceSaving(false);
    }
  };

  return (
    <div className="page">
      {resourceId ? (
        selectedResource ? (
          <ResourceDetailView
            resource={selectedResource}
            candidate={selectedCandidate}
            canWrite={canWrite}
            windowStart={windowStart}
            windowEnd={windowEnd}
            onBack={() => navigate('/resources')}
            onAssign={() => openPreview(selectedResource)}
          />
        ) : resourceDetail.status === 'error' ? (
          <Alert tone="conflict" title="Could not load the resource">
            {resourceDetail.error?.message}
          </Alert>
        ) : (
          <BlockSkeleton lines={5} />
        )
      ) : (
        <>
      <PageHeader
        breadcrumb="Management / Resources"
        title="Resources"
        context="Technicians, qualifications, working hours and maintenance bays"
        actions={
          canWrite ? (
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              Add resource
            </button>
          ) : null
        }
      />

      <div className="resource-filters">
        <input
          className="field search"
          placeholder="Search by name, code or qualification"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          className="field"
          aria-label="Qualification filter"
          value={qualification}
          onChange={(event) => setQualification(event.target.value)}
        >
          <option value="">All qualifications</option>
          {qualifications.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        <select
          className="field"
          aria-label="Availability filter"
          value={availabilityFilter}
          onChange={(event) => setAvailabilityFilter(event.target.value)}
        >
          <option value="">All statuses</option>
          <option value="available">Available only</option>
          <option value="unavailable">Unavailable</option>
        </select>
        <label className="filter-field">
          <span className="u-micro">Window start</span>
          <input
            className="field"
            type="datetime-local"
            value={windowStart}
            onChange={(event) => setWindowStart(event.target.value)}
          />
        </label>
        <label className="filter-field">
          <span className="u-micro">Window end</span>
          <input
            className="field"
            type="datetime-local"
            value={windowEnd}
            onChange={(event) => setWindowEnd(event.target.value)}
          />
        </label>
      </div>

      <p className="card-footnote">
        {windowOrdered
          ? `${filtered.length} matching resource${filtered.length === 1 ? '' : 's'} for the selected window. Free means no recorded booking, not an unconditional guarantee.`
          : windowReady
            ? 'End must be after start to check availability. Showing the last checked window.'
            : 'Enter a window start and end to check availability.'}
      </p>

      <Tabs items={['Technicians', 'Bays']} active={tab} onChange={setTab} />

      <Card>
        {availability.status === 'loading' && !availability.data ? <TableSkeleton /> : null}
        {availability.status === 'loading' && availability.data ? (
          <div className="skeleton skeleton-bar" aria-hidden="true" />
        ) : null}

        {availability.status === 'error' ? (
          <Alert
            tone="conflict"
            title="Could not load resources"
            action={
              <button type="button" className="link-button" onClick={availability.reload}>
                Retry
              </button>
            }
          >
            {availability.error?.message}
          </Alert>
        ) : null}

        {availability.data && tab === 'Technicians' ? (
          technicians.length === 0 ? (
            <EmptyState title="No technicians match">
              Adjust the window, qualification or search.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'name',
                  label: 'Technician',
                  render: (row) => (
                    <Link className="link-button" to={`/resources/${row.id}`}>
                      {row.name}
                    </Link>
                  ),
                },
                {
                  key: 'code',
                  label: 'Code',
                  render: (row) => <span className="u-mono">{row.code}</span>,
                },
                {
                  key: 'qualifications',
                  label: 'Qualifications',
                  render: (row) =>
                    row.qualifications?.length ? row.qualifications.join(', ') : '—',
                },
                {
                  key: 'availability',
                  label: 'Availability',
                  render: (row) => {
                    const tag = availabilityTag(row);
                    return <StatusTag tone={tag.tone}>{tag.label}</StatusTag>;
                  },
                },
                {
                  key: 'competing',
                  label: 'Competing work',
                  render: (row) =>
                    row.bookedBy?.length
                      ? `${row.bookedBy[0].workOrderCode ?? '—'} / ${row.bookedBy[0].taskCode}`
                      : '—',
                },
                {
                  key: 'actions',
                  label: '',
                  align: 'right',
                  render: (row) => (
                    <span className="row-actions">
                      {canWrite ? (
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => {
                            setEditingResource(row);
                            setResourceEdit({
                              name: row.name,
                              qualifications: (row.qualifications ?? []).join(', '),
                              location: row.location ?? '',
                            });
                          }}
                        >
                          Edit
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => setCalendarResource(row)}
                      >
                        Calendar
                      </button>
                      {canWrite ? (
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => openPreview(row)}
                        >
                          Preview
                        </button>
                      ) : null}
                    </span>
                  ),
                },
              ]}
              rows={technicians}
            />
          )
        ) : null}

        {availability.data && tab === 'Bays' ? (
          bays.length === 0 ? (
            <EmptyState title="No maintenance bays match">
              Bays are resources in the same directory, distinguished by type.
            </EmptyState>
          ) : (
            <DataTable
              columns={[
                {
                  key: 'name',
                  label: 'Bay',
                  render: (row) => (
                    <Link className="link-button" to={`/resources/${row.id}`}>
                      {row.name}
                    </Link>
                  ),
                },
                {
                  key: 'code',
                  label: 'Code',
                  render: (row) => <span className="u-mono">{row.code}</span>,
                },
                { key: 'location', label: 'Location', render: (row) => row.location ?? '—' },
                {
                  key: 'availability',
                  label: 'Availability',
                  render: (row) => {
                    const tag = availabilityTag(row);
                    return <StatusTag tone={tag.tone}>{tag.label}</StatusTag>;
                  },
                },
                {
                  key: 'competing',
                  label: 'Competing work',
                  render: (row) =>
                    row.bookedBy?.length
                      ? `${row.bookedBy[0].workOrderCode ?? '—'} / ${row.bookedBy[0].taskCode}`
                      : '—',
                },
                {
                  key: 'actions',
                  label: '',
                  align: 'right',
                  render: (row) => (
                    <span className="row-actions">
                      {canWrite ? (
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => {
                            setEditingResource(row);
                            setResourceEdit({
                              name: row.name,
                              qualifications: (row.qualifications ?? []).join(', '),
                              location: row.location ?? '',
                            });
                          }}
                        >
                          Edit
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => setCalendarResource(row)}
                      >
                        Calendar
                      </button>
                    </span>
                  ),
                },
              ]}
              rows={bays}
            />
          )
        ) : null}
      </Card>
        </>
      )}

      {notice ? (
        <Alert tone="info" title="Manual assignment proposed">
          {notice}
        </Alert>
      ) : null}

      <Modal
        open={creating}
        title="Add resource"
        micro="Master records"
        onClose={() => setCreating(false)}
      >
        <form className="form-grid" onSubmit={submit}>
          <label className="field-label" htmlFor="resource-type">
            Type
          </label>
          <select
            id="resource-type"
            className="field"
            value={form.type}
            onChange={(event) => setForm({ ...form, type: event.target.value })}
          >
            <option value="technician">Technician</option>
            <option value="bay">Maintenance bay</option>
          </select>

          <label className="field-label" htmlFor="resource-code">
            Code
          </label>
          <input
            id="resource-code"
            className="field u-mono"
            placeholder={form.type === 'technician' ? 'TEC-05' : 'BAY-04'}
            value={form.code}
            onChange={(event) => setForm({ ...form, code: event.target.value })}
            required
          />

          <label className="field-label" htmlFor="resource-name">
            Name
          </label>
          <input
            id="resource-name"
            className="field"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            required
          />

          {form.type === 'technician' ? (
            <>
              <label className="field-label" htmlFor="resource-qualifications">
                Qualifications (comma separated)
              </label>
              <input
                id="resource-qualifications"
                className="field"
                placeholder="Electrical, General"
                value={form.qualifications}
                onChange={(event) => setForm({ ...form, qualifications: event.target.value })}
              />
            </>
          ) : null}

          {formError ? <p className="form-error">{formError}</p> : null}

          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={() => setCreating(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Add resource'}
            </button>
          </div>
        </form>
      </Modal>

      <ResourceCalendarModal
        key={calendarResource?.id ?? 'calendar-none'}
        resource={calendarResource}
        onClose={() => setCalendarResource(null)}
      />

      <Modal
        open={Boolean(editingResource)}
        title="Edit resource"
        micro={editingResource?.code ?? ''}
        onClose={() => setEditingResource(null)}
      >
        {editingResource ? (
          <form className="form-grid" onSubmit={saveResourceEdit}>
            <label className="field-label" htmlFor="edit-resource-name">
              Name
            </label>
            <input
              id="edit-resource-name"
              className="field"
              value={resourceEdit.name}
              onChange={(event) =>
                setResourceEdit((current) => ({ ...current, name: event.target.value }))
              }
              required
            />
            {editingResource.type === 'technician' ? (
              <>
                <label className="field-label" htmlFor="edit-resource-qualifications">
                  Qualifications (comma separated)
                </label>
                <input
                  id="edit-resource-qualifications"
                  className="field"
                  value={resourceEdit.qualifications}
                  onChange={(event) =>
                    setResourceEdit((current) => ({
                      ...current,
                      qualifications: event.target.value,
                    }))
                  }
                />
              </>
            ) : (
              <>
                <label className="field-label" htmlFor="edit-resource-location">
                  Location
                </label>
                <input
                  id="edit-resource-location"
                  className="field"
                  value={resourceEdit.location}
                  onChange={(event) =>
                    setResourceEdit((current) => ({ ...current, location: event.target.value }))
                  }
                />
              </>
            )}
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditingResource(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={resourceSaving}>
                {resourceSaving ? 'Saving…' : 'Save resource'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(preview)}
        title="Candidate preview"
        micro={preview?.name ?? ''}
        onClose={() => setPreview(null)}
      >
        {preview ? (
          <form className="form-grid" onSubmit={saveManualProposal}>
            <dl className="detail-list">
              <div>
                <dt>Code</dt>
                <dd className="u-mono">{preview.code}</dd>
              </div>
              <div>
                <dt>Availability</dt>
                <dd>{preview.availabilityReason}</dd>
              </div>
              <div>
                <dt>Window</dt>
                <dd className="u-mono">
                  {new Date(windowStart).toLocaleString('en-GB')} →{' '}
                  {new Date(windowEnd).toLocaleString('en-GB')}
                </dd>
              </div>
              <div>
                <dt>Qualifications</dt>
                <dd>{preview.qualifications?.join(', ') || '—'}</dd>
              </div>
            </dl>

            <label className="field-label" htmlFor="manual-task">
              Pending task
            </label>
            <select
              id="manual-task"
              className="field"
              value={previewTaskId}
              onChange={(event) => setPreviewTaskId(event.target.value)}
              required
            >
              <option value="">Select a task</option>
              {singleSlotTasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.workOrderId?.code ?? 'WO'} / {task.code} · {task.title}
                </option>
              ))}
            </select>
            {singleSlotTasks.length < pendingTasks.length ? (
              <p className="card-footnote">
                Tasks needing more than one technician are scheduled from Scheduling →
                Assign staff.
              </p>
            ) : null}

            <label className="field-label" htmlFor="manual-activity">
              Activity category
            </label>
            <select
              id="manual-activity"
              className="field"
              value={previewCategoryId}
              onChange={(event) => setPreviewCategoryId(event.target.value)}
              required
            >
              <option value="">Select an activity</option>
              {previewCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                  {category.qualification ? ` · ${category.qualification}` : ''}
                </option>
              ))}
            </select>

            <p className="card-footnote">
              This creates a proposed assignment. Scheduling revalidates it and the manager
              approves it before it becomes a booking.
            </p>

            {previewError ? <p className="form-error">{previewError}</p> : null}

            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setPreview(null)}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={previewSaving || !previewTaskId || !previewCategoryId}
              >
                {previewSaving ? 'Saving…' : 'Save proposal'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
