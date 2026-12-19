import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkOrdersPage from '../src/features/work-orders/WorkOrdersPage.jsx';

const order = {
  id: 'wo1',
  code: 'WO-0001',
  title: 'Routine inspection package',
  status: 'open',
  taskCount: 1,
  completedTaskCount: 0,
  clientId: { id: 'c1', displayName: 'Northstar Aviation' },
  aircraftId: { id: 'a1', registration: 'PK-ABC', model: 'ATR 72-600' },
};

const task = {
  id: 't1',
  code: 'T-01',
  title: 'Initial assessment',
  status: 'pending',
  durationMinutes: 60,
  windowStart: null,
  windowEnd: null,
  bayRequired: false,
  progressPercent: 0,
  prerequisites: [],
  qualificationRequirements: [{ qualification: 'General', count: 1 }],
  parts: [],
  workOrderId: { id: 'wo1', code: 'WO-0001', title: 'Routine inspection package' },
};

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

let calls;

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url, options = {}) => {
      const target = String(url);
      const method = options.method ?? 'GET';
      calls.push({ url: target, method, body: options.body });
      if (target.endsWith('/work-orders') && method === 'POST') {
        return reply({
          ...order,
          id: 'wo2',
          code: 'WO-0002',
          title: 'Inline job',
          status: 'draft',
          taskCount: 1,
          completedTaskCount: 0,
        });
      }
      if (target.includes('/work-orders/wo2/availability')) {
        return reply({ workOrderId: 'wo2', tasks: [] });
      }
      if (target.includes('/work-orders/wo2/tasks')) {
        return reply([
          {
            ...task,
            id: 't2',
            code: 'T-01',
            title: 'Hydraulic check',
            workOrderId: { id: 'wo2', code: 'WO-0002', title: 'Inline job' },
          },
        ]);
      }
      if (target.includes('/work-orders/wo2')) {
        return reply({
          ...order,
          id: 'wo2',
          code: 'WO-0002',
          title: 'Inline job',
          status: 'draft',
        });
      }
      if (target.includes('/work-orders/availability?')) {
        return reply([
          { workOrderId: 'wo1', conflictCount: 1, uncheckedCount: 0, tasks: [] },
        ]);
      }
      if (target.includes('/work-orders/wo1/availability')) {
        return reply({
          workOrderId: 'wo1',
          tasks: [
            {
              taskId: 't1',
              status: 'conflict',
              reasons: ['General: 0 of 1 available'],
            },
          ],
        });
      }
      if (target.includes('/tasks/t1')) {
        return reply(task);
      }
      if (target.includes('/work-orders/wo1/tasks')) {
        return reply([task]);
      }
      if (target.includes('/work-orders/wo1')) {
        return reply({ ...order, status: 'scheduled' });
      }
      if (/\/work-orders(\?|$)/.test(target)) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ data: [order], meta: { count: 1, total: 201 } }),
        });
      }
      if (target.includes('/clients')) {
        return reply([{ id: 'c1', displayName: 'Northstar Aviation' }]);
      }
      if (target.includes('/parts')) {
        return reply([{ id: 'p1', sku: 'P-205', name: 'Seal Kit B' }]);
      }
      if (target.includes('/aircraft')) {
        return reply([
          {
            id: 'a1',
            registration: 'PK-ABC',
            model: 'ATR 72-600',
            clientId: { id: 'c1', displayName: 'Northstar Aviation' },
          },
        ]);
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
        <Route
          path="/work-orders/:workOrderId/tasks/:taskId"
          element={<WorkOrdersPage />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe('work orders page', () => {
  it('loads work orders, opens the detail, and opens a task', async () => {
    renderPage();

    const code = await screen.findByText('WO-0001');
    expect(await screen.findByText(/1 task conflict/)).toBeInTheDocument();
    fireEvent.click(code.closest('button'));

    const taskCode = await screen.findByText('T-01');
    expect(screen.getByText(/General: 0 of 1 available/)).toBeInTheDocument();
    expect(screen.getByText('0 / 1')).toBeInTheDocument();

    fireEvent.click(taskCode.closest('a'));

    expect(await screen.findByText('Task information')).toBeInTheDocument();
    expect(screen.getByText('60 minutes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start work' })).toBeInTheDocument();
    expect(await screen.findByText('Resource availability')).toBeInTheDocument();
    expect(await screen.findByText('Conflict')).toBeInTheDocument();
    expect(screen.getByText('General: 0 of 1 available')).toBeInTheDocument();
  });

  it('opens a work order directly from its URL', async () => {
    renderPage('/work-orders/wo1');

    expect(await screen.findByText('Maintenance tasks')).toBeInTheDocument();
    expect(screen.getByText('Routine inspection package')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /T-01/ })).toHaveAttribute(
      'href',
      '/work-orders/wo1/tasks/t1',
    );
  });

  it('creates a work order with inline tasks and opens the new work order detail', async () => {
    renderPage();

    await screen.findByText('WO-0001');
    fireEvent.click(screen.getByRole('button', { name: 'New work order' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Client'), { target: { value: 'c1' } });
    fireEvent.change(within(dialog).getByLabelText('Aircraft'), { target: { value: 'a1' } });
    fireEvent.change(within(dialog).getByLabelText('Title'), { target: { value: 'Inline job' } });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));
    const firstCard = dialog.querySelector('.task-draft-card');
    fireEvent.change(within(firstCard).getByLabelText('Task title'), {
      target: { value: 'Hydraulic check' },
    });
    fireEvent.change(within(firstCard).getByLabelText('Duration (minutes)'), {
      target: { value: '90' },
    });
    fireEvent.change(
      within(firstCard).getByLabelText('Qualification slots (name:count, comma separated)'),
      { target: { value: 'Electrical:1, General:1' } },
    );
    fireEvent.click(within(firstCard).getByLabelText('Requires a maintenance bay'));
    fireEvent.click(within(firstCard).getByRole('button', { name: /Add part requirement/ }));
    fireEvent.change(within(firstCard).getByLabelText('Task 1 part 1'), {
      target: { value: 'p1' },
    });
    fireEvent.change(within(firstCard).getByLabelText('Quantity for task 1 part 1'), {
      target: { value: '2' },
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Add task' }));
    const secondCard = dialog.querySelectorAll('.task-draft-card')[1];
    fireEvent.change(within(secondCard).getByLabelText('Task title'), {
      target: { value: 'Second check' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create work order' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.method === 'POST' && item.url.endsWith('/work-orders'),
      );
      expect(call).toBeDefined();
      expect(JSON.parse(call.body)).toMatchObject({
        clientId: 'c1',
        aircraftId: 'a1',
        title: 'Inline job',
        priority: 'normal',
        tasks: [
          {
            title: 'Hydraulic check',
            durationMinutes: 90,
            bayRequired: true,
            qualificationRequirements: [
              { qualification: 'Electrical', count: 1 },
              { qualification: 'General', count: 1 },
            ],
            parts: [{ partId: 'p1', requiredQty: 2 }],
          },
          {
            title: 'Second check',
            durationMinutes: 60,
            bayRequired: false,
          },
        ],
      });
    });

    expect(await screen.findByText('Maintenance tasks')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Inline job' })).toBeInTheDocument();
    expect(screen.getByText('Hydraulic check')).toBeInTheDocument();
  });

  it('shows the work order total and loads more', async () => {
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

  it('blocks completing a work order until its tasks are closed', async () => {
    renderPage('/work-orders/wo1');

    expect(await screen.findByText('Maintenance tasks')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Complete work order' })).toBeDisabled();
    expect(screen.getByText(/1 task is still open/)).toBeInTheDocument();
  });

  it('keeps the search and status filter in the URL', async () => {
    renderPage('/work-orders?status=open');

    await screen.findByText('WO-0001');
    expect(
      calls.some((call) => call.url.includes('status=open') && call.url.includes('/work-orders?')),
    ).toBe(true);

    fireEvent.change(screen.getByPlaceholderText('Search by ID, title or description'), {
      target: { value: 'brake' },
    });

    await waitFor(() => {
      expect(
        calls.some(
          (call) =>
            call.url.includes('status=open') && call.url.includes('search=brake'),
        ),
      ).toBe(true);
    });
    expect(await screen.findByText(/Showing 1 of 201 work orders/)).toBeInTheDocument();
  });

  it('opens a task directly from its URL and returns to the work order', async () => {
    renderPage('/work-orders/wo1/tasks/t1');

    expect(await screen.findByText('Task information')).toBeInTheDocument();
    expect(screen.getByText('Initial assessment')).toBeInTheDocument();
    expect(await screen.findByText('Booking')).toBeInTheDocument();
    expect(screen.getByText(/This task is not booked yet/)).toBeInTheDocument();
    expect(screen.getByLabelText('Add prerequisite')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '← Back to tasks' }));
    expect(await screen.findByText('Maintenance tasks')).toBeInTheDocument();
  });
});
