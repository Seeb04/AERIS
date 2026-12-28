import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import DashboardPage from '../src/features/dashboard/DashboardPage.jsx';
import { facilityDayKey } from '../src/shared/time.js';

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

let calls;

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url) => {
      const target = String(url);
      calls.push(target);
      if (target.includes('/reports/dashboard')) {
        return reply({
          cards: { openWorkOrders: 4, pendingTasks: 3, activeSchedules: 2, lowStockParts: 1 },
          finance: { invoiced: 5100000, received: 2000000, outstanding: 3100000, overdue: 0 },
        });
      }
      if (target.includes('/inventory/demand')) {
        return reply([
          {
            workOrderCode: 'WO-1001',
            taskCode: 'T-02',
            sku: 'P-205',
            unresolvedQty: 3,
            availableQty: 1,
            shortage: true,
          },
        ]);
      }
      if (target.includes('/schedules')) {
        return reply([
          {
            id: 's1',
            status: 'approved',
            assignments: [
              {
                taskId: {
                  id: 't0',
                  code: 'T-00',
                  title: 'Old completed inspection',
                  status: 'completed',
                  workOrderId: 'wo1',
                },
                status: 'approved',
                startAt: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
                endAt: new Date(Date.now() - 47 * 3600 * 1000).toISOString(),
              },
              {
                taskId: {
                  id: 't1',
                  code: 'T-01',
                  title: 'Electrical inspection',
                  status: 'scheduled',
                  workOrderId: 'wo1',
                },
                status: 'approved',
                startAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
                endAt: new Date(Date.now() + 25 * 3600 * 1000).toISOString(),
              },
            ],
            unscheduled: [{ taskId: { code: 'T-03' }, reason: 'No feasible slot' }],
          },
        ]);
      }
      if (target.includes('/work-orders')) {
        return reply([
          {
            id: 'wo1',
            code: 'WO-1001',
            title: 'Routine inspection package',
            status: 'scheduled',
            taskCount: 3,
            completedTaskCount: 1,
            aircraftId: { registration: 'PK-ABC' },
            clientId: { displayName: 'Northstar Aviation' },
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

describe('dashboard', () => {
  it('renders live operational cards, finance and attention items', async () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('WO-1001')).toBeInTheDocument();
    expect(screen.getByText('Electrical inspection')).toBeInTheDocument();
    expect(screen.queryByText('Old completed inspection')).not.toBeInTheDocument();
    expect(screen.getByText('Open work orders')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getAllByText('PKR 31,000').length).toBeGreaterThan(0);
    expect(screen.getByText(/P-205 shortage/)).toBeInTheDocument();
    expect(screen.getByText(/T-03 has no feasible slot/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View schedule' })).toHaveAttribute(
      'href',
      '/scheduling',
    );
    expect(screen.getByRole('link', { name: /Open scheduling/ })).toHaveAttribute(
      'href',
      '/scheduling',
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'View chart' })[0]);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Operational chart')).toBeInTheDocument();
  });

  it('filters technician load by a custom date range', async () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    await screen.findByText('WO-1001');

    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    fireEvent.change(await screen.findByLabelText('From date'), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(await screen.findByLabelText('To date'), {
      target: { value: '2026-12-15' },
    });

    const workload = calls
      .filter((url) => url.includes('/reports/workload'))
      .map((url) => new URL(url, 'http://localhost'))
      .at(-1);
    expect(workload.searchParams.get('from')).toBe('2026-12-01T00:00:00+05:00');
    expect(facilityDayKey(workload.searchParams.get('from'))).toBe('2026-12-01');
    expect(facilityDayKey(workload.searchParams.get('to'))).toBe('2026-12-15');
    expect(workload.searchParams.get('to')).toBe('2026-12-15T18:59:59.999Z');
  });
});
