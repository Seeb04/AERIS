import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import QueuePage from '../src/features/queue/QueuePage.jsx';

const proposedSchedule = {
  id: 'sched-123456',
  kind: 'initial',
  status: 'proposed',
  assignments: [{ taskId: { id: 't1' } }],
  unscheduled: [],
  metrics: { runtimeMs: 12 },
  createdAt: '2026-12-19T10:00:00Z',
};

const lowPart = {
  id: 'p1',
  sku: 'AER-P0011',
  name: 'Seal Kit',
  onHandQty: 1,
  reservedQty: 0,
  availableQty: 1,
  reorderThreshold: 2,
  purchaseCostMinor: 50000,
};

const draftInvoice = {
  id: 'i1',
  invoiceNumber: 'INV-0005',
  status: 'draft',
  totalMinor: 2913500,
  currency: 'PKR',
  dueDate: '2026-12-27T00:00:00Z',
  clientId: { displayName: 'Northstar Aviation' },
  workOrderId: { id: 'wo1', code: 'WO-0021' },
};

const pendingTask = {
  id: 't9',
  code: 'T-02',
  title: 'Hydraulic service',
  durationMinutes: 120,
  bayRequired: true,
  workOrderId: { id: 'wo1', code: 'WO-0001' },
  qualificationRequirements: [{ qualification: 'Electrical', count: 1 }],
};

const completedOrder = {
  id: 'wo8',
  code: 'WO-0026',
  title: 'Oil change',
  status: 'completed',
  aircraftId: { registration: 'AP-D02' },
  clientId: { displayName: 'Indus Air Charter' },
  taskCount: 1,
  completedTaskCount: 1,
};

const payment = {
  id: 'pay1',
  invoiceId: { id: 'i2', invoiceNumber: 'INV-0006' },
  amountMinor: 5279500,
  currency: 'PKR',
  method: 'bank_transfer',
  receivedAt: '2026-12-19T08:00:00Z',
  reference: 'TRX-1',
};

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url) => {
      const target = String(url);
      if (target.includes('/schedules?status=proposed')) {
        return reply([proposedSchedule]);
      }
      if (target.includes('/schedules')) {
        return reply([]);
      }
      if (target.includes('/parts') && target.includes('condition=out')) {
        return reply([]);
      }
      if (target.includes('/parts')) {
        return reply([lowPart]);
      }
      if (target.includes('/invoices')) {
        return reply([draftInvoice]);
      }
      if (target.includes('/tasks')) {
        return reply([pendingTask]);
      }
      if (target.includes('/work-orders')) {
        return reply([completedOrder]);
      }
      if (target.includes('/payments')) {
        return reply([payment]);
      }
      return reply([]);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('queue page', () => {
  it('groups actionable work and shows the selected item context', async () => {
    render(
      <MemoryRouter>
        <QueuePage />
      </MemoryRouter>,
    );

    expect((await screen.findAllByText('Approvals waiting')).length).toBeGreaterThan(0);
    expect(screen.getByText('Parts to receive')).toBeInTheDocument();
    expect(screen.getByText('Invoices to issue')).toBeInTheDocument();
    expect(screen.getByText('Unscheduled tasks')).toBeInTheDocument();
    expect(screen.getByText('Work orders to invoice')).toBeInTheDocument();
    expect(screen.getByText('Recently closed')).toBeInTheDocument();

    expect(screen.getAllByText(/Review schedule/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Issue INV-0005/)).toBeInTheDocument();
    expect(screen.getByText(/Schedule WO-0001 \/ T-02/)).toBeInTheDocument();
    expect(screen.getByText(/WO-0026 is complete/)).toBeInTheDocument();

    fireEvent.click(screen.getByText(/Issue INV-0005/));
    expect(screen.getAllByText('INV-0005').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Northstar Aviation').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Issue' })[0]).toHaveAttribute(
      'href',
      '/finance',
    );
  });
});
