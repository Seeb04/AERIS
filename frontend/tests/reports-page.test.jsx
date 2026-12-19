import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ReportsPage from '../src/features/reports/ReportsPage.jsx';

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((url) => {
      const target = String(url);
      if (target.includes('/reports/dashboard')) {
        return reply({
          cards: { openWorkOrders: 3, pendingTasks: 2, activeSchedules: 1, lowStockParts: 1 },
          finance: { invoiced: 1000000, received: 600000, outstanding: 400000, overdue: 0 },
        });
      }
      if (target.includes('/reports/maintenance')) {
        return reply({
          workOrders: [{ status: 'open', count: 2 }],
          tasks: [{ status: 'pending', count: 2 }],
          history: [
            {
              id: 'wo2',
              code: 'WO-0002',
              title: 'Avionics upgrade',
              status: 'completed',
              aircraftRegistration: 'PK-ABC',
              clientName: 'Northstar Aviation',
              invoice: { id: 'i1', invoiceNumber: 'INV-0001', status: 'issued', totalMinor: 1000000 },
            },
            {
              id: 'wo3',
              code: 'WO-0003',
              title: 'Draft job',
              status: 'completed',
              aircraftRegistration: 'PK-DEF',
              clientName: 'Skyline Air',
              invoice: { id: 'i2', invoiceNumber: 'INV-0002', status: 'draft', totalMinor: 300000 },
            },
            {
              id: 'wo1',
              code: 'WO-0001',
              title: 'Open inspection',
              status: 'open',
              aircraftRegistration: 'PK-ABC',
              clientName: 'Northstar Aviation',
              invoice: null,
            },
          ],
        });
      }
      if (target.includes('/reports/inventory')) {
        return reply({
          period: { from: null, to: '2026-12-12T00:00:00.000Z' },
          consumption: [{ sku: 'P-205', name: 'Seal Kit B', quantity: 3 }],
          movements: [{ type: 'issue', quantity: 3 }],
          lowStock: [{ sku: 'P-205', name: 'Seal Kit B', onHandQty: 2, reorderThreshold: 5 }],
          historicalStock: [
            {
              partId: 'p1',
              sku: 'P-205',
              name: 'Seal Kit B',
              onHandAtEnd: 2,
              reservedAtEnd: 0,
              lastMovementAt: '2026-12-12T10:00:00.000Z',
            },
          ],
        });
      }
      if (target.includes('/reports/finance')) {
        return reply({
          totals: { invoiced: 1000000, received: 600000, outstanding: 400000 },
          byClient: [
            {
              clientId: 'c1',
              clientName: 'Northstar Aviation',
              invoicedMinor: 1000000,
              paidMinor: 600000,
              outstandingMinor: 400000,
            },
          ],
          invoices: [
            {
              id: 'i1',
              invoiceNumber: 'INV-0001',
              clientName: 'Northstar Aviation',
              workOrderCode: 'WO-0002',
              totalMinor: 1000000,
              outstandingMinor: 400000,
            },
          ],
        });
      }
      if (target.includes('/reports/workload')) {
        return reply({
          rows: [{ technicianId: 't1', name: 'Ayesha Khan', code: 'TEC-01', minutes: 120, hours: 2 }],
        });
      }
      return reply(null);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPage() {
  return render(
    <MemoryRouter>
      <ReportsPage />
    </MemoryRouter>,
  );
}

describe('reports page', () => {
  it('shows finance totals by client', async () => {
    renderPage();

    expect((await screen.findAllByText('Northstar Aviation')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('PKR 4,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('PKR 10,000').length).toBeGreaterThan(0);
    const pdf = screen.getByRole('link', { name: 'PDF' });
    expect(pdf).toHaveAttribute('href', '/api/v1/invoices/i1/pdf');
  });

  it('switches to inventory consumption', async () => {
    renderPage();

    await screen.findAllByText('Northstar Aviation');
    fireEvent.click(screen.getByRole('button', { name: 'Inventory' }));

    expect((await screen.findAllByText('Seal Kit B')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('P-205').length).toBeGreaterThan(0);
    expect(screen.getByText('Historical stock at period end')).toBeInTheDocument();
    expect(screen.getByText('On hand then')).toBeInTheDocument();
  });

  it('shows technician workload', async () => {
    renderPage();

    await screen.findAllByText('Northstar Aviation');
    fireEvent.click(screen.getByRole('button', { name: 'Resource Workload' }));

    expect(await screen.findByText('Ayesha Khan')).toBeInTheDocument();
    expect(screen.getAllByText('TEC-01').length).toBeGreaterThan(0);
  });
});

describe('reports filters and maintenance history', () => {
  it('shows invoice state and download actions on maintenance history', async () => {
    renderPage();

    await screen.findAllByText('Northstar Aviation');
    fireEvent.click(screen.getByRole('button', { name: 'Maintenance' }));

    expect(await screen.findByText('Maintenance history')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'WO-0002' })).toHaveAttribute(
      'href',
      '/work-orders/wo2',
    );
    expect(screen.getByText('INV-0001 · issued')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download PDF' })).toHaveAttribute(
      'href',
      '/api/v1/invoices/i1/pdf',
    );
    expect(screen.getByText('INV-0002 · draft')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review in Finance' })).toHaveAttribute(
      'href',
      '/finance',
    );
    expect(screen.getAllByText('Not invoiced').length).toBeGreaterThan(0);
  });

  it('applies a date range to maintenance and workload reports', async () => {
    renderPage();

    await screen.findAllByText('Northstar Aviation');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-31' } });

    const urls = global.fetch.mock.calls.map(([url]) => String(url));
    expect(
      urls.some(
        (url) => url.includes('/reports/maintenance') && url.includes('from=2026-12-01'),
      ),
    ).toBe(true);
    expect(
      urls.some((url) => url.includes('/reports/workload') && url.includes('to=2026-12-31')),
    ).toBe(true);
    expect(
      urls.some(
        (url) => url.includes('/reports/inventory') && url.includes('from=2026-12-01'),
      ),
    ).toBe(true);
  });

  it('can hide and show the focused chart', async () => {
    renderPage();

    await screen.findAllByText('Northstar Aviation');
    fireEvent.click(screen.getByRole('button', { name: 'Hide chart' }));
    expect(screen.getByText('Chart hidden')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show chart' }));
    expect(screen.queryByText('Chart hidden')).not.toBeInTheDocument();
  });

  it('applies the record search to the inventory tables', async () => {
    renderPage();

    await screen.findAllByText('Northstar Aviation');
    fireEvent.click(screen.getByRole('button', { name: 'Inventory' }));
    expect((await screen.findAllByText('Seal Kit B')).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByPlaceholderText('Search source records'), {
      target: { value: 'zzz-no-match' },
    });
    expect(screen.queryByText('Seal Kit B')).not.toBeInTheDocument();
    expect(screen.getByText('No parts issued yet')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Search source records'), {
      target: { value: 'P-205' },
    });
    expect((await screen.findAllByText('Seal Kit B')).length).toBeGreaterThan(0);
  });
});
