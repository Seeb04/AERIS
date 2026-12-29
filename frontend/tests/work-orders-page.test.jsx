import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkOrdersPage from '../src/features/work-orders/WorkOrdersPage.jsx';

const baseOrder = {
  id: 'wo1',
  code: 'WO-0001',
  title: 'Routine inspection package',
  description: '',
  status: 'open',
  priority: 'high',
  requestedStart: '2026-12-29T04:00:00.000Z',
  requestedEnd: '2026-12-29T12:00:00.000Z',
  taskCount: 2,
  completedTaskCount: 0,
  pendingTaskCount: 1,
  cancelledTaskCount: 0,
  bookedTaskCount: 1,
  clientId: { id: 'c1', displayName: 'Northstar Aviation' },
  aircraftId: { id: 'a1', registration: 'PK-ABC', model: 'ATR 72-600' },
};

const baseTask = {
  id: 't1',
  code: 'T-01',
  title: 'Initial assessment',
  description: '',
  status: 'pending',
  durationMinutes: 60,
  windowStart: '2026-12-29T04:00:00.000Z',
  windowEnd: '2026-12-29T06:00:00.000Z',
  bayRequired: false,
  progressPercent: 0,
  prerequisites: [],
  qualificationRequirements: [{ qualification: 'General', count: 1 }],
  parts: [
    {
      partId: { id: 'p1', sku: 'P-205', name: 'Seal Kit B' },
      requiredQty: 1,
      reservedQty: 0,
      issuedQty: 0,
    },
  ],
  workOrderId: { id: 'wo1', code: 'WO-0001', title: 'Routine inspection package' },
};

const liveSchedule = {
  id: 'sched-live',
  status: 'approved',
  kind: 'manual',
  version: 1,
  approvedAt: '2026-12-28T05:00:00.000Z',
  createdAt: '2026-12-28T04:00:00.000Z',
  assignments: [
    {
      taskId: {
        id: 't1',
        code: 'T-01',
        title: 'Initial assessment',
        status: 'pending',
        workOrderId: { id: 'wo1', code: 'WO-0001' },
      },
      status: 'approved',
      startAt: '2026-12-29T04:00:00.000Z',
      endAt: '2026-12-29T05:00:00.000Z',
      technicianIds: [{ id: 'r1', name: 'Ayesha Khan', code: 'TEC-01' }],
      bayId: { id: 'b1', name: 'Bay 1', code: 'BAY-01' },
    },
  ],
};

function populatedTask(task) {
  return {
    ...task,
    workOrderId: { id: 'wo1', code: 'WO-0001', title: 'Routine inspection package' },
  };
}

function taskPopulated(task) {
  return {
    id: task.id,
    code: task.code,
    title: task.title,
    status: task.status,
    workOrderId: { id: 'wo1', code: 'WO-0001' },
  };
}

let calls;
let mock;

function jsonResponse(payload) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: async () => payload,
  });
}

function reply(data) {
  return jsonResponse({ data });
}

beforeEach(() => {
  calls = [];
  mock = {
    order: { ...baseOrder },
    tasksById: {
      t1: { ...baseTask },
      t2: {
        ...baseTask,
        id: 't2',
        code: 'T-02',
        title: 'Electrical inspection',
        parts: [],
      },
    },
    taskOrder: ['t1', 't2'],
    schedules: [structuredClone(liveSchedule)],
    activity: [],
    qualifications: ['General', 'Electrical'],
    parts: [{ id: 'p1', sku: 'P-205', name: 'Seal Kit B' }],
    list: [{ ...baseOrder }],
    listTotal: 1,
    feasibility: {
      status: 'available',
      reasons: [],
      window: { startAt: baseTask.windowStart, endAt: baseTask.windowEnd },
      suggestedStartAt: '2026-12-29T04:00:00.000Z',
      eligibleTechnicians: [{ id: 'r1', name: 'Ayesha Khan', code: 'TEC-01' }],
      eligibleBays: [{ id: 'b1', name: 'Bay 1', code: 'BAY-01' }],
      parts: [
        {
          partId: 'p1',
          sku: 'P-205',
          requiredQty: 1,
          onHandQty: 5,
          reservedQty: 0,
          availableQty: 5,
          sufficient: true,
        },
      ],
    },
    rejectFeasibility: false,
    staleReschedule: false,
    rescheduleRevision: 0,
    reschedulePreviews: [],
  };

  vi.stubGlobal(
    'fetch',
    vi.fn((url, options = {}) => {
      const target = String(url);
      const method = (options.method ?? 'GET').toUpperCase();
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url: target, method, body });
      const parsed = new URL(target, 'http://localhost');
      const path = parsed.pathname;

      if (path === '/api/v1/auth/csrf') {
        return reply({ token: 'test-token' });
      }
      if (path === '/api/v1/availability/feasibility' && method === 'POST') {
        if (mock.rejectFeasibility) {
          return Promise.resolve({
            ok: false,
            status: 500,
            json: async () => ({ error: { message: 'down', code: 'INTERNAL_ERROR' } }),
          });
        }
        return reply(mock.feasibility);
      }
      if (path === '/api/v1/tasks/t1/progress' && method === 'PATCH') {
        mock.tasksById.t1 = { ...mock.tasksById.t1, progressPercent: body.progressPercent };
        return reply(populatedTask(mock.tasksById.t1));
      }
      if (path === '/api/v1/tasks/t1' && method === 'PATCH') {
        mock.tasksById.t1 = { ...mock.tasksById.t1, ...body };
        return reply(populatedTask(mock.tasksById.t1));
      }
      if (/^\/api\/v1\/tasks\/[^/]+\/status$/.test(path) && method === 'POST') {
        const id = path.split('/')[4];
        const current = mock.tasksById[id];
        if (current) {
          mock.tasksById[id] = { ...current, status: body.status };
        }
        if (body.status === 'in_progress' && current) {
          mock.order = { ...mock.order, status: 'in_progress' };
        }
        return reply(populatedTask(mock.tasksById[id] ?? baseTask));
      }
      if (/^\/api\/v1\/tasks\/[^/]+$/.test(path) && method === 'GET') {
        const id = path.split('/')[4];
        return reply(populatedTask(mock.tasksById[id] ?? baseTask));
      }
      if (path === '/api/v1/work-orders/wo1/activity') {
        const limit = Number(parsed.searchParams.get('limit') ?? 50);
        const offset = Number(parsed.searchParams.get('offset') ?? 0);
        const page = mock.activity.slice(offset, offset + limit);
        return jsonResponse({
          data: page,
          meta: {
            count: mock.activity.length,
            returned: page.length,
            hasMore: offset + page.length < mock.activity.length,
            offset,
            limit,
          },
        });
      }
      if (path === '/api/v1/work-orders/wo1/tasks' && method === 'POST') {
        const created = {
          ...baseTask,
          ...body,
          id: 't3',
          code: 'T-03',
          title: body.title,
          status: 'pending',
          parts: [],
        };
        mock.tasksById.t3 = created;
        mock.taskOrder.push('t3');
        return Promise.resolve({
          ok: true,
          status: 201,
          json: async () => ({ data: created }),
        });
      }
      if (path === '/api/v1/work-orders/wo1/tasks') {
        return reply(mock.taskOrder.map((id) => populatedTask(mock.tasksById[id])));
      }
      if (path === '/api/v1/work-orders/wo1/status' && method === 'POST') {
        mock.order = { ...mock.order, status: body.status };
        return reply(mock.order);
      }
      if (path === '/api/v1/work-orders/wo1/reschedule' && method === 'POST') {
        const preview = body?.preview === true;
        const moved = [
          {
            taskId: 't1',
            code: 'T-01',
            title: 'Initial assessment',
            previousStartAt: '2026-12-21T03:00:00.000Z',
            previousEndAt: '2026-12-21T04:00:00.000Z',
            startAt:
              mock.rescheduleRevision > 0
                ? '2026-12-29T06:00:00.000Z'
                : '2026-12-29T04:00:00.000Z',
            endAt:
              mock.rescheduleRevision > 0
                ? '2026-12-29T07:00:00.000Z'
                : '2026-12-29T05:00:00.000Z',
          },
        ];
        if (preview) {
          mock.reschedulePreviews.push(moved);
          return reply({
            workOrderId: 'wo1',
            code: 'WO-0001',
            count: 1,
            preview: true,
            moved,
          });
        }
        if (mock.staleReschedule) {
          mock.staleReschedule = false;
          mock.rescheduleRevision = 1;
          return Promise.resolve({
            ok: false,
            status: 409,
            json: async () => ({
              error: {
                code: 'STALE_RESCHEDULE_PLAN',
                message:
                  'This reschedule plan has changed; review the new timings and approve again',
              },
            }),
          });
        }
        return reply({
          workOrderId: 'wo1',
          code: 'WO-0001',
          count: 1,
          preview: false,
          moved,
        });
      }
      if (path === '/api/v1/work-orders/wo1' && method === 'GET') {
        return reply(mock.order);
      }
      if (path === '/api/v1/work-orders' && method === 'POST') {
        mock.createdOrder = {
          ...baseOrder,
          id: 'created',
          code: 'WO-0002',
          title: body.title,
          status: 'draft',
          taskCount: body.tasks?.length ?? 0,
          completedTaskCount: 0,
          pendingTaskCount: body.tasks?.length ?? 0,
          bookedTaskCount: 0,
        };
        return Promise.resolve({
          ok: true,
          status: 201,
          json: async () => ({ data: mock.createdOrder }),
        });
      }
      if (path === '/api/v1/work-orders/created') {
        return reply(mock.createdOrder ?? { ...baseOrder, id: 'created', code: 'WO-0002' });
      }
      if (path.startsWith('/api/v1/work-orders/created')) {
        return reply([]);
      }
      if (path === '/api/v1/work-orders' && method === 'GET') {
        return jsonResponse({
          data: mock.list,
          meta: { count: mock.list.length, total: mock.listTotal },
        });
      }
      if (path === '/api/v1/schedules') {
        let schedules = mock.schedules;
        const taskId = parsed.searchParams.get('taskId');
        if (taskId) {
          schedules = schedules.filter((schedule) =>
            (schedule.assignments ?? []).some(
              (assignment) =>
                String(assignment.taskId?.id ?? assignment.taskId) === String(taskId),
            ),
          );
        }
        return reply(schedules);
      }
      if (path === '/api/v1/clients') {
        return reply([{ id: 'c1', displayName: 'Northstar Aviation' }]);
      }
      if (path === '/api/v1/aircraft') {
        return reply([
          {
            id: 'a1',
            registration: 'PK-ABC',
            model: 'ATR 72-600',
            clientId: { id: 'c1', displayName: 'Northstar Aviation' },
          },
        ]);
      }
      if (path === '/api/v1/parts') {
        return reply(mock.parts);
      }
      if (path === '/api/v1/reference/qualifications') {
        return reply(mock.qualifications);
      }
      return reply([]);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPage(entry = '/work-orders') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/work-orders" element={<WorkOrdersPage />} />
        <Route path="/work-orders/:workOrderId" element={<WorkOrdersPage />} />
        <Route path="/work-orders/:workOrderId/tasks/:taskId" element={<WorkOrdersPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function taskUrl(id) {
  return `/api/v1/work-orders/${id}`;
}

describe('work orders page', () => {
  it('loads work orders, opens the detail, and opens a task', async () => {
    renderPage();

    const code = await screen.findByText('WO-0001');
    expect(await screen.findByText(/1 task not scheduled/)).toBeInTheDocument();
    expect(screen.getByText('1/2 booked')).toBeInTheDocument();
    fireEvent.click(code.closest('button'));

    const taskCode = await screen.findByText('T-01');
    expect(screen.getByText('0/2 done')).toBeInTheDocument();
    expect(screen.getByText('Requested window')).toBeInTheDocument();
    const taskRow = taskCode.closest('a');
    expect(within(taskRow).getByText('Booked')).toBeInTheDocument();
    expect(within(taskRow).getByText(/29 Dec 2026/)).toBeInTheDocument();
    expect(within(taskRow).getByText('9:00 AM')).toBeInTheDocument();
    expect(within(taskRow).getByText('10:00 AM')).toBeInTheDocument();
    expect(within(taskRow).getByText('Ayesha Khan')).toBeInTheDocument();
    expect(screen.getByText('Unassigned')).toBeInTheDocument();

    fireEvent.click(taskCode.closest('a'));

    expect(await screen.findByText('Task information')).toBeInTheDocument();
    expect(screen.getByText('60 minutes')).toBeInTheDocument();
    expect(screen.getByText('Ayesha Khan')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reschedule' })).toHaveAttribute(
      'href',
      '/scheduling?task=t1&reschedule=1',
    );
  });

  it('previews before/after timings, and only applies after approval', async () => {
    renderPage('/work-orders/wo1');
    await screen.findByText('Maintenance tasks');
    fireEvent.click(screen.getByRole('button', { name: 'Reschedule all tasks' }));
    const dialog = screen.getByRole('dialog', { name: 'Reschedule all tasks' });
    expect(dialog).toBeInTheDocument();
    expect(
      calls.some(
        (item) => item.method === 'POST' && item.url.endsWith('/work-orders/wo1/reschedule'),
      ),
    ).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reschedule all tasks' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Reschedule all tasks' })).getByRole(
        'button',
        { name: 'Confirm reschedule' },
      ),
    );

    const previewDialog = await screen.findByRole('dialog', {
      name: 'Proposed reschedule',
    });
    expect(within(previewDialog).getByText(/Initial assessment/)).toBeInTheDocument();
    expect(within(previewDialog).getByText(/21 Dec 2026/)).toBeInTheDocument();
    expect(within(previewDialog).getByText(/29 Dec 2026/)).toBeInTheDocument();
    const previewCall = calls.find(
      (item) =>
        item.method === 'POST' &&
        item.url.endsWith('/work-orders/wo1/reschedule') &&
        item.body?.preview === true,
    );
    expect(previewCall).toBeDefined();
    expect(
      calls.some(
        (item) =>
          item.method === 'POST' &&
          item.url.endsWith('/work-orders/wo1/reschedule') &&
          item.body?.preview !== true,
      ),
    ).toBe(false);

    fireEvent.click(within(previewDialog).getByRole('button', { name: 'Deny' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      calls.some(
        (item) =>
          item.method === 'POST' &&
          item.url.endsWith('/work-orders/wo1/reschedule') &&
          item.body?.preview !== true,
      ),
    ).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Reschedule all tasks' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Reschedule all tasks' })).getByRole(
        'button',
        { name: 'Confirm reschedule' },
      ),
    );
    const secondPreview = await screen.findByRole('dialog', { name: 'Proposed reschedule' });
    fireEvent.click(
      within(secondPreview).getByRole('button', { name: 'Approve reschedule' }),
    );

    await waitFor(() => {
      const call = calls.find(
        (item) =>
          item.method === 'POST' &&
          item.url.endsWith('/work-orders/wo1/reschedule') &&
          item.body?.preview !== true,
      );
      expect(call).toBeDefined();
      expect(call.body).toEqual({ plan: mock.reschedulePreviews.at(-1) });
    });
    expect(
      await screen.findByText('1 task rescheduled to the next future slots.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notice' }));
    expect(
      screen.queryByText('1 task rescheduled to the next future slots.'),
    ).not.toBeInTheDocument();
  });

  it('refreshes the preview when the approved reschedule plan is stale', async () => {
    mock.staleReschedule = true;
    renderPage('/work-orders/wo1');
    await screen.findByText('Maintenance tasks');
    fireEvent.click(screen.getByRole('button', { name: 'Reschedule all tasks' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Reschedule all tasks' })).getByRole(
        'button',
        { name: 'Confirm reschedule' },
      ),
    );
    const previewDialog = await screen.findByRole('dialog', {
      name: 'Proposed reschedule',
    });
    fireEvent.click(
      within(previewDialog).getByRole('button', { name: 'Approve reschedule' }),
    );

    const staleMessage =
      'This reschedule plan has changed; review the new timings and approve again';
    const refreshed = await screen.findByRole('dialog', { name: 'Proposed reschedule' });
    const alert = await within(refreshed).findByText(staleMessage);
    expect(alert).toBeInTheDocument();
    expect(await within(refreshed).findByText('11:00 AM')).toBeInTheDocument();
    const planList = refreshed.querySelector('.reschedule-plan');
    expect(planList).not.toBeNull();
    expect(
      alert.compareDocumentPosition(planList) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(mock.reschedulePreviews).toHaveLength(2);
    expect(mock.reschedulePreviews[1][0].startAt).toBe('2026-12-29T06:00:00.000Z');

    fireEvent.click(within(refreshed).getByRole('button', { name: 'Approve reschedule' }));
    await waitFor(() => {
      const applies = calls.filter(
        (item) =>
          item.method === 'POST' &&
          item.url.endsWith('/work-orders/wo1/reschedule') &&
          item.body?.preview !== true,
      );
      expect(applies).toHaveLength(2);
      expect(applies[0].body).toEqual({ plan: mock.reschedulePreviews[0] });
      expect(applies[1].body).toEqual({ plan: mock.reschedulePreviews[1] });
    });
    expect(
      await screen.findByText('1 task rescheduled to the next future slots.'),
    ).toBeInTheDocument();
  });

  it('adds a task with an assignment check and offers Schedule task in the notice', async () => {
    mock.schedules = [];
    renderPage('/work-orders/wo1');
    await screen.findByText('Maintenance tasks');

    fireEvent.click(screen.getByRole('button', { name: 'Add task' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add task' });
    fireEvent.change(within(dialog).getByLabelText('Task title'), {
      target: { value: 'Avionics check' },
    });
    fireEvent.change(within(dialog).getByLabelText('Qualification 1'), {
      target: { value: 'General' },
    });
    expect(await within(dialog).findByText('Feasible', {}, { timeout: 2500 })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.method === 'POST' && item.url.endsWith('/work-orders/wo1/tasks'),
      );
      expect(call).toBeDefined();
      expect(call.body.title).toBe('Avionics check');
    });
    const notice = (await screen.findByText(/T-03 created\./)).closest('.alert');
    expect(within(notice).getByRole('link', { name: 'Schedule task' })).toHaveAttribute(
      'href',
      '/scheduling?task=t3&assign=1',
    );
  });

  it('replaces the list availability batch with booked/pending counts and renders an Unassigned chip per task', async () => {
    mock.list = [
      {
        ...baseOrder,
        taskCount: 2,
        pendingTaskCount: 1,
        cancelledTaskCount: 0,
        bookedTaskCount: 1,
      },
    ];
    renderPage();

    await screen.findByText('WO-0001');
    expect(screen.getByText('1/2 booked')).toBeInTheDocument();
    expect(screen.getByText(/1 task not scheduled/)).toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('/work-orders/availability'))).toBe(false);

    fireEvent.click(screen.getByText('WO-0001').closest('button'));
    await screen.findByText('T-01');
    expect(calls.some((call) => call.url.includes('/work-orders/availability'))).toBe(false);
    expect(screen.getByText('Unassigned')).toBeInTheDocument();
  });

  it('shows only Open, Complete and Cancel on a work order, never Mark scheduled or Start work', async () => {
    mock.order = { ...baseOrder, status: 'draft' };
    mock.schedules = [];
    const first = renderPage('/work-orders/wo1');

    await screen.findByText('Maintenance tasks');
    expect(screen.getByRole('button', { name: 'Open work order' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark scheduled' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start work' })).not.toBeInTheDocument();
    expect(screen.getByText(/2 tasks still open/)).toBeInTheDocument();
    expect(screen.getByText(/2 tasks not scheduled yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Schedule task' })).toHaveAttribute(
      'href',
      '/scheduling?task=t1&assign=1',
    );
    first.unmount();

    mock.order = { ...baseOrder, status: 'in_progress' };
    mock.tasksById.t1 = { ...baseTask, status: 'completed' };
    mock.taskOrder = ['t1'];
    renderPage('/work-orders/wo1');

    const complete = await screen.findByRole('button', { name: 'Complete work order' });
    expect(complete).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Mark scheduled' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start work' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Confirm cancel' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('offers Complete only for open work orders, not drafts with no tasks', async () => {
    mock.order = { ...baseOrder, status: 'draft' };
    mock.tasksById = {};
    mock.taskOrder = [];
    mock.schedules = [];
    const first = renderPage('/work-orders/wo1');

    expect(await screen.findByText('No tasks yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete work order' })).toBeNull();
    first.unmount();

    mock.order = { ...baseOrder, status: 'open' };
    renderPage('/work-orders/wo1');

    expect(await screen.findByRole('button', { name: 'Complete work order' })).toBeEnabled();
  });

  it('opens a work order directly from its URL', async () => {
    renderPage('/work-orders/wo1');

    expect(await screen.findByText('Maintenance tasks')).toBeInTheDocument();
    expect(screen.getByText('Routine inspection package')).toBeInTheDocument();
    expect(screen.getByText(/Priority:/)).toBeInTheDocument();
    expect(document.querySelector('.page-context')).toBeNull();
    const requested = document.querySelector('.work-order-meta .time-capsule');
    expect(requested).toHaveClass('time-capsule-plain');
    expect(requested.textContent).toContain('Requested window');
    expect(requested.textContent).toContain('29 Dec 2026');
    expect(requested.textContent).toContain('9:00 AM');
    expect(requested.textContent).toContain('5:00 PM');
    expect(screen.getByRole('link', { name: /T-01/ })).toHaveAttribute(
      'href',
      '/work-orders/wo1/tasks/t1',
    );
  });

  it('shows and saves requested window, requested dates and priority on a new work order', async () => {
    renderPage();
    await screen.findByText('WO-0001');
    fireEvent.click(screen.getByRole('button', { name: 'New work order' }));
    const dialog = await screen.findByRole('dialog', { name: 'New work order' });
    fireEvent.change(within(dialog).getByLabelText('Client'), { target: { value: 'c1' } });
    fireEvent.change(within(dialog).getByLabelText('Aircraft'), { target: { value: 'a1' } });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Inline job' } });
    fireEvent.change(within(dialog).getByLabelText('Description'), {
      target: { value: 'Heavy check' },
    });
    fireEvent.change(within(dialog).getByLabelText('Priority'), { target: { value: 'urgent' } });
    fireEvent.change(within(dialog).getByLabelText('Requested start'), {
      target: { value: '2026-12-29T09:00' },
    });
    fireEvent.change(within(dialog).getByLabelText('Requested end'), {
      target: { value: '2026-12-29T11:00' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create work order' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.method === 'POST' && item.url.endsWith('/work-orders'),
      );
      expect(call).toBeDefined();
      expect(call.body).toMatchObject({
        clientId: 'c1',
        aircraftId: 'a1',
        title: 'Inline job',
        description: 'Heavy check',
        priority: 'urgent',
        requestedStart: '2026-12-29T09:00:00+05:00',
        requestedEnd: '2026-12-29T11:00:00+05:00',
      });
      expect(call.body.tasks).toBeUndefined();
    });
  });

  it('rejects work order requested windows outside working hours', async () => {
    renderPage();
    await screen.findByText('WO-0001');
    fireEvent.click(screen.getByRole('button', { name: 'New work order' }));
    const dialog = await screen.findByRole('dialog', { name: 'New work order' });
    fireEvent.change(within(dialog).getByLabelText('Client'), { target: { value: 'c1' } });
    fireEvent.change(within(dialog).getByLabelText('Aircraft'), { target: { value: 'a1' } });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Early job' } });
    fireEvent.change(within(dialog).getByLabelText('Requested start'), {
      target: { value: '2026-12-29T07:00' },
    });
    fireEvent.change(within(dialog).getByLabelText('Requested end'), {
      target: { value: '2026-12-29T11:00' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create work order' }));

    expect(
      await within(dialog).findByText(/The requested window must fit within working hours/i),
    ).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/work-orders'))).toBe(
      false,
    );
  });

  it('requires at least one qualification slot and rejects a window shorter than the duration', async () => {
    renderPage();
    await screen.findByText('WO-0001');
    fireEvent.click(screen.getByRole('button', { name: 'New work order' }));
    const dialog = await screen.findByRole('dialog', { name: 'New work order' });
    fireEvent.change(within(dialog).getByLabelText('Client'), { target: { value: 'c1' } });
    fireEvent.change(within(dialog).getByLabelText('Aircraft'), { target: { value: 'a1' } });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Inline job' } });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));
    const card = dialog.querySelector('.task-draft-card');
    fireEvent.change(within(card).getByLabelText('Task title'), {
      target: { value: 'Hydraulic check' },
    });
    fireEvent.change(within(card).getByLabelText('Duration (minutes)'), {
      target: { value: '60' },
    });
    fireEvent.change(within(card).getByLabelText('Window start'), {
      target: { value: '2026-12-29T09:00' },
    });
    fireEvent.change(within(card).getByLabelText('Window end'), {
      target: { value: '2026-12-29T09:30' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create work order' }));
    expect(
      await within(dialog).findByText(/Task 1: The window must be at least 60 minutes long/),
    ).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/work-orders'))).toBe(
      false,
    );

    fireEvent.change(within(card).getByLabelText('Window end'), {
      target: { value: '2026-12-29T11:00' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create work order' }));
    expect(
      await within(dialog).findByText(/Task 1: Every qualification slot needs a qualification/),
    ).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/work-orders'))).toBe(
      false,
    );

    fireEvent.change(within(card).getByLabelText('Qualification 1'), {
      target: { value: 'General' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create work order' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.method === 'POST' && item.url.endsWith('/work-orders'),
      );
      expect(call).toBeDefined();
      expect(call.body.tasks).toEqual([
        {
          title: 'Hydraulic check',
          description: '',
          durationMinutes: 60,
          windowStart: '2026-12-29T09:00:00+05:00',
          windowEnd: '2026-12-29T11:00:00+05:00',
          bayRequired: false,
          qualificationRequirements: [{ qualification: 'General', count: 1 }],
          parts: [],
        },
      ]);
    });
  });

  it('caps a part requirement at 50 and warns when the requested quantity exceeds stock', async () => {
    mock.parts = [
      {
        id: 'p1',
        sku: 'P-205',
        name: 'Seal Kit B',
        onHandQty: 5,
        reservedQty: 0,
        availableQty: 5,
        reorderThreshold: 2,
      },
    ];
    renderPage();
    await screen.findByText('WO-0001');
    fireEvent.click(screen.getByRole('button', { name: 'New work order' }));
    const dialog = await screen.findByRole('dialog', { name: 'New work order' });
    fireEvent.change(within(dialog).getByLabelText('Client'), { target: { value: 'c1' } });
    fireEvent.change(within(dialog).getByLabelText('Aircraft'), { target: { value: 'a1' } });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Part job' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));
    const card = dialog.querySelector('.task-draft-card');
    fireEvent.change(within(card).getByLabelText('Task title'), {
      target: { value: 'Part check' },
    });
    await waitFor(() =>
      expect(within(card).getByLabelText('Qualification 1').tagName).toBe('SELECT'),
    );
    fireEvent.change(within(card).getByLabelText('Qualification 1'), {
      target: { value: 'General' },
    });
    fireEvent.click(within(card).getByRole('button', { name: 'Add part' }));
    fireEvent.change(within(card).getByLabelText('Part 1'), { target: { value: 'p1' } });
    fireEvent.change(within(card).getByLabelText('Part quantity 1'), {
      target: { value: '7' },
    });

    expect(card.querySelector('.part-stock').textContent).toContain('In stock: 5');
    expect(card.querySelector('.part-reorder').textContent).toContain(
      'Needs reorder for 4 units (2 short + 2 reorder threshold)',
    );

    fireEvent.change(within(card).getByLabelText('Part quantity 1'), {
      target: { value: '51' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create work order' }));
    expect(
      await within(dialog).findByText(
        /Task 1: Part quantities must be whole numbers from 1 to 50\./,
      ),
    ).toBeInTheDocument();
    expect(
      calls.some((call) => call.method === 'POST' && call.url.endsWith('/work-orders')),
    ).toBe(false);

    fireEvent.change(within(card).getByLabelText('Part quantity 1'), {
      target: { value: '50' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create work order' }));
    await waitFor(() => {
      const call = calls.find(
        (item) => item.method === 'POST' && item.url.endsWith('/work-orders'),
      );
      expect(call).toBeDefined();
      expect(call.body.tasks[0].parts).toEqual([{ partId: 'p1', requiredQty: 50 }]);
    });
  });

  it('shows the assignment check for a task being created and still saves when infeasible', async () => {
    mock.feasibility = {
      status: 'conflict',
      reasons: ['No technician holds the Avionics qualification'],
      window: { startAt: baseTask.windowStart, endAt: baseTask.windowEnd },
      suggestedStartAt: null,
      eligibleTechnicians: [],
      eligibleBays: [],
      parts: [],
    };
    renderPage();
    await screen.findByText('WO-0001');
    fireEvent.click(screen.getByRole('button', { name: 'New work order' }));
    const dialog = await screen.findByRole('dialog', { name: 'New work order' });
    fireEvent.change(within(dialog).getByLabelText('Client'), { target: { value: 'c1' } });
    fireEvent.change(within(dialog).getByLabelText('Aircraft'), { target: { value: 'a1' } });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Avionics job' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));
    const card = dialog.querySelector('.task-draft-card');
    fireEvent.change(within(card).getByLabelText('Task title'), {
      target: { value: 'Avionics check' },
    });
    fireEvent.change(within(card).getByLabelText('Qualification 1'), {
      target: { value: 'General' },
    });

    expect(
      await within(card).findByText('Conflict', {}, { timeout: 2500 }),
    ).toBeInTheDocument();
    expect(
      within(card).getByText(/No technician holds the Avionics qualification/),
    ).toBeInTheDocument();
    const preview = calls.find((call) => call.url.endsWith('/availability/feasibility'));
    expect(preview).toBeDefined();
    expect(preview.body.durationMinutes).toBe(60);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Create work order' }));
    await waitFor(() => {
      const call = calls.find(
        (item) => item.method === 'POST' && item.url.endsWith('/work-orders'),
      );
      expect(call).toBeDefined();
      expect(call.body.tasks[0].title).toBe('Avionics check');
    });
  });

  it('links Schedule task to /scheduling?task=<id>&assign=1 when no booking exists', async () => {
    mock.schedules = [];
    mock.tasksById.t1 = { ...baseTask, status: 'pending' };
    renderPage('/work-orders/wo1/tasks/t1');

    expect(await screen.findByText('Task information')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Schedule task' })).toHaveAttribute(
      'href',
      '/scheduling?task=t1&assign=1',
    );
    expect(
      screen.getByText('A live booking is required before work can start.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start work' })).not.toBeInTheDocument();
    expect(await screen.findByText('Feasible', {}, { timeout: 2500 })).toBeInTheDocument();
    const preview = calls.find((call) => call.url.endsWith('/availability/feasibility'));
    expect(preview.body.excludeTaskId).toBe('t1');
    expect(preview.body.windowStart).toBe('2026-12-29T04:00:00.000Z');
  });

  it('shows the live approved booking and Reschedule link even when a newer rejected or superseded schedule exists', async () => {
    mock.schedules = [
      {
        id: 'sched-new',
        status: 'rejected',
        createdAt: '2026-12-28T09:00:00.000Z',
        assignments: [
          {
            taskId: taskPopulated(baseTask),
            status: 'proposed',
            startAt: '2026-12-30T04:00:00.000Z',
            endAt: '2026-12-30T05:00:00.000Z',
            technicianIds: [{ id: 'r9', name: 'Rejected Tech' }],
            bayId: null,
          },
        ],
      },
      {
        id: 'sched-superseded',
        status: 'approved',
        approvedAt: '2026-12-27T09:00:00.000Z',
        createdAt: '2026-12-27T08:00:00.000Z',
        assignments: [
          {
            taskId: taskPopulated(baseTask),
            status: 'superseded',
            startAt: '2026-12-30T06:00:00.000Z',
            endAt: '2026-12-30T07:00:00.000Z',
            technicianIds: [{ id: 'r8', name: 'Superseded Tech' }],
            bayId: null,
          },
        ],
      },
      {
        id: 'sched-actual',
        status: 'approved',
        approvedAt: '2026-12-26T09:00:00.000Z',
        createdAt: '2026-12-26T08:00:00.000Z',
        assignments: [
          {
            taskId: taskPopulated(baseTask),
            status: 'approved',
            startAt: '2026-12-29T04:00:00.000Z',
            endAt: '2026-12-29T05:00:00.000Z',
            technicianIds: [{ id: 'r1', name: 'Ayesha Khan' }],
            bayId: { code: 'BAY-01' },
          },
        ],
      },
    ];
    renderPage('/work-orders/wo1/tasks/t1');

    expect(await screen.findByText('Task information')).toBeInTheDocument();
    expect(await screen.findByText('Ayesha Khan')).toBeInTheDocument();
    expect(screen.queryByText('Rejected Tech')).not.toBeInTheDocument();
    expect(screen.queryByText('Superseded Tech')).not.toBeInTheDocument();
    expect(screen.getByText('29 Dec 2026, 9:00 AM → 29 Dec 2026, 10:00 AM')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reschedule' })).toHaveAttribute(
      'href',
      '/scheduling?task=t1&reschedule=1',
    );
  });

  it('offers Reschedule and Review proposal on a task waiting in a proposed schedule', async () => {
    mock.schedules = [
      {
        id: 'sched-proposed',
        status: 'proposed',
        createdAt: '2026-12-28T09:00:00.000Z',
        assignments: [
          {
            taskId: taskPopulated(baseTask),
            status: 'proposed',
            startAt: '2026-12-30T04:00:00.000Z',
            endAt: '2026-12-30T05:00:00.000Z',
            technicianIds: [{ id: 'r1', name: 'Ayesha Khan' }],
            bayId: { id: 'b1', name: 'Bay 1', code: 'BAY-01' },
          },
        ],
      },
    ];
    renderPage('/work-orders/wo1/tasks/t1');

    expect(await screen.findByText('Task information')).toBeInTheDocument();
    expect(await screen.findByText('Awaiting approval')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Reschedule' })).toHaveAttribute(
      'href',
      '/scheduling?task=t1&reschedule=1',
    );
    expect(screen.getByRole('link', { name: 'Review proposal' })).toHaveAttribute(
      'href',
      '/scheduling?tab=Proposals',
    );
  });

  it('edits a task title while booking fields are locked for a booked task, and locks prerequisite additions', async () => {
    mock.taskOrder = ['t1', 't2'];
    mock.tasksById.t2 = {
      ...baseTask,
      id: 't2',
      code: 'T-02',
      title: 'Electrical inspection',
      parts: [],
    };
    renderPage('/work-orders/wo1/tasks/t1');

    expect(await screen.findByText('Task information')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Reschedule' })).toBeInTheDocument();
    const prereqSelect = screen.getByLabelText('Add prerequisite');
    expect(prereqSelect).toBeDisabled();
    expect(
      screen.getByText('Reschedule the booking before adding prerequisites.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit task' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit task' });
    expect(
      within(dialog).getByText(
        'Cancel or reschedule the booking before changing timing, requirements or parts.',
      ),
    ).toBeInTheDocument();
    const titleInput = within(dialog).getByLabelText('Task title');
    expect(titleInput).toHaveValue('Initial assessment');
    expect(within(dialog).getByLabelText('Duration (minutes)')).toBeDisabled();
    expect(within(dialog).getByLabelText('Window start')).toBeDisabled();
    expect(within(dialog).getByLabelText('Qualification 1')).toBeDisabled();
    expect(within(dialog).getByLabelText('Part 1')).toBeDisabled();

    fireEvent.change(titleInput, { target: { value: 'Renamed assessment' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save task' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.method === 'PATCH' && item.url.endsWith('/tasks/t1'),
      );
      expect(call).toBeDefined();
      expect(call.body.title).toBe('Renamed assessment');
      expect(call.body.durationMinutes).toBe(60);
      expect(call.body.qualificationRequirements).toEqual([
        { qualification: 'General', count: 1 },
      ]);
      expect(call.body.parts).toEqual([{ partId: 'p1', requiredQty: 1 }]);
    });
    expect(await screen.findByText('T-01 updated.')).toBeInTheDocument();
  });

  it('starts work only when a live booking exists and updates progress from the task page', async () => {
    mock.schedules = [];
    const first = renderPage('/work-orders/wo1/tasks/t1');
    await screen.findByText('Task information');
    expect(screen.queryByRole('button', { name: 'Start work' })).not.toBeInTheDocument();
    first.unmount();

    mock.schedules = [structuredClone(liveSchedule)];
    mock.tasksById.t1 = {
      ...baseTask,
      status: 'in_progress',
      progressPercent: 10,
      startedAt: '2026-12-29T04:00:00.000Z',
    };
    renderPage('/work-orders/wo1/tasks/t1');
    await screen.findByText('Task information');
    expect(screen.queryByRole('button', { name: 'Start work' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Complete task' })).toBeInTheDocument();

    const input = screen.getByLabelText('Progress percent');
    fireEvent.change(input, { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update progress' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.method === 'PATCH' && item.url.endsWith('/tasks/t1/progress'),
      );
      expect(call).toBeDefined();
      expect(call.body).toEqual({ progressPercent: 40 });
    });
    await waitFor(() => {
      expect(screen.getAllByText('40%').length).toBeGreaterThan(0);
    });
  });

  it('shows start variance and actual duration in the timing section', async () => {
    mock.tasksById.t1 = {
      ...baseTask,
      status: 'completed',
      progressPercent: 100,
      startedAt: '2026-12-29T04:12:00.000Z',
      completedAt: '2026-12-29T05:02:00.000Z',
    };
    renderPage('/work-orders/wo1/tasks/t1');

    expect(await screen.findByText('Timing')).toBeInTheDocument();
    expect(screen.getByText('12 min late')).toBeInTheDocument();
    expect(screen.getByText('50 min (planned 60 min)')).toBeInTheDocument();
    expect(screen.getByText('29 Dec 2026, 9:00 AM → 10:00 AM')).toBeInTheDocument();
  });

  it('renders the activity feed from the work-order activity endpoint', async () => {
    mock.activity = [
      {
        id: 'a1',
        action: 'work_order.created',
        at: '2026-12-28T04:00:00.000Z',
        actorName: 'AERIS Admin',
        metadata: { code: 'WO-0001', title: 'Routine inspection package', taskCount: 1 },
      },
      {
        id: 'a2',
        action: 'task.started',
        at: '2026-12-28T05:00:00.000Z',
        actorName: 'Bilal Ahmed',
        metadata: { taskCode: 'T-01', code: 'T-01' },
      },
      {
        id: 'a3',
        action: 'task.progress_updated',
        at: '2026-12-28T06:00:00.000Z',
        actorName: null,
        metadata: { taskCode: 'T-01', code: 'T-01', progressPercent: 40 },
      },
      {
        id: 'a4',
        action: 'parts.released',
        at: '2026-12-28T07:00:00.000Z',
        actorName: 'AERIS Admin',
        metadata: {
          taskCode: 'T-01',
          released: [{ partId: 'p1', sku: 'P-205', quantity: 2 }],
        },
      },
    ];
    renderPage('/work-orders/wo1');
    await screen.findByText('Maintenance tasks');
    expect(calls.some((call) => call.url.includes('/work-orders/wo1/activity'))).toBe(false);

    fireEvent.click(screen.getByRole('tab', { name: 'Activity' }));
    expect(await screen.findByText('Work order created')).toBeInTheDocument();
    expect(calls.some((call) => call.url.includes('/work-orders/wo1/activity'))).toBe(true);
    expect(screen.getByText('T-01 started')).toBeInTheDocument();
    expect(screen.getByText('T-01 progress 40%')).toBeInTheDocument();
    expect(screen.getByText('Parts released')).toBeInTheDocument();
    expect(screen.getByText('System')).toBeInTheDocument();
    expect(screen.getByText(/2 × P-205/)).toBeInTheDocument();
    expect(screen.getByText('28 Dec 2026, 9:00 AM')).toBeInTheDocument();
    expect(screen.getByText('Bilal Ahmed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Load more activity/ })).not.toBeInTheDocument();
  });

  it('loads more activity pages and hides the button when no pages remain', async () => {
    mock.activity = Array.from({ length: 51 }, (_, index) => ({
      id: `a${index + 1}`,
      action: 'task.progress_updated',
      at: '2026-12-28T04:00:00.000Z',
      actorName: 'AERIS Admin',
      metadata: { taskCode: 'T-01', progressPercent: index + 1 },
    }));
    renderPage('/work-orders/wo1');
    await screen.findByText('Maintenance tasks');
    fireEvent.click(screen.getByRole('tab', { name: 'Activity' }));

    expect(
      await screen.findByRole('button', { name: 'Load more activity (1 remaining)' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(51);
    expect(screen.queryByText('T-01 progress 51%')).not.toBeInTheDocument();
    const firstCall = calls.find((call) => call.url.includes('/work-orders/wo1/activity'));
    expect(firstCall.url).toContain('limit=50');
    expect(firstCall.url).toContain('offset=0');

    fireEvent.click(screen.getByRole('button', { name: 'Load more activity (1 remaining)' }));

    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.url.includes('/work-orders/wo1/activity') &&
            call.url.includes('limit=50') &&
            call.url.includes('offset=50'),
        ),
      ).toBe(true);
    });
    expect(await screen.findByText('T-01 progress 51%')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(52);
    expect(screen.queryByRole('button', { name: /Load more activity/ })).not.toBeInTheDocument();
  });

  it('shows the work order total and loads more', async () => {
    mock.listTotal = 201;
    renderPage();

    await screen.findByText('WO-0001');
    fireEvent.click(
      screen.getByRole('button', { name: /Load more work orders \(200 remaining\)/ }),
    );

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/work-orders?') && item.url.includes('limit=400'),
      );
      expect(call).toBeDefined();
    });
  });

  it('keeps the search and status filter in the URL and offers the cancelled filter', async () => {
    mock.listTotal = 201;
    renderPage('/work-orders?status=open');

    await screen.findByText('WO-0001');
    expect(
      calls.some((call) => call.url.includes('status=open') && call.url.includes('/work-orders?')),
    ).toBe(true);
    expect(screen.getByRole('button', { name: 'Cancelled' })).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Search by ID, title or description'), {
      target: { value: 'brake' },
    });

    await waitFor(() => {
      expect(
        calls.some(
          (call) => call.url.includes('status=open') && call.url.includes('search=brake'),
        ),
      ).toBe(true);
    });
    expect(await screen.findByText(/Showing 1 of 201 work orders/)).toBeInTheDocument();
  });

  it('opens a task directly from its URL and returns to the work order', async () => {
    mock.schedules = [];
    renderPage('/work-orders/wo1/tasks/t1');

    expect(await screen.findByText('Task information')).toBeInTheDocument();
    expect(screen.getByText('Initial assessment')).toBeInTheDocument();
    expect(await screen.findByText('Assignment')).toBeInTheDocument();
    expect(screen.getByLabelText('Add prerequisite')).toBeInTheDocument();
    expect(screen.getByText('P-205')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '← Back to tasks' }));
    expect(await screen.findByText('Maintenance tasks')).toBeInTheDocument();
    expect(taskUrl('wo1')).toBeTruthy();
  });
});
