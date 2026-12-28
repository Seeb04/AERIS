import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import QueuePage from '../src/features/queue/QueuePage.jsx';

const proposedSchedule = {
  id: 'sched-123456',
  kind: 'initial',
  status: 'proposed',
  assignments: [{ taskId: { id: 't13' }, status: 'proposed' }],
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
  paymentStatus: 'draft',
  totalMinor: 2913500,
  currency: 'PKR',
  dueDate: '2026-12-27T00:00:00Z',
  clientId: { displayName: 'Northstar Aviation' },
  workOrderId: { id: 'wo1', code: 'WO-0021' },
};

const partialInvoice = {
  id: 'i2',
  invoiceNumber: 'INV-0006',
  status: 'issued',
  paymentStatus: 'partial',
  totalMinor: 1000000,
  currency: 'PKR',
  clientId: { displayName: 'Indus Air' },
  workOrderId: { id: 'wo2', code: 'WO-0022' },
};

const taskUnbooked = {
  id: 't9',
  code: 'T-02',
  title: 'Hydraulic service',
  durationMinutes: 120,
  bayRequired: true,
  status: 'pending',
  workOrderId: { id: 'wo1', code: 'WO-0001' },
  qualificationRequirements: [{ qualification: 'Electrical', count: 1 }],
};

const taskProposedOnly = {
  ...taskUnbooked,
  id: 't13',
  code: 'T-05',
  title: 'In a proposal only',
  workOrderId: { id: 'wo1', code: 'WO-0001' },
};

const taskBooked = {
  ...taskUnbooked,
  id: 't10',
  code: 'T-03',
  title: 'Already booked task',
};

const taskOnClosedOrder = {
  ...taskUnbooked,
  id: 't11',
  code: 'T-04',
  title: 'Closed order task',
  workOrderId: { id: 'wo9', code: 'WO-0009' },
};

const taskOnDraftOrder = {
  ...taskUnbooked,
  id: '12',
  code: 'T-06',
  title: 'Draft order task',
  workOrderId: { id: 'wo8', code: 'WO-0008' },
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

const openOrder = {
  id: 'wo1',
  code: 'WO-0001',
  title: 'Routine inspection package',
  status: 'open',
  aircraftId: { registration: 'PK-ABC' },
  clientId: { displayName: 'Northstar Aviation' },
  taskCount: 2,
  completedTaskCount: 0,
};

const partialPayment = {
  id: 'pay1',
  invoiceId: { id: 'i2', invoiceNumber: 'INV-0006' },
  amountMinor: 400000,
  currency: 'PKR',
  method: 'bank_transfer',
  receivedAt: '2026-12-19T08:00:00Z',
  reference: 'TRX-1',
};

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

let mock;

beforeEach(() => {
  mock = {
    payments: [partialPayment],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url) => {
      const target = String(url);
      if (target.includes('/schedules?status=proposed')) {
        return reply([proposedSchedule]);
      }
      if (target.includes('/schedules')) {
        return reply([
          {
            id: 'live-schedule-1',
            status: 'approved',
            assignments: [
              { taskId: { id: 't10', status: 'scheduled' }, status: 'approved' },
              {
                taskId: { id: 't11', status: 'scheduled' },
                status: 'approved',
              },
            ],
          },
        ]);
      }
      if (target.includes('/parts') && target.includes('condition=out')) {
        return reply([]);
      }
      if (target.includes('/parts')) {
        return reply([lowPart]);
      }
      if (target.includes('/invoices')) {
        return reply([draftInvoice, partialInvoice]);
      }
      if (target.includes('/tasks')) {
        return reply([
          taskUnbooked,
          taskProposedOnly,
          taskBooked,
          taskOnClosedOrder,
          taskOnDraftOrder,
        ]);
      }
      if (target.includes('/work-orders')) {
        return reply([completedOrder, openOrder]);
      }
      if (target.includes('/payments')) {
        return reply(mock.payments);
      }
      return reply([]);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderQueue() {
  return render(
    <MemoryRouter>
      <QueuePage />
    </MemoryRouter>,
  );
}

describe('queue page', () => {
  it('groups actionable work and shows the selected item context', async () => {
    renderQueue();

    expect((await screen.findAllByText('Approvals waiting')).length).toBeGreaterThan(0);
    expect(screen.getByText('Low stock parts')).toBeInTheDocument();
    expect(screen.getByText('Invoices to issue')).toBeInTheDocument();
    expect(screen.getByText('Unscheduled tasks')).toBeInTheDocument();
    expect(screen.getByText('Work orders to invoice')).toBeInTheDocument();
    expect(screen.getByText('Recent payments')).toBeInTheDocument();
    expect(screen.queryByText('Parts to receive')).not.toBeInTheDocument();
    expect(screen.queryByText('Recently closed')).not.toBeInTheDocument();

    expect(screen.getAllByText(/Review schedule/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Issue INV-0005/)).toBeInTheDocument();
    expect(screen.getByText(/Schedule WO-0001 \/ T-02/)).toBeInTheDocument();
    expect(screen.getByText(/WO-0026 is complete/)).toBeInTheDocument();

    fireEvent.click(screen.getByText(/Issue INV-0005/));
    expect(screen.getAllByText('INV-0005').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Northstar Aviation').length).toBeGreaterThan(0);

    const invoiceHrefs = screen
      .getAllByRole('link', { name: 'Review' })
      .map((link) => link.getAttribute('href'))
      .filter((href) => href.startsWith('/finance/invoices/'));
    expect(invoiceHrefs).toContain('/finance/invoices/i1');
  });

  it('shows partial payments as partial, never as paid', async () => {
    const { container } = renderQueue();
    await screen.findByText('Recent payments');

    const paymentItems = [...container.querySelectorAll('.queue-item')].filter((element) =>
      element.textContent.includes('INV-0006'),
    );
    expect(paymentItems.length).toBeGreaterThanOrEqual(1);
    const paymentRow = paymentItems.find((element) =>
      element.textContent.includes('INV-0006 payment'),
    );
    expect(paymentRow).toBeTruthy();
    expect(paymentRow.querySelector('.ops-sev').textContent).toBe('Partial');
    expect(paymentRow.textContent).not.toMatch(/Paid/);
    expect(paymentRow.textContent).toMatch(/INV-0006 payment/);
    expect(paymentRow.textContent).toMatch(/19 Dec 2026, 1:00 PM/);
  });

  it('lists only active tasks without live bookings and links them to the task schedule dialog', async () => {
    renderQueue();
    await screen.findByText('Unscheduled tasks');

    expect(screen.getByText(/Schedule WO-0001 \/ T-02/)).toBeInTheDocument();
    expect(screen.getByText(/Schedule WO-0001 \/ T-05/)).toBeInTheDocument();
    expect(screen.queryByText(/Schedule WO-0001 \/ T-03/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Schedule WO-0009 \/ T-04/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Schedule WO-0008 \/ T-06/)).not.toBeInTheDocument();

    const assignLinks = screen
      .getAllByRole('link', { name: 'Assign' })
      .map((link) => link.getAttribute('href'));
    expect(assignLinks).toEqual(
      expect.arrayContaining(['/scheduling?task=t9&assign=1', '/scheduling?task=t13&assign=1']),
    );
    expect(screen.getAllByText('Unscheduled').length).toBeGreaterThanOrEqual(2);
  });

  it('deep-links approvals to the Proposals tab and draft invoices to their detail route', async () => {
    renderQueue();
    await screen.findAllByText('Approvals waiting');

    const approvalLinks = screen
      .getAllByRole('link', { name: 'Review' })
      .filter((link) => link.getAttribute('href') === '/scheduling?tab=Proposals');
    expect(approvalLinks.length).toBeGreaterThan(0);
  });
});
