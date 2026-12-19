import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import InventoryPage from '../src/features/inventory/InventoryPage.jsx';

const part = {
  id: 'p1',
  sku: 'P-205',
  name: 'Seal Kit B',
  storageLocation: 'Shelf B-01',
  onHandQty: 2,
  reservedQty: 0,
  availableQty: 2,
  reorderThreshold: 5,
  purchaseCostMinor: 100000,
  defaultBillingPriceMinor: 115000,
};

const demandRow = {
  workOrderId: 'wo1',
  workOrderCode: 'WO-1001',
  taskId: 't1',
  taskCode: 'T-02',
  taskTitle: 'Electrical inspection',
  partId: 'p1',
  sku: 'P-205',
  partName: 'Seal Kit B',
  requiredQty: 3,
  reservedQty: 0,
  issuedQty: 0,
  unresolvedQty: 3,
  availableQty: 2,
  onHandQty: 5,
  purchaseCostMinor: 100000,
  billingPriceMinor: 115000,
  shortage: true,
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
      if (target.includes('/parts/p1/receipts')) {
        return reply({ part, movement: {} });
      }
      if (target.includes('/inventory/issues')) {
        return reply({ part, task: {}, movement: {} });
      }
      if (target.includes('/parts')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ data: [part], meta: { count: 1, total: 401 } }),
        });
      }
      if (target.includes('/inventory/demand')) {
        return reply([demandRow]);
      }
      if (target.includes('/inventory/movements')) {
        return reply([]);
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
      <InventoryPage />
    </MemoryRouter>,
  );
}

describe('inventory transactions', () => {
  it('records a stock receipt using the stored part price and live order total', async () => {
    renderPage();

    expect(await screen.findByText('Seal Kit B')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Receive' }));

    expect(await screen.findByRole('heading', { name: 'Receive Seal Kit B' })).toBeInTheDocument();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('On hand after')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Unit purchase cost/i)).not.toBeInTheDocument();
    expect(within(dialog).getAllByText('PKR 1,000')).toHaveLength(2);

    fireEvent.change(screen.getByLabelText('Quantity received'), { target: { value: '4' } });
    expect(within(dialog).getByText('PKR 4,000')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Record receipt' }));

    await waitFor(() => {
      const call = calls.find((item) => item.url.includes('/parts/p1/receipts'));
      expect(call).toBeDefined();
      expect(call.method).toBe('POST');
      const body = JSON.parse(call.body);
      expect(body).toMatchObject({ quantity: 4 });
      expect(body.unitCostMinor).toBeUndefined();
    });
  });

  it('shows the catalog total and loads more parts', async () => {
    renderPage();

    await screen.findByText('Seal Kit B');
    expect(screen.getByText('1 of 401')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Load more parts \(400 remaining\)/ }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/parts?') && item.url.includes('limit=400'),
      );
      expect(call).toBeDefined();
    });
  });

  it('issues parts at the automatic 15% supply price', async () => {
    renderPage();

    fireEvent.click(screen.getByRole('tab', { name: 'Demand & Reservations' }));
    expect(await screen.findByText('WO-1001')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Issue' }));
    expect(await screen.findByRole('heading', { name: 'Issue parts' })).toBeInTheDocument();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('PKR 1,150')).toBeInTheDocument();
    expect(within(dialog).getByText('PKR 3,450')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Issue parts' }));

    await waitFor(() => {
      const call = calls.find((item) => item.url.includes('/inventory/issues'));
      expect(call).toBeDefined();
      expect(call.method).toBe('POST');
      expect(JSON.parse(call.body)).toMatchObject({
        partId: 'p1',
        taskId: 't1',
        workOrderId: 'wo1',
        quantity: 3,
      });
    });
  });

  it('creates a part with a purchase price and shows the derived supply price', async () => {
    renderPage();

    expect(await screen.findByText('Seal Kit B')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New part' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('SKU'), { target: { value: 'P-777' } });
    fireEvent.change(within(dialog).getByLabelText('Part name'), {
      target: { value: 'Brake Disc' },
    });
    fireEvent.change(within(dialog).getByLabelText('Purchase price per unit (PKR)'), {
      target: { value: '500' },
    });
    expect(within(dialog).getByText('PKR 575')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add part' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.endsWith('/parts') && item.method === 'POST',
      );
      expect(call).toBeDefined();
      const body = JSON.parse(call.body);
      expect(body).toMatchObject({
        sku: 'P-777',
        name: 'Brake Disc',
        purchaseCostMinor: 50000,
      });
      expect(body.defaultBillingPriceMinor).toBeUndefined();
    });
  });
});
