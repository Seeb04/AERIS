import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
        return reply([part]);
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
  it('records a stock receipt through the API', async () => {
    renderPage();

    expect(await screen.findByText('Seal Kit B')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Receive' }));

    expect(await screen.findByRole('heading', { name: 'Receive Seal Kit B' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Quantity received'), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record receipt' }));

    await waitFor(() => {
      const call = calls.find((item) => item.url.includes('/parts/p1/receipts'));
      expect(call).toBeDefined();
      expect(call.method).toBe('POST');
      expect(JSON.parse(call.body)).toMatchObject({ quantity: 4 });
    });
  });

  it('issues parts against demand from the API', async () => {
    renderPage();

    fireEvent.click(screen.getByRole('tab', { name: 'Demand & Reservations' }));
    expect(await screen.findByText('WO-1001')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Issue' }));
    expect(await screen.findByRole('heading', { name: 'Issue parts' })).toBeInTheDocument();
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
});
