import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const roleState = vi.hoisted(() => ({ role: 'manager' }));

vi.mock('../src/shared/auth.jsx', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useViewerRole: () => roleState.role };
});

import SchedulingPage from '../src/features/scheduling/SchedulingPage.jsx';

function localIso(daysFromToday, hour = 3) {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + daysFromToday);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}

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
      startAt: localIso(0, 3),
      endAt: localIso(0, 4),
      technicianIds: [{ id: 'r1', name: 'Ayesha Khan', code: 'TEC-01' }],
      bayId: { id: 'b1', name: 'Bay 1', code: 'BAY-01' },
      status: 'proposed',
    },
    {
      taskId: {
        id: 't4',
        code: 'T-04',
        title: 'Proposed task',
        status: 'pending',
        workOrderId: { id: 'wo1', code: 'WO-0001' },
      },
      startAt: localIso(1, 3),
      endAt: localIso(1, 4),
      technicianIds: [{ id: 'r1', name: 'Ayesha Khan', code: 'TEC-01' }],
      bayId: null,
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
        windowStart: localIso(1, 3),
        windowEnd: localIso(1, 5),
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

const completedWorkOrder = {
  id: 'wo9',
  code: 'WO-0009',
  title: 'Closed job',
  status: 'completed',
  taskCount: 0,
  aircraftId: { id: 'a1', registration: 'PK-ABC' },
};

const pendingTask = {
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
};

const proposedTask = {
  id: 't4',
  code: 'T-04',
  title: 'Proposed task',
  status: 'pending',
  durationMinutes: 60,
  windowStart: null,
  windowEnd: null,
  bayRequired: false,
  qualificationRequirements: [],
  workOrderId: { id: 'wo1', code: 'WO-0001', title: 'Routine inspection package' },
};

let calls;

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

beforeEach(() => {
  calls = [];
  roleState.role = 'manager';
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
      if (target.includes('/schedules/manual-assignments')) {
        return reply({
          id: 'manual-1',
          kind: 'manual',
          status: 'approved',
          assignments: [],
          unscheduled: [],
        });
      }
      if (target.includes('/schedules/schedule-1/assignments/t1')) {
        return reply({ ...proposed, status: 'approved' });
      }
      if (target.includes('/schedules/') && target.includes('/approve')) {
        return reply({ ...proposed, status: 'approved' });
      }
      if (target.includes('/schedules')) {
        return reply([proposed]);
      }
      if (target.includes('/tasks')) {
        return reply([pendingTask, proposedTask]);
      }
      if (target.includes('/resources/availability')) {
        if (target.includes('type=technician')) {
          return reply([
            {
              id: 'r1',
              code: 'TEC-01',
              name: 'Ayesha Khan',
              qualifications: ['General'],
              available: true,
              availabilityReason: 'Available',
            },
          ]);
        }
        return reply([
          {
            id: 'bay1',
            code: 'BAY-01',
            name: 'Bay 1',
            available: true,
            availabilityReason: 'Available',
          },
        ]);
      }
      if (target.includes('/work-orders')) {
        return reply([openWorkOrder, completedWorkOrder]);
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

    expect(screen.getByRole('tab', { name: 'Assign staff' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Proposals' }));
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
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/WO-0001/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/WO-0009/)).not.toBeInTheDocument();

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

    await screen.findByText(/Manual task/);
    expect(screen.getByRole('tab', { name: 'Assign staff' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('WO-0001')).toBeInTheDocument();
    expect(screen.getByText('Schedule calendar')).toBeInTheDocument();
    expect(screen.getByText(/T-01/)).toBeInTheDocument();
    expect(container.querySelector('.manual-palette')).not.toBeNull();
    expect(container.querySelectorAll('.scheduling-assign-layout > *')).toHaveLength(2);
    expect(container.querySelectorAll('.calendar-day')).toHaveLength(7);

    fireEvent.click(screen.getByRole('button', { name: '3 days' }));
    expect(container.querySelectorAll('.calendar-day')).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: '30 days' }));
    expect(container.querySelectorAll('.month-cell')).toHaveLength(30);
  });

  it('starts the calendar on the current date and can move between ranges', async () => {
    const { container } = renderPage();

    await screen.findByText(/Manual task/);
    const today = new Date();
    const labelFor = (value) =>
      value.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });

    expect(container.querySelector('.calendar-day .calendar-head')).toHaveTextContent(
      labelFor(today),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Previous 7 days' }));
    const previous = new Date(today);
    previous.setDate(previous.getDate() - 7);
    expect(container.querySelector('.calendar-day .calendar-head')).toHaveTextContent(
      labelFor(previous),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(container.querySelector('.calendar-day .calendar-head')).toHaveTextContent(
      labelFor(today),
    );
  });

  it('opens on a single day on phone-width viewports and steps one day at a time', async () => {
    vi.stubGlobal('matchMedia', (query) => ({
      matches: query === '(max-width: 640px)',
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }));
    const { container } = renderPage();
    await screen.findByText(/Manual task/);

    expect(screen.getByRole('button', { name: '1 day' })).toHaveClass('is-active');
    expect(container.querySelectorAll('.calendar-day')).toHaveLength(1);

    const today = new Date();
    const labelFor = (value) =>
      value.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
    expect(container.querySelector('.calendar-day .calendar-head')).toHaveTextContent(labelFor(today));

    fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    expect(container.querySelector('.calendar-day .calendar-head')).toHaveTextContent(labelFor(tomorrow));

    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(container.querySelector('.calendar-day .calendar-head')).toHaveTextContent(labelFor(today));
  });

  it('shows tasks held by a proposed schedule as locked instead of hiding them', async () => {
    const { container } = renderPage();

    await screen.findByText(/Manual task/);
    expect(container.querySelectorAll('.scheduling-assign-layout > *')).toHaveLength(2);
    const locked = container.querySelector('.manual-task-item.is-locked');
    expect(locked).not.toBeNull();
    expect(within(locked).getByText('T-04')).toBeInTheDocument();
    expect(within(locked).getByText('In proposal')).toBeInTheDocument();
    expect(within(locked).queryByRole('button', { name: /Schedule/ })).not.toBeInTheDocument();
  });

  it('opens a day agenda with assignments and times when a calendar day is clicked', async () => {
    const { container } = renderPage();

    await screen.findByText(/Manual task/);
    const days = container.querySelectorAll('.calendar-day');
    fireEvent.click(days[0]);

    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/WO-0001 · T-01/)).toBeInTheDocument();
    expect(within(dialog).getByText('Initial assessment')).toBeInTheDocument();
    expect(dialog.querySelector('.day-agenda-time')).toHaveTextContent('3:00 AM');
    expect(dialog.querySelector('.day-agenda-time')).toHaveTextContent('4:00 AM');
    expect(within(dialog).getByText(/Ayesha Khan.*Bay 1/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1));

    fireEvent.click(days[2]);
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('No bookings')).toBeInTheDocument();
  });

  it('opens a task detail popup from a calendar capsule', async () => {
    renderPage();

    await screen.findByText(/Manual task/);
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

    await screen.findByText(/Manual task/);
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

  it('schedules an unscheduled task manually after confirming', async () => {
    renderPage();

    expect(await screen.findByText('Manual task')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Schedule/ }));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('heading', { name: 'Confirm manual schedule' }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/Schedule WO-0001 \/ T-03/)).toBeInTheDocument();

    await waitFor(() => {
      expect(within(dialog).getByRole('checkbox', { name: /Ayesha Khan/ })).toBeChecked();
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm schedule' }));

    await waitFor(() => {
      const call = calls.find(
        (item) =>
          item.url.includes('/schedules/manual-assignments') && item.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(call.body)).toMatchObject({
        taskId: 't3',
        technicianIds: ['r1'],
        bayId: null,
      });
    });
    expect(await screen.findByText(/T-03 scheduled/)).toBeInTheDocument();
  });

  it('asks for confirmation before moving a dragged booking', async () => {
    const { container } = renderPage();

    await screen.findByText(/Manual task/);
    const capsule = container.querySelector('.capsule.is-draggable');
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
    fireEvent.dragOver(days[1], { dataTransfer });
    fireEvent.drop(days[1], { dataTransfer });

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Confirm reschedule' })).toBeInTheDocument();
    expect(within(dialog).getByText(/Move WO-0001 \/ T-01/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm move' }));

    await waitFor(() => {
      const call = calls.find(
        (item) =>
          item.url.includes('/schedules/schedule-1/assignments/t1') &&
          item.method === 'PATCH',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(call.body)).toHaveProperty('startAt');
      expect(JSON.parse(call.body)).toHaveProperty('endAt');
    });
    expect(await screen.findByText(/T-01 moved/)).toBeInTheDocument();
  });

  it('shows viewers the calendar and lists without any scheduling controls', async () => {
    roleState.role = 'viewer';
    const { container } = renderPage();
    await screen.findByText(/Manual task/);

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
    expect(await screen.findByText('SCH-DULE-1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Approved' }));
    expect(screen.queryByRole('button', { name: 'Request repair' })).not.toBeInTheDocument();
  });
});
