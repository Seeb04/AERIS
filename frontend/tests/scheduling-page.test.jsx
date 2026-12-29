import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const roleState = vi.hoisted(() => ({ role: 'manager' }));

vi.mock('../src/shared/auth.jsx', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useViewerRole: () => roleState.role };
});

import SchedulingPage from '../src/features/scheduling/SchedulingPage.jsx';
import {
  addDaysToDayKey,
  dayKeyToPktDate,
  facilityDayKey,
  facilityToday,
  formatDayKey,
  formatTime,
  formatDateTime,
  fromFacilityInput,
  nowRoundedUp30,
  toFacilityInput,
} from '../src/shared/time.js';

function iso(dayOffset, hour, minute = 0) {
  const dayKey = addDaysToDayKey(facilityToday().dayKey, dayOffset);
  return dayKeyToPktDate(dayKey, hour, minute).toISOString();
}

function pop(taskId, code, title, status, extra = {}) {
  return {
    id: taskId,
    code,
    title,
    status,
    progressPercent: 0,
    workOrderId: { id: 'wo1', code: 'WO-0001' },
    windowStart: null,
    windowEnd: null,
    ...extra,
  };
}

function buildSchedules() {
  const approved = {
    id: 'live-sched-000001',
    kind: 'initial',
    status: 'approved',
    version: 1,
    approvedAt: iso(-1, 12),
    createdAt: iso(-1, 11),
    metrics: { runtimeMs: 99 },
    assignments: [
      {
        taskId: pop('t1', 'T-01', 'Initial assessment', 'scheduled'),
        status: 'approved',
        startAt: iso(1, 9),
        endAt: iso(1, 10),
        technicianIds: [{ id: 'r1', name: 'Ayesha Khan', code: 'TEC-01' }],
        bayId: { id: 'b1', name: 'Bay 1', code: 'BAY-01' },
      },
      {
        taskId: pop('t2', 'T-02', 'Superseded job', 'scheduled'),
        status: 'superseded',
        startAt: iso(1, 10),
        endAt: iso(1, 11),
        technicianIds: [{ id: 'r1', name: 'Ayesha Khan', code: 'TEC-01' }],
        bayId: null,
      },
      {
        taskId: pop('tc', 'T-99', 'Cancelled job', 'cancelled'),
        status: 'approved',
        startAt: iso(1, 11),
        endAt: iso(1, 12),
        technicianIds: [{ id: 'r1', name: 'Ayesha Khan' }],
        bayId: null,
      },
      {
        taskId: pop('tp', 'T-05', 'Running job', 'in_progress', { progressPercent: 40 }),
        status: 'approved',
        startAt: iso(1, 12),
        endAt: iso(1, 13),
        technicianIds: [{ id: 'r1', name: 'Ayesha Khan' }],
        bayId: null,
      },
      {
        taskId: pop('tdone', 'T-10', 'Finished job', 'completed'),
        status: 'approved',
        startAt: iso(1, 13),
        endAt: iso(1, 14),
        technicianIds: [{ id: 'r1', name: 'Ayesha Khan' }],
        bayId: null,
      },
    ],
    unscheduled: [],
  };
  const proposed = {
    id: 'prop-sched-000002',
    kind: 'initial',
    status: 'proposed',
    version: 3,
    createdAt: iso(0, 10),
    metrics: { runtimeMs: 12 },
    assignments: [
      {
        taskId: pop('t4', 'T-04', 'Proposed task', 'pending'),
        status: 'proposed',
        startAt: iso(1, 15),
        endAt: iso(1, 16),
        technicianIds: [{ id: 'r2', name: 'Bilal Ahmed', code: 'TEC-02' }],
        bayId: { id: 'b1', name: 'Bay 1', code: 'BAY-01' },
      },
    ],
    unscheduled: [
      {
        taskId: {
          id: 't7',
          code: 'T-07',
          title: 'Electrical inspection',
          workOrderId: { id: 'wo1', code: 'WO-0001' },
          windowStart: iso(1, 9),
          windowEnd: iso(1, 11),
        },
        reason: 'No feasible slot',
        conflicts: ['Electrical: 0 of 1 available'],
      },
    ],
  };
  const olderProposed = {
    id: 'old-propose-000003',
    kind: 'initial',
    status: 'proposed',
    version: 1,
    createdAt: iso(-1, 10),
    metrics: { runtimeMs: 50 },
    assignments: [],
    unscheduled: [
      {
        taskId: {
          id: 't7',
          code: 'T-07',
          title: 'Electrical inspection',
          workOrderId: { id: 'wo1', code: 'WO-0001' },
          windowStart: iso(1, 9),
          windowEnd: iso(1, 11),
        },
        reason: 'Old reason',
        conflicts: [],
      },
    ],
  };
  return [structuredClone(approved), structuredClone(proposed), structuredClone(olderProposed)];
}

function buildOpenTasks() {
  return [
    {
      id: 't3',
      code: 'T-03',
      title: 'Manual task',
      status: 'pending',
      durationMinutes: 60,
      windowStart: null,
      windowEnd: null,
      bayRequired: false,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      workOrderId: { id: 'wo1', code: 'WO-0001', title: 'Routine inspection package' },
    },
    {
      id: 't4',
      code: 'T-04',
      title: 'Proposed task',
      status: 'pending',
      durationMinutes: 60,
      windowStart: null,
      windowEnd: null,
      bayRequired: false,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      workOrderId: { id: 'wo1', code: 'WO-0001', title: 'Routine inspection package' },
    },
    {
      id: 't5',
      code: 'T-05',
      title: 'Orphan scheduled task',
      status: 'scheduled',
      durationMinutes: 30,
      windowStart: null,
      windowEnd: null,
      bayRequired: false,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      workOrderId: { id: 'wo1', code: 'WO-0001', title: 'Routine inspection package' },
    },
    {
      id: 't6',
      code: 'T-06',
      title: 'Future window task',
      status: 'pending',
      durationMinutes: 15,
      windowStart: iso(1, 10),
      windowEnd: iso(1, 12),
      bayRequired: false,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      workOrderId: { id: 'wo1', code: 'WO-0001', title: 'Routine inspection package' },
    },
    {
      id: 't7',
      code: 'T-07',
      title: 'Electrical inspection',
      status: 'pending',
      durationMinutes: 60,
      windowStart: iso(1, 9),
      windowEnd: iso(1, 11),
      bayRequired: false,
      qualificationRequirements: [{ qualification: 'Electrical', count: 1 }],
      workOrderId: { id: 'wo1', code: 'WO-0001', title: 'Routine inspection package' },
    },
    {
      id: 't8',
      code: 'T-08',
      title: 'Draft order task',
      status: 'pending',
      durationMinutes: 60,
      windowStart: null,
      windowEnd: null,
      bayRequired: false,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      workOrderId: { id: 'wo8', code: 'WO-0008', title: 'Draft job' },
    },
    {
      id: 't9',
      code: 'T-09',
      title: 'Late window task',
      status: 'pending',
      durationMinutes: 60,
      windowStart: iso(30, 9),
      windowEnd: iso(30, 11),
      bayRequired: false,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      workOrderId: { id: 'wo1', code: 'WO-0001', title: 'Routine inspection package' },
    },
    {
      id: 't10',
      code: 'T-10',
      title: 'Requested window task',
      status: 'pending',
      durationMinutes: 60,
      windowStart: null,
      windowEnd: null,
      bayRequired: false,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      workOrderId: { id: 'wo10', code: 'WO-0010', title: 'Requested window job' },
    },
  ];
}

function buildWorkOrders() {
  return [
    {
      id: 'wo1',
      code: 'WO-0001',
      title: 'Routine inspection package',
      status: 'open',
      taskCount: 4,
      pendingTaskCount: 4,
      aircraftId: { id: 'a1', registration: 'PK-ABC', model: 'ATR 72-600' },
    },
    {
      id: 'wo2',
      code: 'WO-0002',
      title: 'No pending job',
      status: 'open',
      taskCount: 1,
      pendingTaskCount: 0,
      aircraftId: { id: 'a1', registration: 'PK-ABC', model: 'ATR 72-600' },
    },
    {
      id: 'wo8',
      code: 'WO-0008',
      title: 'Draft job',
      status: 'draft',
      taskCount: 1,
      pendingTaskCount: 1,
      aircraftId: { id: 'a1', registration: 'PK-ABC', model: 'ATR 72-600' },
    },
    {
      id: 'wo9',
      code: 'WO-0009',
      title: 'Closed job',
      status: 'completed',
      taskCount: 2,
      pendingTaskCount: 0,
      aircraftId: { id: 'a1', registration: 'PK-ABC', model: 'ATR 72-600' },
    },
    {
      id: 'wo10',
      code: 'WO-0010',
      title: 'Requested window job',
      status: 'draft',
      taskCount: 1,
      pendingTaskCount: 1,
      requestedStart: iso(2, 9),
      requestedEnd: iso(2, 11),
      aircraftId: { id: 'a1', registration: 'PK-ABC', model: 'ATR 72-600' },
    },
  ];
}

let calls;
let mock;

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

beforeEach(() => {
  calls = [];
  roleState.role = 'manager';
  mock = {
    schedules: buildSchedules(),
    tasks: buildOpenTasks(),
    workOrders: buildWorkOrders(),
    feasibility: {
      status: 'available',
      reasons: [],
      suggestedStartAt: iso(1, 10),
      window: { startAt: iso(1, 10), endAt: iso(1, 12) },
      eligibleTechnicians: [],
      eligibleBays: [],
      parts: [],
    },
  };

  vi.stubGlobal(
    'fetch',
    vi.fn((url, options = {}) => {
      const target = String(url);
      const method = (options.method ?? 'GET').toUpperCase();
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url: target, method, body });
      const path = new URL(target, 'http://localhost').pathname;

      if (path === '/api/v1/auth/csrf') {
        return reply({ token: 'test-token' });
      }
      if (path === '/api/v1/schedules/proposals' && method === 'POST') {
        return reply({
          id: 'new-prop-000010',
          kind: 'initial',
          status: 'proposed',
          version: 1,
          assignments: [],
          unscheduled: [],
          metrics: { runtimeMs: 5 },
        });
      }
      if (path === '/api/v1/availability/feasibility' && method === 'POST') {
        return reply(mock.feasibility);
      }
      if (/^\/api\/v1\/work-orders\/[^/]+\/status$/.test(path) && method === 'POST') {
        const id = path.split('/')[4];
        const order = mock.workOrders.find((item) => item.id === id);
        if (order) {
          order.status = body.status;
        }
        return reply(order ?? { id, status: body.status });
      }
      if (path === '/api/v1/schedules/manual-assignments' && method === 'POST') {
        return reply({
          id: 'manual-sched-000011',
          kind: 'manual',
          status: 'approved',
          version: 1,
          assignments: [
            {
              taskId: pop(body.taskId, 'T-03', 'Manual task', 'scheduled'),
              status: 'approved',
              startAt: body.startAt,
              endAt: body.endAt,
              technicianIds: [{ id: 'r1', name: 'Ayesha Khan' }],
              bayId: null,
            },
          ],
          unscheduled: [],
        });
      }
      if (/^\/api\/v1\/schedules\/[^/]+\/repair-proposals$/.test(path) && method === 'POST') {
        return reply({
          id: 'repair-sched-000005',
          kind: 'repair',
          status: 'proposed',
          version: 1,
          assignments: [],
          unscheduled: [],
          changes: [],
          metrics: { runtimeMs: 8, changedTaskCount: 1 },
          createdAt: new Date().toISOString(),
        });
      }
      if (/^\/api\/v1\/schedules\/[^/]+\/assignments\/[^/]+$/.test(path) && method === 'PATCH') {
        return reply({ id: 'live-sched-000001', status: 'approved', version: 2, assignments: [] });
      }
      if (/^\/api\/v1\/schedules\/[^/]+\/approve$/.test(path) && method === 'POST') {
        const id = path.split('/')[4];
        const schedule = mock.schedules.find((item) => item.id === id);
        if (schedule) {
          schedule.status = 'approved';
          schedule.assignments = schedule.assignments.map((assignment) => ({
            ...assignment,
            status: 'approved',
          }));
          return reply(structuredClone(schedule));
        }
        return reply({ id, status: 'approved', assignments: [] });
      }
      if (/^\/api\/v1\/schedules\/[^/]+\/reject$/.test(path) && method === 'POST') {
        const id = path.split('/')[4];
        const schedule = mock.schedules.find((item) => item.id === id);
        if (schedule) {
          schedule.status = 'rejected';
          return reply(structuredClone(schedule));
        }
        return reply({ id, status: 'rejected', assignments: [] });
      }
      if (path === '/api/v1/schedules' && method === 'GET') {
        return reply(mock.schedules);
      }
      if (path === '/api/v1/tasks' && method === 'GET') {
        return reply(mock.tasks);
      }
      if (path === '/api/v1/work-orders' && method === 'GET') {
        return reply(mock.workOrders);
      }
      if (path === '/api/v1/resources/availability') {
        if (target.includes('type=technician')) {
          return reply([
            {
              id: 'r1',
              code: 'TEC-01',
              name: 'Ayesha Khan',
              qualifications: ['General', 'Electrical'],
              available: true,
              availabilityReason: 'Available',
            },
          ]);
        }
        return reply([
          {
            id: 'b1',
            code: 'BAY-01',
            name: 'Bay 1',
            available: true,
            availabilityReason: 'Available',
          },
        ]);
      }
      return reply([]);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function renderPage(entry = '/scheduling') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <SchedulingPage />
    </MemoryRouter>,
  );
}

function tileValue(container, label) {
  const tile = [...container.querySelectorAll('.ops-tile')].find(
    (element) => element.querySelector('.ops-tile-label')?.textContent === label,
  );
  return tile?.querySelector('.ops-tile-value')?.textContent;
}

function capsuleTexts(container) {
  return [...container.querySelectorAll('.capsule')].map((element) => element.textContent);
}

describe('scheduling page', () => {
  it('renders the 3/7/30-day calendar from live approved assignments', async () => {
    const { container } = renderPage();

    await screen.findByText('Manual task');
    expect(screen.getByRole('tab', { name: 'Assign staff' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('Schedule calendar')).toBeInTheDocument();
    expect(container.querySelector('.manual-palette')).not.toBeNull();
    expect(container.querySelectorAll('.scheduling-assign-layout > *')).toHaveLength(2);
    expect(container.querySelectorAll('.calendar-day')).toHaveLength(7);
    expect(capsuleTexts(container).some((text) => text.includes('T-01'))).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '3 days' }));
    expect(container.querySelectorAll('.calendar-day')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: '30 days' }));
    expect(container.querySelectorAll('.month-cell')).toHaveLength(30);
  });

  it('starts the calendar on the current date and can move between ranges', async () => {
    const { container } = renderPage();
    await screen.findByText('Manual task');

    const todayKey = facilityToday().dayKey;
    const header = () => container.querySelector('.calendar-day .calendar-head').textContent;
    expect(header()).toBe(formatDayKey(todayKey, { weekday: true, year: false }));

    fireEvent.click(screen.getByRole('button', { name: 'Previous 7 days' }));
    expect(header()).toBe(
      formatDayKey(addDaysToDayKey(todayKey, -7), { weekday: true, year: false }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(header()).toBe(formatDayKey(todayKey, { weekday: true, year: false }));
  });

  it('opens on a single day on phone-width viewports and steps one day at a time', async () => {
    vi.stubGlobal('matchMedia', (query) => ({
      matches: query === '(max-width: 640px)',
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }));
    const { container } = renderPage();
    await screen.findByText('Manual task');

    expect(screen.getByRole('button', { name: '1 day' })).toHaveClass('is-active');
    expect(container.querySelectorAll('.calendar-day')).toHaveLength(1);
    const todayKey = facilityToday().dayKey;
    const header = () => container.querySelector('.calendar-day .calendar-head').textContent;
    expect(header()).toBe(formatDayKey(todayKey, { weekday: true, year: false }));

    fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
    expect(header()).toBe(
      formatDayKey(addDaysToDayKey(todayKey, 1), { weekday: true, year: false }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(header()).toBe(formatDayKey(todayKey, { weekday: true, year: false }));
  });

  it('hides superseded assignments and cancelled-task bookings from the calendar while keeping live ones', async () => {
    const { container } = renderPage();
    await screen.findByText('Manual task');

    const texts = capsuleTexts(container);
    expect(texts.some((text) => text.includes('T-01'))).toBe(true);
    expect(texts.some((text) => text.includes('T-04'))).toBe(true);
    expect(texts.some((text) => text.includes('T-05'))).toBe(true);
    expect(texts.some((text) => text.includes('T-10'))).toBe(true);
    expect(texts.some((text) => text.includes('T-02'))).toBe(false);
    expect(texts.some((text) => text.includes('T-99'))).toBe(false);
  });

  it('styles in-progress and completed capsules distinctly and keeps them non-draggable', async () => {
    const { container } = renderPage();
    await screen.findByText('Manual task');

    const running = container.querySelector('.capsule-in-progress');
    expect(running).not.toBeNull();
    expect(running.textContent).toContain('T-05');
    expect(running.textContent).toContain('40%');
    expect(running.getAttribute('draggable')).toBe('false');
    expect(running.classList.contains('is-draggable')).toBe(false);

    const finished = container.querySelector('.capsule-completed');
    expect(finished).not.toBeNull();
    expect(finished.textContent).toContain('T-10');
    expect(finished.getAttribute('draggable')).toBe('false');

    expect(screen.getByText('In progress', { selector: '.legend .tag' })).toBeInTheDocument();
    expect(screen.getByText('Completed', { selector: '.legend .tag' })).toBeInTheDocument();
    expect(screen.getByText('Proposed', { selector: '.legend .tag' })).toBeInTheDocument();
    expect(screen.getByText('Approved', { selector: '.legend .tag' })).toBeInTheDocument();

    fireEvent.click(running.querySelector('button'));
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('In progress')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Reschedule' })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1));

    fireEvent.click(finished.querySelector('button'));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: 'Reschedule' })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1));
  });

  it('offers orphaned scheduled tasks and future-window tasks with the right defaults', async () => {
    const { container } = renderPage();
    await screen.findByText('Manual task');

    const orphan = container.querySelector('.manual-task-item[data-task-id="t5"]');
    expect(orphan).not.toBeNull();
    expect(within(orphan).getByRole('button', { name: 'Schedule…' })).toBeInTheDocument();
    expect(container.querySelector('.manual-task-item[data-task-id="t8"]')).toBeNull();
    expect(
      container.querySelector('.manual-task-item[data-task-id="t4"]').classList.contains(
        'is-locked',
      ),
    ).toBe(true);

    const futureItem = container.querySelector('.manual-task-item[data-task-id="t6"]');
    fireEvent.click(within(futureItem).getByRole('button', { name: 'Schedule…' }));
    let dialog = await screen.findByRole('dialog');
    expect(dialog.querySelector('.time-capsule-requested').textContent).toContain('10:00 AM');
    expect(dialog.querySelector('.time-capsule-requested').textContent).toContain('12:00 PM');
    expect(dialog.querySelector('.time-capsule-proposed').textContent).toContain('10:15 AM');
    expect(within(dialog).getByLabelText('Start')).toHaveValue(toFacilityInput(iso(1, 10)));
    expect(within(dialog).getByLabelText('End')).toHaveValue(
      toFacilityInput(iso(1, 10, 15)),
    );
    await waitFor(() => {
      expect(within(dialog).getByRole('checkbox', { name: /Ayesha Khan/ })).toBeChecked();
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Review proposed schedule' }));
    let review = await screen.findByRole('dialog', { name: 'Proposed schedule' });
    expect(review.querySelectorAll('.time-capsule')).toHaveLength(2);
    expect(review.querySelector('.time-capsule-requested').textContent).toContain('12:00 PM');
    expect(review.querySelector('.time-capsule-proposed').textContent).toContain('10:15 AM');
    expect(screen.queryByText('Matches the requested window.')).not.toBeInTheDocument();
    fireEvent.click(within(review).getByRole('button', { name: 'Deny' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const manualItem = container.querySelector('.manual-task-item[data-task-id="t3"]');
    fireEvent.click(within(manualItem).getByRole('button', { name: 'Schedule…' }));
    dialog = await screen.findByRole('dialog');
    const startIso = fromFacilityInput(within(dialog).getByLabelText('Start').value);
    const endIso = fromFacilityInput(within(dialog).getByLabelText('End').value);
    expect(new Date(endIso).getTime() - new Date(startIso).getTime()).toBe(60 * 60000);
    expect(dialog.querySelector('.time-capsule-neutral').textContent).toContain('Any time');
    expect(dialog.querySelector('.time-capsule-neutral').textContent).toContain('60 min task');
    expect(dialog.querySelector('.time-capsule-proposed').textContent).toContain('60 min');
  });

  it('uses the work order requested window when opening a windowless task for manual scheduling', async () => {
    mock.feasibility = {
      ...mock.feasibility,
      status: 'conflict',
      suggestedStartAt: null,
      reasons: ['No feasible slot'],
    };
    renderPage('/scheduling?task=t10&assign=1');
    const dialog = await screen.findByRole('dialog', { name: 'Schedule task' });
    expect(within(dialog).getByText('WO-0010 · T-10')).toBeInTheDocument();
    expect(dialog.querySelector('.time-capsule-neutral')).toBeNull();
    const requested = dialog.querySelector('.time-capsule-requested');
    expect(requested.textContent).toContain('9:00 AM');
    expect(requested.textContent).toContain('11:00 AM');
    expect(within(dialog).getByLabelText('Start')).toHaveValue(toFacilityInput(iso(2, 9)));
    expect(within(dialog).getByLabelText('End')).toHaveValue(toFacilityInput(iso(2, 10)));
  });

  it('opens the manual dialog from ?task=<id>&assign=1 and the reschedule dialog from ?task=<id>&reschedule=1', async () => {
    const first = renderPage('/scheduling?task=t3&assign=1');
    let dialog = await screen.findByRole('dialog', { name: 'Schedule task' });
    expect(within(dialog).getByText('WO-0001 · T-03')).toBeInTheDocument();
    const startIso = fromFacilityInput(within(dialog).getByLabelText('Start').value);
    const endIso = fromFacilityInput(within(dialog).getByLabelText('End').value);
    expect(new Date(endIso).getTime() - new Date(startIso).getTime()).toBe(60 * 60000);
    first.unmount();

    renderPage('/scheduling?task=t1&reschedule=1');
    dialog = await screen.findByRole('dialog', { name: 'Confirm reschedule' });
    expect(within(dialog).getByLabelText('Start')).toHaveValue(toFacilityInput(iso(1, 9)));
    expect(within(dialog).getByLabelText('End')).toHaveValue(toFacilityInput(iso(1, 10)));
    expect(dialog.querySelector('.time-capsule-requested').textContent).toContain('Current booking');
    expect(dialog.querySelector('.time-capsule-requested').textContent).toContain('9:00 AM');
    expect(dialog.querySelector('.time-capsule-proposed').textContent).toContain('60 min');
  });

  it('auto-opens a draft work order from a task deep link before showing the schedule dialog', async () => {
    renderPage('/scheduling?task=t8&assign=1');
    const dialog = await screen.findByRole('dialog', { name: 'Schedule task' });
    expect(within(dialog).getByText('WO-0008 · T-08')).toBeInTheDocument();
    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.endsWith('/work-orders/wo8/status') && item.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(call.body).toEqual({ status: 'open' });
    });
  });

  it('defaults an expired booking to a future slot when rescheduling', async () => {
    const expired = mock.schedules[0].assignments.find(
      (assignment) => assignment.taskId.id === 't1',
    );
    expired.startAt = iso(-2, 9);
    expired.endAt = iso(-2, 10);

    renderPage('/scheduling?task=t1&reschedule=1');
    const dialog = await screen.findByRole('dialog', { name: 'Confirm reschedule' });
    const startIso = fromFacilityInput(within(dialog).getByLabelText('Start').value);
    const endIso = fromFacilityInput(within(dialog).getByLabelText('End').value);
    expect(new Date(startIso).getTime()).toBeGreaterThan(Date.now());
    expect(new Date(endIso).getTime() - new Date(startIso).getTime()).toBe(60 * 60000);
    expect(within(dialog).queryByText('The slot cannot start in the past.')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Confirm move' })).toBeEnabled();
    expect(dialog.querySelector('.time-capsule-requested').textContent).toContain(
      formatDayKey(facilityDayKey(iso(-2, 9)), { weekday: true }),
    );
  });

  it('opens the reschedule dialog for a task held in a proposed schedule', async () => {
    renderPage('/scheduling?task=t4&assign=1');
    const dialog = await screen.findByRole('dialog', { name: 'Confirm reschedule' });
    expect(within(dialog).getByLabelText('Start')).toHaveValue(toFacilityInput(iso(1, 15)));
    expect(within(dialog).getByLabelText('End')).toHaveValue(toFacilityInput(iso(1, 16)));
    expect(within(dialog).getByRole('button', { name: 'Confirm move' })).toBeEnabled();
  });

  it('prefills the schedule dialog with the earliest feasible slot', async () => {
    mock.feasibility = {
      ...mock.feasibility,
      suggestedStartAt: iso(3, 11),
    };
    renderPage('/scheduling?task=t3&assign=1');
    const dialog = await screen.findByRole('dialog', { name: 'Schedule task' });
    await waitFor(() => {
      expect(within(dialog).getByLabelText('Start')).toHaveValue(toFacilityInput(iso(3, 11)));
      expect(within(dialog).getByLabelText('End')).toHaveValue(toFacilityInput(iso(3, 12)));
    });
    await waitFor(() => {
      expect(within(dialog).getByRole('checkbox', { name: /Ayesha Khan/ })).toBeChecked();
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Review proposed schedule' }));
    const review = await screen.findByRole('dialog', { name: 'Proposed schedule' });
    expect(review.querySelectorAll('.time-capsule')).toHaveLength(1);
    expect(review.querySelector('.time-capsule-requested')).toBeNull();
  });

  it('highlights a task from ?task=<id> when no dialog applies and preselects ?workOrder=<id> in Generate proposal', async () => {
    const first = renderPage('/scheduling?task=t3');
    await waitFor(() => {
      expect(
        document
          .querySelector('.manual-task-item[data-task-id="t3"]')
          .classList.contains('is-targeted'),
      ).toBe(true);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    first.unmount();

    renderPage('/scheduling?workOrder=wo1');
    const dialog = await screen.findByRole('dialog', { name: 'Generate proposal' });
    expect(within(dialog).getByRole('checkbox')).toBeChecked();
  });

  it('shows an info notice for an unknown ?task= and clears the parameter', async () => {
    renderPage('/scheduling?task=missing');
    expect(
      await screen.findByText('That task is not available for manual scheduling.'),
    ).toBeInTheDocument();
  });

  it('lists only open work orders with pending tasks in Generate proposal and shows pending counts', async () => {
    renderPage();
    await screen.findByText('Manual task');
    fireEvent.click(screen.getByRole('button', { name: 'Generate proposal' }));
    const dialog = await screen.findByRole('dialog', { name: 'Generate proposal' });

    expect(within(dialog).getByText(/WO-0001/)).toBeInTheDocument();
    expect(within(dialog).getByText('4 pending · 4 tasks · PK-ABC')).toBeInTheDocument();
    expect(within(dialog).getByText(/30-minute slots/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/WO-0002/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/WO-0008/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/WO-0009/)).not.toBeInTheDocument();

    const expectedStart = toFacilityInput(nowRoundedUp30(new Date()));
    expect(within(dialog).getByLabelText('Horizon start')).toHaveValue(expectedStart);

    fireEvent.click(within(dialog).getByRole('checkbox'));
    expect(
      await within(dialog).findByText(
        /1 task has a window outside this horizon and may stay unscheduled/,
      ),
    ).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Generate proposal' }));
    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.endsWith('/schedules/proposals') && item.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(call.body.workOrderIds).toEqual(['wo1']);
      expect(call.body.slotMinutes).toBe(30);
    });
  });

  it('computes tiles and conflicts from live bookings only and deduplicates tasks', async () => {
    const { container } = renderPage();
    await screen.findByText('Manual task');

    expect(tileValue(container, 'Approved bookings')).toBe('2');
    expect(tileValue(container, 'Proposals waiting')).toBe('2');
    expect(tileValue(container, 'Unscheduled tasks')).toBe('6');
    expect(tileValue(container, 'Last solver runtime')).toBe('12 ms');
    expect(container.querySelectorAll('.capsule-conflict')).toHaveLength(2);

    fireEvent.click(screen.getByRole('tab', { name: 'Conflicts' }));
    await waitFor(() => {
      expect(container.querySelectorAll('.alert-list .alert')).toHaveLength(6);
    });
    const alerts = [...container.querySelectorAll('.alert-list .alert')].map(
      (element) => element.textContent,
    );
    expect(alerts.filter((text) => text.includes('T-07'))).toHaveLength(1);
    expect(alerts.find((text) => text.includes('T-07'))).toContain('No feasible slot');
    expect(alerts.find((text) => text.includes('T-07'))).toContain(
      'Electrical: 0 of 1 available',
    );
    expect(alerts.find((text) => text.includes('T-03'))).toContain('Not scheduled yet');
    expect(alerts.some((text) => text.includes('T-08'))).toBe(false);
  });

  it('opens the tab named in the ?tab= query parameter', async () => {
    const first = renderPage('/scheduling?tab=Proposals');
    expect(await screen.findByText('SCH-000002')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Proposals' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    first.unmount();

    renderPage('/scheduling?tab=Conflicts');
    expect(screen.getByRole('tab', { name: 'Conflicts' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await screen.findByText(/T-03 · Manual task/)).toBeInTheDocument();
  });

  it('shows tasks held by a proposed schedule as locked with a reschedule action', async () => {
    const { container } = renderPage();
    await screen.findByText('Manual task');

    const locked = container.querySelector('.manual-task-item.is-locked');
    expect(locked).not.toBeNull();
    expect(within(locked).getByText('T-04')).toBeInTheDocument();
    expect(within(locked).getByText('In proposal')).toBeInTheDocument();
    expect(within(locked).queryByRole('button', { name: 'Schedule…' })).not.toBeInTheDocument();
    fireEvent.click(within(locked).getByRole('button', { name: 'Reschedule' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirm reschedule' });
    expect(within(dialog).getByLabelText('Start')).toHaveValue(toFacilityInput(iso(1, 15)));
  });

  it('opens a day agenda with assignments and times when a calendar day is clicked', async () => {
    const { container } = renderPage();
    await screen.findByText('Manual task');
    const days = container.querySelectorAll('.calendar-day');
    fireEvent.click(days[1]);

    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/WO-0001 · T-01/)).toBeInTheDocument();
    expect(within(dialog).getByText('Initial assessment')).toBeInTheDocument();
    expect(dialog.querySelector('.day-agenda-time')).toHaveTextContent('9:00 AM');
    expect(dialog.querySelector('.day-agenda-time')).toHaveTextContent('10:00 AM');
    expect(within(dialog).getByText(/Ayesha Khan.*Bay 1/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1));

    fireEvent.click(days[2]);
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('No bookings')).toBeInTheDocument();
  });

  it('opens a task detail popup from a calendar capsule', async () => {
    renderPage();
    await screen.findByText('Manual task');
    fireEvent.click(screen.getByRole('button', { name: /T-01/ }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Approved')).toBeInTheDocument();
    expect(within(dialog).getByText('Ayesha Khan')).toBeInTheDocument();
    expect(within(dialog).getByText('Bay 1')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Open work order' })).toHaveAttribute(
      'href',
      '/work-orders/wo1',
    );
    expect(within(dialog).getByRole('button', { name: 'Reschedule' })).toBeInTheDocument();
  });

  it('opens a separate conflict detail popup from the conflict indicator and list', async () => {
    renderPage();
    await screen.findByText('Manual task');
    fireEvent.click(
      screen.getByRole('button', { name: /Electrical: 0 of 1 available/ }),
    );

    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('T-07 · conflict details')).toBeInTheDocument();
    expect(within(dialog).getByText('No feasible slot')).toBeInTheDocument();
    expect(within(dialog).getByText('Electrical: 0 of 1 available')).toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1));

    fireEvent.click(screen.getByRole('tab', { name: 'Conflicts' }));
    const alerts = document.querySelectorAll('.alert-list .alert');
    const electricalAlert = [...alerts].find((element) => element.textContent.includes('T-07'));
    fireEvent.click(within(electricalAlert).getByRole('button', { name: 'Conflict details' }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('T-07 · conflict details')).toBeInTheDocument();
  });

  it('reviews a proposed manual schedule and only books after approval', async () => {
    renderPage();
    expect(await screen.findByText('Manual task')).toBeInTheDocument();

    const item = document.querySelector('.manual-task-item[data-task-id="t3"]');
    fireEvent.click(within(item).getByRole('button', { name: 'Schedule…' }));
    let dialog = await screen.findByRole('dialog', { name: 'Schedule task' });
    expect(within(dialog).getByText(/WO-0001 \/ T-03/)).toBeInTheDocument();
    expect(dialog.querySelector('.time-capsule-neutral').textContent).toContain('Any time');

    await waitFor(() => {
      expect(within(dialog).getByRole('checkbox', { name: /Ayesha Khan/ })).toBeChecked();
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Review proposed schedule' }));

    dialog = await screen.findByRole('dialog', { name: 'Proposed schedule' });
    expect(within(dialog).getByText(/Approve this proposed schedule for T-03/)).toBeInTheDocument();
    expect(within(dialog).getByText('Ayesha Khan')).toBeInTheDocument();
    expect(dialog.querySelector('.time-capsule-requested')).toBeNull();
    expect(dialog.querySelector('.time-capsule-proposed').textContent).toContain(
      formatDayKey(facilityDayKey(iso(1, 10)), { weekday: true }),
    );
    expect(dialog.querySelector('.time-capsule-proposed').textContent).toContain('10:00 AM');
    expect(dialog.querySelector('.time-capsule-proposed').textContent).toContain('11:00 AM');
    expect(dialog.querySelector('.time-capsule-proposed').textContent).toContain('60 min');
    expect(
      calls.some(
        (itemCall) =>
          itemCall.url.endsWith('/schedules/manual-assignments') && itemCall.method === 'POST',
      ),
    ).toBe(false);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve schedule' }));

    await waitFor(() => {
      const call = calls.find(
        (itemCall) =>
          itemCall.url.endsWith('/schedules/manual-assignments') && itemCall.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(call.body).toMatchObject({
        taskId: 't3',
        technicianIds: ['r1'],
        bayId: null,
      });
    });
    expect(await screen.findByText(/T-03 scheduled for/)).toBeInTheDocument();
  });

  it('denies a proposed schedule without creating a booking', async () => {
    renderPage();
    expect(await screen.findByText('Manual task')).toBeInTheDocument();

    const item = document.querySelector('.manual-task-item[data-task-id="t3"]');
    fireEvent.click(within(item).getByRole('button', { name: 'Schedule…' }));
    const formDialog = await screen.findByRole('dialog', { name: 'Schedule task' });
    await waitFor(() => {
      expect(within(formDialog).getByRole('checkbox', { name: /Ayesha Khan/ })).toBeChecked();
    });
    fireEvent.click(within(formDialog).getByRole('button', { name: 'Review proposed schedule' }));

    const review = await screen.findByRole('dialog', { name: 'Proposed schedule' });
    fireEvent.click(within(review).getByRole('button', { name: 'Deny' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(
      calls.some(
        (itemCall) =>
          itemCall.url.endsWith('/schedules/manual-assignments') && itemCall.method === 'POST',
      ),
    ).toBe(false);
  });

  it('asks for confirmation before moving a dragged booking', async () => {
    const { container } = renderPage();
    await screen.findByText('Manual task');
    const capsule = container.querySelector('.capsule.is-draggable[data-task-id="t1"]');
    const days = container.querySelectorAll('.calendar-day');
    expect(capsule).not.toBeNull();
    expect(days.length).toBe(7);

    const dataTransfer = {
      data: {},
      effectAllowed: '',
      dropEffect: '',
      setData(type, value) {
        this.data[type] = value;
      },
      getData(type) {
        return this.data[type] ?? '';
      },
    };
    fireEvent.dragStart(capsule, { dataTransfer });
    fireEvent.dragOver(days[2], { dataTransfer });
    fireEvent.drop(days[2], { dataTransfer });

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: 'Confirm reschedule' }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('WO-0001 / T-01')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm move' }));

    await waitFor(() => {
      const call = calls.find(
        (item) =>
          item.url.includes('/schedules/live-sched-000001/assignments/t1') &&
          item.method === 'PATCH',
      );
      expect(call).toBeDefined();
      expect(call.body).toHaveProperty('startAt');
      expect(call.body).toHaveProperty('endAt');
      expect(
        new Date(call.body.endAt).getTime() - new Date(call.body.startAt).getTime(),
      ).toBe(60 * 60000);
    });
    expect(await screen.findByText(/T-01 moved to/)).toBeInTheDocument();
  });

  it('blocks a reschedule slot with the wrong duration or outside the requested window', async () => {
    const target = mock.schedules[0].assignments.find(
      (assignment) => assignment.taskId.id === 't1',
    );
    target.taskId.windowStart = iso(1, 9);
    target.taskId.windowEnd = iso(1, 11);

    renderPage('/scheduling?task=t1&reschedule=1');
    const dialog = await screen.findByRole('dialog', { name: 'Confirm reschedule' });
    const endInput = within(dialog).getByLabelText('End');

    fireEvent.change(endInput, { target: { value: toFacilityInput(iso(1, 9, 30)) } });
    expect(await within(dialog).findByText('The slot must be exactly 60 minutes long.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Confirm move' })).toBeDisabled();

    fireEvent.change(within(dialog).getByLabelText('Start'), {
      target: { value: toFacilityInput(iso(1, 12)) },
    });
    fireEvent.change(endInput, { target: { value: toFacilityInput(iso(1, 13)) } });
    expect(
      await within(dialog).findByText('The slot must stay inside the requested window.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Confirm move' })).toBeDisabled();

    fireEvent.change(within(dialog).getByLabelText('Start'), {
      target: { value: toFacilityInput(iso(1, 10)) },
    });
    fireEvent.change(endInput, { target: { value: toFacilityInput(iso(1, 11)) } });
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Confirm move' })).toBeEnabled();
  });

  it('opens a proposal detail with assignments, times, technicians, bay and unscheduled reasons', async () => {
    renderPage('/scheduling?tab=Proposals');
    await screen.findByText('SCH-000002');

    const row = screen.getByText('SCH-000002').closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'View' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('SCH-000002 · CSP')).toBeInTheDocument();
    expect(within(dialog).getByText(/T-04/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Proposed task/)).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        `${formatDateTime(iso(1, 15))} → ${formatTime(iso(1, 16))}`,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Bilal Ahmed')).toBeInTheDocument();
    expect(within(dialog).getByText('Bay 1')).toBeInTheDocument();
    expect(within(dialog).getByText('T-07')).toBeInTheDocument();
    expect(within(dialog).getByText(/No feasible slot/)).toBeInTheDocument();
  });

  it('shows repair moves (from → to) before approval', async () => {
    const repairProposal = {
      id: 'repair-sched-000004',
      kind: 'repair',
      status: 'proposed',
      version: 1,
      baseScheduleId: 'live-sched-000001',
      createdAt: iso(0, 11),
      metrics: { runtimeMs: 20, changedTaskCount: 1 },
      assignments: [
        {
          taskId: pop('t4', 'T-04', 'Proposed task', 'pending'),
          status: 'proposed',
          startAt: iso(1, 16),
          endAt: iso(1, 17),
          technicianIds: [{ id: 'r2', name: 'Bilal Ahmed', code: 'TEC-02' }],
          bayId: { id: 'b1', name: 'Bay 1', code: 'BAY-01' },
        },
      ],
      changes: [
        {
          taskId: 't4',
          from: {
            startAt: iso(1, 15),
            endAt: iso(1, 16),
            technicianIds: ['r1'],
            bayId: null,
          },
          to: {
            startAt: iso(1, 16),
            endAt: iso(1, 17),
            technicianIds: ['r2'],
            bayId: 'b1',
          },
        },
      ],
      unscheduled: [],
    };
    mock.schedules = [mock.schedules[0], repairProposal];
    renderPage('/scheduling?tab=Proposals');
    await screen.findByText('SCH-000004');

    const row = screen.getByText('SCH-000004').closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'View' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('SCH-000004 · A* repair')).toBeInTheDocument();
    expect(within(dialog).getByText('Moves')).toBeInTheDocument();
    expect(within(dialog).getByText(/^Time: .+ → .+$/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Team: r1 → Bilal Ahmed/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Bay: None → Bay 1/)).toBeInTheDocument();
  });

  it('requires a second click to approve or reject and shows a success notice', async () => {
    renderPage('/scheduling?tab=Proposals');
    await screen.findByText('SCH-000002');

    const row = screen.getByText('SCH-000002').closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'Approve' }));
    expect(within(row).getByRole('button', { name: 'Confirm approve' })).toBeInTheDocument();
    expect(
      calls.some((call) => call.url.includes('/schedules/prop-sched-000002/approve')),
    ).toBe(false);

    fireEvent.click(within(row).getByRole('button', { name: 'Confirm approve' }));
    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/schedules/prop-sched-000002/approve') && item.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(call.body).toEqual({ version: 3 });
    });
    expect(
      await screen.findByText('SCH-000002 approved — 1 booking is live.'),
    ).toBeInTheDocument();

    expect(screen.queryByText('SCH-000002')).not.toBeInTheDocument();
    expect(screen.getByText('SCH-000003')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(screen.getByRole('button', { name: 'Confirm reject' })).toBeInTheDocument();
    fireEvent.blur(screen.getByRole('button', { name: 'Confirm reject' }).parentElement, {
      relatedTarget: document.body,
    });
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm reject' }));
    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/schedules/old-propose-000003/reject') && item.method === 'POST',
      );
      expect(call).toBeDefined();
    });
    expect(await screen.findByText('SCH-000003 rejected.')).toBeInTheDocument();
  });

  it('approves from the detail modal and rejects via the modal confirmation', async () => {
    renderPage('/scheduling?tab=Proposals');
    await screen.findByText('SCH-000002');
    const row = screen.getByText('SCH-000002').closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'View' }));
    let dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve proposal' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm approve' }));
    await waitFor(() => {
      expect(
        calls.some((call) => call.url.includes('/schedules/prop-sched-000002/approve')),
      ).toBe(true);
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const rejectRow = screen.getByText('SCH-000003').closest('tr');
    fireEvent.click(within(rejectRow).getByRole('button', { name: 'View' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm reject' }));
    await waitFor(() => {
      expect(calls.some((call) => call.url.includes('/schedules/old-propose-000003/reject'))).toBe(
        true,
      );
    });
  });

  it('lists only movable tasks in the repair modal and switches to Proposals with a notice afterwards', async () => {
    renderPage('/scheduling?tab=Approved');
    await screen.findByText('SCH-000001');
    const row = screen.getByText('SCH-000001').closest('tr');
    fireEvent.click(within(row).getByRole('button', { name: 'Request repair' }));

    const dialog = await screen.findByRole('dialog', { name: 'Request a repair' });
    const enabled = [...dialog.querySelectorAll('input[type="checkbox"]')].filter(
      (input) => !input.disabled,
    );
    expect(enabled).toHaveLength(1);
    expect(within(dialog).getByText(/T-01/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Locked · in_progress/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Locked · completed/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Locked · cancelled/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/T-02/)).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Request repair' })).toBeDisabled();

    fireEvent.click(enabled[0]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Request repair' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/schedules/live-sched-000001/repair-proposals') && item.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(call.body).toEqual({ affectedTaskIds: ['t1'] });
    });
    expect(
      await screen.findByText(
        'SCH-000005 repair proposal created — review the proposed moves.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Proposals' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('explains when no task on a schedule can be moved', async () => {
    mock.schedules = [
      {
        ...mock.schedules[0],
        assignments: mock.schedules[0].assignments.filter((assignment) =>
          ['in_progress', 'completed', 'cancelled'].includes(assignment.taskId.status),
        ),
      },
      mock.schedules[1],
    ];
    renderPage('/scheduling?tab=Approved');
    await screen.findByText('SCH-000001');
    fireEvent.click(
      within(screen.getByText('SCH-000001').closest('tr')).getByRole('button', {
        name: 'Request repair',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Request a repair' });
    expect(
      within(dialog).getByText(
        'No tasks on this schedule can be moved (in progress, completed or cancelled).',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Request repair' })).toBeDisabled();
  });

  it('shows viewers the calendar and lists without any scheduling controls', async () => {
    roleState.role = 'viewer';
    const { container } = renderPage();
    await screen.findByText('Manual task');

    expect(screen.getByText('Schedule calendar')).toBeInTheDocument();
    expect(container.querySelectorAll('.calendar-day').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Generate proposal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Schedule…' })).not.toBeInTheDocument();

    const manualTask = container.querySelector('.manual-task-item');
    expect(manualTask).not.toBeNull();
    expect(manualTask.getAttribute('draggable')).toBe('false');
    const capsule = container.querySelector('.capsule');
    expect(capsule).not.toBeNull();
    expect(capsule.getAttribute('draggable')).toBe('false');
    expect(container.querySelector('.capsule.is-draggable')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Proposals' }));
    expect(await screen.findByText('SCH-000002')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'View' }).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: 'Approved' }));
    await screen.findByText('SCH-000001');
    expect(screen.queryByRole('button', { name: 'Request repair' })).not.toBeInTheDocument();
  });

  it('highlights a deep-linked task for viewers without opening a dialog', async () => {
    roleState.role = 'viewer';
    const { container } = renderPage('/scheduling?task=t3&assign=1');
    await waitFor(() => {
      expect(
        container.querySelector('.manual-task-item[data-task-id="t3"]').classList.contains('is-targeted'),
      ).toBe(true);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
