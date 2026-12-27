import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const roleState = vi.hoisted(() => ({ role: 'manager' }));

vi.mock('../src/shared/auth.jsx', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useViewerRole: () => roleState.role };
});

import FinancePage from '../src/features/finance/FinancePage.jsx';

const issuedInvoice = {
  id: 'i1',
  invoiceNumber: 'INV-0001',
  status: 'issued',
  paymentStatus: 'partially_paid',
  currency: 'PKR',
  totalMinor: 2200000,
  paidMinor: 1000000,
  outstandingMinor: 1200000,
  dueDate: '2026-12-28T00:00:00.000Z',
  clientId: { id: 'c1', displayName: 'Northstar Aviation' },
  workOrderId: { id: 'wo2', code: 'WO-0002', title: 'Avionics upgrade' },
  lines: [
    {
      lineType: 'labor',
      description: 'Inspection labor',
      quantity: 2,
      unitRateMinor: 500000,
      lineTotalMinor: 1000000,
    },
  ],
};

const draftInvoice = {
  ...issuedInvoice,
  id: 'i2',
  invoiceNumber: 'INV-0002',
  status: 'draft',
  paymentStatus: 'draft',
  paidMinor: 0,
  outstandingMinor: 2200000,
};

let calls;
let invoices;

const paymentRows = [
  {
    id: 'p1',
    invoiceId: { id: 'i1', invoiceNumber: 'INV-0001' },
    amountMinor: 1000000,
    currency: 'PKR',
    method: 'bank_transfer',
    receivedAt: '2026-12-20T00:00:00.000Z',
    reference: 'TX-1',
  },
];

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

beforeEach(() => {
  calls = [];
  roleState.role = 'manager';
  invoices = [issuedInvoice];
  vi.stubGlobal(
    'fetch',
    vi.fn((url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, method: options.method ?? 'GET', body: options.body });
      if (target.includes('/auth/csrf')) {
        return reply({ token: 'test-token' });
      }
      if (target.includes('/invoices/line-suggestions')) {
        return reply([
          {
            lineType: 'parts',
            description: 'Hydraulic Filter (P-118)',
            quantity: 2,
            unitRateMinor: 1200000,
            lineTotalMinor: 2400000,
          },
        ]);
      }
      if (target.includes('/invoices/') && target.includes('/payments')) {
        return reply({ invoice: issuedInvoice, payment: { id: 'p1' } });
      }
      if (target.includes('/invoices/') && target.includes('/issue')) {
        return reply({ ...draftInvoice, status: 'issued' });
      }
      if (target.includes('/invoices')) {
        return reply(invoices);
      }
      if (target.includes('/payments')) {
        return reply(paymentRows);
      }
      if (target.includes('/work-orders')) {
        return reply([{ id: 'wo2', code: 'WO-0002', title: 'Avionics upgrade' }]);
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
      <FinancePage />
    </MemoryRouter>,
  );
}

function renderInvoice(invoiceId) {
  return render(
    <MemoryRouter initialEntries={[`/finance/invoices/${invoiceId}`]}>
      <Routes>
        <Route path="/finance" element={<FinancePage />} />
        <Route path="/finance/invoices/:invoiceId" element={<FinancePage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('finance page', () => {
  it('derives counters and records a payment through the API', async () => {
    renderPage();

    expect(await screen.findByText('INV-0001')).toBeInTheDocument();
    expect(screen.getAllByText('PKR 12,000').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'PDF' })).toHaveAttribute(
      'href',
      '/api/v1/invoices/i1/pdf',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Payment' }));
    expect(await screen.findByRole('heading', { name: 'Record payment' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/invoices/i1/payments') && item.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(call.body)).toMatchObject({ amountMinor: 1200000 });
    });
  });

  it('filters the register with the draft counter', async () => {
    invoices = [issuedInvoice, draftInvoice];
    renderPage();

    expect(await screen.findByText('INV-0001')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Draft/ }));

    expect(screen.queryByText('INV-0001')).not.toBeInTheDocument();
    expect(screen.getByText('INV-0002')).toBeInTheDocument();
  });

  it('issues a draft invoice from the register', async () => {
    invoices = [draftInvoice];
    renderPage();

    expect(await screen.findByText('INV-0002')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Issue' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/invoices/i2/issue') && item.method === 'POST',
      );
      expect(call).toBeDefined();
    });
  });

  it('prepopulates draft parts lines from recorded issues', async () => {
    invoices = [];
    renderPage();

    await screen.findByText('New invoice');
    fireEvent.click(screen.getByRole('button', { name: 'New invoice' }));
    fireEvent.change(screen.getByLabelText('Completed work order'), {
      target: { value: 'wo2' },
    });

    expect(
      await screen.findByDisplayValue('Hydraulic Filter (P-118)'),
    ).toBeInTheDocument();
  });

  it('loads a routed invoice with lines, totals and payment history', async () => {
    renderInvoice('i1');

    expect(await screen.findByRole('heading', { name: 'INV-0001' })).toBeInTheDocument();
    expect(screen.getByText('Inspection labor')).toBeInTheDocument();
    expect(screen.getByText('Payment history')).toBeInTheDocument();
    expect(screen.getByText('bank transfer')).toBeInTheDocument();
    expect(screen.getByText('TX-1')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download PDF' })).toHaveAttribute(
      'href',
      '/api/v1/invoices/i1/pdf',
    );
  });

  it('records a payment from the routed invoice detail', async () => {
    renderInvoice('i1');

    await screen.findByRole('heading', { name: 'INV-0001' });
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record payment' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/invoices/i1/payments') && item.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(call.body)).toMatchObject({ amountMinor: 1200000 });
    });
  });

  it('navigates from the invoice register into the routed detail', async () => {
    render(
      <MemoryRouter initialEntries={['/finance']}>
        <Routes>
          <Route path="/finance" element={<FinancePage />} />
          <Route path="/finance/invoices/:invoiceId" element={<FinancePage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('link', { name: 'INV-0001' }));
    expect(await screen.findByRole('heading', { name: 'INV-0001' })).toBeInTheDocument();
    expect(screen.getByText('Inspection labor')).toBeInTheDocument();
  });

  it('shows viewers invoices and payments with no finance write actions', async () => {
    roleState.role = 'viewer';
    invoices = [issuedInvoice, draftInvoice];
    renderPage();

    expect(await screen.findByText('INV-0002')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New invoice' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Issue' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Payment' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'PDF' }).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: 'Payments' }));
    expect(await screen.findByText('bank transfer')).toBeInTheDocument();
  });

  it('keeps invoice details readable for viewers without issue or payment controls', async () => {
    roleState.role = 'viewer';
    invoices = [issuedInvoice, draftInvoice];
    renderInvoice('i1');

    expect(await screen.findByRole('heading', { name: 'INV-0001' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download PDF' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Issue invoice' })).not.toBeInTheDocument();
  });

  it('hides the issue action on a draft invoice detail for viewers', async () => {
    roleState.role = 'viewer';
    invoices = [issuedInvoice, draftInvoice];
    renderInvoice('i2');

    expect(await screen.findByRole('heading', { name: 'INV-0002' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Issue invoice' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeInTheDocument();
  });
});
