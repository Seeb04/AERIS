import { fireEvent, render, screen } from '@testing-library/react';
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

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url) => {
      const target = String(url);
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
        return reply(order);
      }
      if (target.endsWith('/work-orders')) {
        return reply([order]);
      }
      if (target.includes('/clients')) {
        return reply([{ id: 'c1', displayName: 'Northstar Aviation' }]);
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

  it('opens a task directly from its URL and returns to the work order', async () => {
    renderPage('/work-orders/wo1/tasks/t1');

    expect(await screen.findByText('Task information')).toBeInTheDocument();
    expect(screen.getByText('Initial assessment')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '← Back to tasks' }));
    expect(await screen.findByText('Maintenance tasks')).toBeInTheDocument();
  });
});
