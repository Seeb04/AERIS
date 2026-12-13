import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SchedulingPage from '../src/features/scheduling/SchedulingPage.jsx';

const proposed = {
  id: 'schedule-1',
  kind: 'initial',
  status: 'proposed',
  version: 1,
  assignments: [
    {
      taskId: {
        id: 't1',
        code: 'T-01',
        title: 'Initial assessment',
        status: 'scheduled',
        workOrderId: { id: 'wo1', code: 'WO-0001' },
      },
      startAt: '2026-12-14T03:00:00.000Z',
      endAt: '2026-12-14T04:00:00.000Z',
      technicianIds: [{ id: 'r1', name: 'Ayesha Khan', code: 'TEC-01' }],
      bayId: { id: 'b1', name: 'Bay 1', code: 'BAY-01' },
      status: 'proposed',
    },
  ],
  unscheduled: [
    {
      taskId: {
        id: 't2',
        code: 'T-02',
        title: 'Electrical inspection',
        workOrderId: { id: 'wo1', code: 'WO-0001' },
        windowStart: '2026-12-15T03:00:00.000Z',
        windowEnd: '2026-12-15T05:00:00.000Z',
      },
      reason: 'No feasible slot',
      conflicts: ['Electrical: 0 of 1 available · booked by WO-0002'],
    },
  ],
  metrics: { runtimeMs: 12 },
  createdAt: '2026-12-12T10:00:00.000Z',
};

const openWorkOrder = {
  id: 'wo1',
  code: 'WO-0001',
  title: 'Routine inspection package',
  taskCount: 2,
  aircraftId: { id: 'a1', registration: 'PK-ABC' },
};

let calls;

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, method: options.method ?? 'GET', body: options.body });
      if (target.includes('/auth/csrf')) {
        return reply({ token: 'test-token' });
      }
      if (target.includes('/schedules/proposals')) {
        return reply(proposed);
      }
      if (target.includes('/schedules/') && target.includes('/approve')) {
        return reply({ ...proposed, status: 'approved' });
      }
      if (target.includes('/schedules')) {
        return reply([proposed]);
      }
      if (target.includes('/work-orders')) {
        return reply([openWorkOrder]);
      }
      return reply([]);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPage() {
  return render(
    <MemoryRouter>
      <SchedulingPage />
    </MemoryRouter>,
  );
}

describe('scheduling page', () => {
  it('lists proposals and approves one with its version', async () => {
    renderPage();

    expect(await screen.findByText('SCH-DULE-1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/schedules/schedule-1/approve') && item.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(call.body)).toMatchObject({ version: 1 });
    });
  });

  it('generates a proposal for the selected work order', async () => {
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Generate proposal' }));
    expect(await screen.findByRole('heading', { name: 'Generate proposal' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox'));
    const buttons = screen.getAllByRole('button', { name: 'Generate proposal' });
    fireEvent.click(buttons[buttons.length - 1]);

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/schedules/proposals') && item.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(call.body)).toMatchObject({ workOrderIds: ['wo1'] });
    });
  });

  it('renders the 3/7/30-day calendar from approved assignments', async () => {
    const { container } = renderPage();

    await screen.findByText('SCH-DULE-1');
    fireEvent.click(screen.getByRole('tab', { name: 'Calendar' }));

    expect(screen.getByText('Schedule calendar')).toBeInTheDocument();
    expect(screen.getByText(/T-01/)).toBeInTheDocument();
    expect(container.querySelectorAll('.calendar-day')).toHaveLength(7);

    fireEvent.click(screen.getByRole('button', { name: '3 days' }));
    expect(container.querySelectorAll('.calendar-day')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: '30 days' }));
    expect(container.querySelectorAll('.month-cell')).toHaveLength(30);
  });

  it('opens a task detail popup from a calendar capsule', async () => {
    renderPage();

    await screen.findByText('SCH-DULE-1');
    fireEvent.click(screen.getByRole('tab', { name: 'Calendar' }));
    fireEvent.click(screen.getByRole('button', { name: /T-01/ }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Proposal')).toBeInTheDocument();
    expect(within(dialog).getByText('Ayesha Khan')).toBeInTheDocument();
    expect(within(dialog).getByText('Bay 1')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Open work order' })).toHaveAttribute(
      'href',
      '/work-orders/wo1',
    );
  });

  it('opens a separate conflict detail popup from the conflict indicator and list', async () => {
    renderPage();

    await screen.findByText('SCH-DULE-1');
    fireEvent.click(screen.getByRole('tab', { name: 'Calendar' }));
    fireEvent.click(
      screen.getByRole('button', {
        name: /Electrical: 0 of 1 available · booked by WO-0002/,
      }),
    );

    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('T-02 · conflict details')).toBeInTheDocument();
    expect(within(dialog).getByText('No feasible slot')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Electrical: 0 of 1 available · booked by WO-0002'),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1));

    fireEvent.click(screen.getByRole('tab', { name: 'Conflicts' }));
    fireEvent.click(screen.getByRole('button', { name: 'Conflict details' }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('T-02 · conflict details')).toBeInTheDocument();
  });
});
