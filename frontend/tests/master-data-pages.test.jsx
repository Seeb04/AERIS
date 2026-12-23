import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ClientsPage from '../src/features/clients/ClientsPage.jsx';
import InventoryPage from '../src/features/inventory/InventoryPage.jsx';
import ResourcesPage from '../src/features/resources/ResourcesPage.jsx';

function reply(data) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: async () => ({ data }),
  });
}

let calls;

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
      if (target.includes('/reference/activity-categories')) {
        return reply([{ id: 'cat1', name: 'Inspection', qualification: 'General' }]);
      }
      if (target.includes('/tasks')) {
        return reply([
          {
            id: 'task1',
            code: 'T-01',
            title: 'Inspection',
            workOrderId: { code: 'WO-0001', title: 'Job' },
          },
        ]);
      }
      if (target.includes('/schedules/manual-proposals')) {
        return reply({ id: 's1', kind: 'manual', status: 'proposed' });
      }
      if (target.includes('/clients/c1/archive')) {
        return reply({ id: 'c1', isArchived: true });
      }
      if (target.includes('/aircraft/a1/archive')) {
        return reply({ id: 'a1', isArchived: true });
      }
      if (target.includes('/work-orders')) {
        return reply([
          {
            id: 'wo1',
            code: 'WO-0001',
            title: 'Routine inspection',
            status: 'in_progress',
            taskCount: 2,
            completedTaskCount: 1,
            aircraftId: { id: 'a1', registration: 'PK-ABC' },
            clientId: { id: 'c1', displayName: 'Northstar Aviation' },
          },
        ]);
      }
      if (target.includes('/clients')) {
        return reply([
          {
            id: 'c1',
            type: 'organization',
            displayName: 'Northstar Aviation',
            organizationName: 'Northstar Aviation Ltd',
            contactName: 'Ops Desk',
            email: 'ops@northstar.test',
            phone: null,
            isArchived: false,
          },
        ]);
      }
      if (target.includes('/aircraft')) {
        return reply([
          {
            id: 'a1',
            registration: 'PK-ABC',
            manufacturer: 'ATR',
            model: 'ATR 72-600',
            serialNumber: 'ATR-001',
            clientId: { id: 'c1', displayName: 'Northstar Aviation' },
            isArchived: false,
          },
        ]);
      }
      if (target.includes('/bookings')) {
        return reply({
          id: 'r1',
          type: 'technician',
          code: 'TEC-01',
          name: 'Ayesha Khan',
          bookings: [
            {
              taskCode: 'T-01',
              taskTitle: 'Inspection',
              workOrderCode: 'WO-1001',
              startAt: '2026-12-14T03:00:00.000Z',
              endAt: '2026-12-14T04:00:00.000Z',
            },
          ],
        });
      }
      if (target.includes('/resources/availability')) {        return reply([
          {
            id: 'r1',
            type: 'technician',
            code: 'TEC-01',
            name: 'Ayesha Khan',
            qualifications: ['Electrical', 'General'],
            workingHours: [],
            available: true,
            availabilityReason: 'Available',
            bookedBy: [],
          },
          {
            id: 'r2',
            type: 'bay',
            code: 'BAY-01',
            name: 'Bay 1',
            location: 'Hangar A',
            available: true,
            availabilityReason: 'Available',
            bookedBy: [],
          },
        ]);
      }
      if (target.endsWith('/resources/r1')) {
        return reply({
          id: 'r1',
          type: 'technician',
          code: 'TEC-01',
          name: 'Ayesha Khan',
          qualifications: ['Electrical', 'General'],
          workingHours: [],
          isActive: true,
        });
      }
      if (target.includes('/resources')) {
        return reply([
          {
            id: 'r1',
            type: 'technician',
            code: 'TEC-01',
            name: 'Ayesha Khan',
            qualifications: ['Electrical', 'General'],
            workingHours: [],
            isActive: true,
          },
          {
            id: 'r2',
            type: 'bay',
            code: 'BAY-01',
            name: 'Bay 1',
            location: 'Hangar A',
            isActive: true,
          },
        ]);
      }
      if (target.includes('/reference/qualifications')) {
        return reply(['Electrical', 'General']);
      }
      if (target.includes('/inventory/demand')) {
        return reply([
          {
            workOrderId: 'wo1',
            workOrderCode: 'WO-0001',
            taskId: 'task1',
            taskCode: 'T-01',
            taskTitle: 'Inspection',
            partId: 'p1',
            sku: 'P-205',
            partName: 'Seal Kit B',
            requiredQty: 3,
            reservedQty: 1,
            issuedQty: 1,
            unresolvedQty: 1,
            availableQty: 2,
            onHandQty: 2,
            shortage: false,
          },
        ]);
      }
      if (target.includes('/parts')) {
        return reply([
          {
            id: 'p1',
            sku: 'P-205',
            name: 'Seal Kit B',
            storageLocation: 'Shelf B-01',
            onHandQty: 2,
            reservedQty: 0,
            availableQty: 2,
            reorderThreshold: 5,
            purchaseCostMinor: 850000,
            defaultBillingPriceMinor: 1200000,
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

describe('clients page', () => {
  it('can include archived clients in the directory', async () => {
    render(
      <MemoryRouter>
        <ClientsPage />
      </MemoryRouter>,
    );

    await screen.findByText('Northstar Aviation');
    expect(
      calls.some((item) => item.url.includes('/clients?includeArchived=true')),
    ).toBe(false);

    fireEvent.click(screen.getByLabelText('Show archived'));

    await waitFor(() => {
      expect(
        calls.some((item) => item.url.includes('/clients?includeArchived=true')),
      ).toBe(true);
    });
  });

  it('renders clients from the API and switches to aircraft', async () => {
    render(
      <MemoryRouter>
        <ClientsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Northstar Aviation')).toBeInTheDocument();
    expect(screen.getByText('ops@northstar.test')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Aircraft' }));
    expect(await screen.findByText('PK-ABC')).toBeInTheDocument();
    expect(screen.getByText('ATR ATR 72-600')).toBeInTheDocument();
  });
});

describe('resources page', () => {
  it('renders technicians and bays from the API', async () => {
    render(
      <MemoryRouter>
        <ResourcesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Ayesha Khan')).toBeInTheDocument();
    expect(screen.getByText('Electrical, General')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Bays' }));
    expect(await screen.findByText('Bay 1')).toBeInTheDocument();
    expect(screen.getByText('Hangar A')).toBeInTheDocument();
  });

  it('keeps the current table on screen while the window refetches', async () => {
    render(
      <MemoryRouter>
        <ResourcesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Ayesha Khan')).toBeInTheDocument();

    // Only availability depends on the window; reference and task data must not refetch.
    const sideCalls = () =>
      calls.filter(
        (call) => call.url.includes('/reference/') || call.url.includes('/tasks'),
      ).length;
    const before = sideCalls();

    fireEvent.change(screen.getByLabelText('Window start'), {
      target: { value: '2026-12-24T09:00' },
    });

    // The refetch has not resolved yet, so the previous rows must still render.
    expect(screen.getByText('Ayesha Khan')).toBeInTheDocument();
    expect(sideCalls()).toBe(before);
  });

  it('keeps the last result while the window is half edited', async () => {
    render(
      <MemoryRouter>
        <ResourcesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Ayesha Khan')).toBeInTheDocument();
    const availabilityCalls = () =>
      calls.filter((call) => call.url.includes('/resources/availability')).length;
    const before = availabilityCalls();

    const pad = (value) => String(value).padStart(2, '0');
    const stamp = (date) =>
      `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    const end = new Date(screen.getByLabelText('Window end').value);

    fireEvent.change(screen.getByLabelText('Window start'), {
      target: { value: stamp(new Date(end.getTime() + 60 * 60 * 1000)) },
    });

    // Start is after end: no request, no error, the previous rows stay.
    expect(screen.getByText('Ayesha Khan')).toBeInTheDocument();
    expect(screen.getByText(/End must be after start/)).toBeInTheDocument();
    expect(availabilityCalls()).toBe(before);
  });

  it('keeps the page usable when the availability window is cleared', async () => {
    render(
      <MemoryRouter>
        <ResourcesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/2 matching resources/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Window start'), { target: { value: '' } });

    expect(
      await screen.findByText('Enter a window start and end to check availability.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Could not load resources/)).not.toBeInTheDocument();
  });

  it('filters resources by availability and reports the match count', async () => {
    render(
      <MemoryRouter>
        <ResourcesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/2 matching resources/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Availability filter'), {
      target: { value: 'unavailable' },
    });
    expect(screen.getByText(/0 matching resources/)).toBeInTheDocument();
  });

  it('saves a validated manual assignment proposal', async () => {    render(
      <MemoryRouter>
        <ResourcesPage />
      </MemoryRouter>,
    );

    await screen.findByText('Ayesha Khan');
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByRole('heading', { name: 'Candidate preview' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Pending task'), {
      target: { value: 'task1' },
    });
    fireEvent.change(screen.getByLabelText('Activity category'), {
      target: { value: 'cat1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save proposal' }));

    await waitFor(() => {
      const call = calls.find((item) => item.url.includes('/schedules/manual-proposals'));
      expect(call).toBeDefined();
      expect(JSON.parse(call.body)).toMatchObject({
        taskId: 'task1',
        technicianId: 'r1',
        activityCategoryId: 'cat1',
      });
    });
    expect(await screen.findByText(/Proposal saved for Ayesha Khan/)).toBeInTheDocument();
  });
});

describe('inventory page', () => {
  it('renders parts with derived stock condition', async () => {
    render(
      <MemoryRouter>
        <InventoryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Seal Kit B')).toBeInTheDocument();
    expect(screen.getByText('P-205')).toBeInTheDocument();
    expect(screen.getByText('Low stock')).toBeInTheDocument();
    expect(screen.getByText('PKR 8,500')).toBeInTheDocument();
    expect(screen.getByText('PKR 9,775')).toBeInTheDocument();
    expect(screen.getAllByText('2').length).toBeGreaterThan(0);
  });

  it('opens the dedicated part detail with pricing and stock context', async () => {
    render(
      <MemoryRouter>
        <InventoryPage />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Seal Kit B' }));

    expect(await screen.findByText('Part overview')).toBeInTheDocument();
    expect(screen.getByText('Purchase price')).toBeInTheDocument();
    expect(screen.getByText('Supply price (+15%)')).toBeInTheDocument();
    expect(screen.getAllByText('PKR 8,500').length).toBeGreaterThan(0);
    expect(screen.getAllByText('PKR 9,775').length).toBeGreaterThan(0);
    expect(screen.getByText('Shelf B-01')).toBeInTheDocument();
    expect(screen.getByText('Linked work-order demand')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'WO-0001' })).toHaveAttribute(
      'href',
      '/work-orders/wo1',
    );
  });

  it('filters the catalog by stock condition', async () => {
    render(
      <MemoryRouter>
        <InventoryPage />
      </MemoryRouter>,
    );

    await screen.findByText('Seal Kit B');
    fireEvent.change(screen.getByLabelText('Stock condition'), {
      target: { value: 'out' },
    });
    expect(screen.queryByText('Seal Kit B')).not.toBeInTheDocument();
  });
});

describe('resource booking calendar', () => {  it('shows approved bookings for the selected technician', async () => {
    render(
      <MemoryRouter>
        <ResourcesPage />
      </MemoryRouter>,
    );

    await screen.findByText('Ayesha Khan');
    fireEvent.click(screen.getByRole('button', { name: 'Calendar' }));

    expect(
      await screen.findByRole('heading', { name: 'Ayesha Khan schedule' }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Calendar date'), {
      target: { value: '2026-12-14' },
    });
    expect(await screen.findByText(/WO-1001/)).toBeInTheDocument();
    expect(screen.getByText(/T-01/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Day' }));
    expect(await screen.findByText(/08:00/)).toBeInTheDocument();

    const bookingRanges = () =>
      calls
        .map((call) => call.url)
        .filter((url) => url.includes('/bookings'))
        .map((url) => new URL(url, 'http://localhost'));

    fireEvent.click(screen.getByRole('button', { name: 'Month' }));
    expect(await screen.findByText(/WO-1001/)).toBeInTheDocument();
    const month = bookingRanges().at(-1);
    expect(new Date(month.searchParams.get('from')).getDate()).toBe(1);
    expect(new Date(month.searchParams.get('from')).getMonth()).toBe(11);

    fireEvent.click(screen.getByRole('button', { name: 'Custom' }));
    fireEvent.change(screen.getByLabelText('From date'), {
      target: { value: '2026-12-02' },
    });
    fireEvent.change(screen.getByLabelText('To date'), {
      target: { value: '2026-12-10' },
    });
    const custom = bookingRanges().at(-1);
    expect(new Date(custom.searchParams.get('from')).getDate()).toBe(2);
    expect(new Date(custom.searchParams.get('to')).getDate()).toBe(11);
  });
});

describe('clients and aircraft detail views', () => {
  it('opens a client, its aircraft and the current work order summary', async () => {
    render(
      <MemoryRouter>
        <ClientsPage />
      </MemoryRouter>,
    );

    const clientButton = await screen.findByRole('button', { name: 'Northstar Aviation' });
    fireEvent.click(clientButton);

    expect(await screen.findByText('Associated aircraft & maintenance')).toBeInTheDocument();
    expect(screen.getByText('Under maintenance')).toBeInTheDocument();
    expect(screen.getByText('WO-0001')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'PK-ABC' }));
    expect(await screen.findByText('Aircraft overview')).toBeInTheDocument();
    expect(screen.getByText('Current maintenance work')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View work order' })).toHaveAttribute(
      'href',
      '/work-orders/wo1',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Northstar Aviation' }));
    expect(await screen.findByText('Client overview')).toBeInTheDocument();
  });
});

describe('routed resource detail', () => {
  it('loads a resource directly, shows its calendar and opens assignment preview', async () => {
    render(
      <MemoryRouter initialEntries={['/resources/r1']}>
        <Routes>
          <Route path="/resources" element={<ResourcesPage />} />
          <Route path="/resources/:resourceId" element={<ResourcesPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Resource overview')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ayesha Khan' })).toBeInTheDocument();
    expect(screen.getByText('Availability calendar')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Calendar date'), {
      target: { value: '2026-12-14' },
    });
    expect(await screen.findByText(/WO-1001/)).toBeInTheDocument();
    expect(screen.getByText('Electrical, General')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Assign to task' }));
    expect(await screen.findByRole('heading', { name: 'Candidate preview' })).toBeInTheDocument();
  });

  it('navigates from the directory into the routed record', async () => {
    render(
      <MemoryRouter initialEntries={['/resources']}>
        <Routes>
          <Route path="/resources" element={<ResourcesPage />} />
          <Route path="/resources/:resourceId" element={<ResourcesPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('link', { name: 'Ayesha Khan' }));
    expect(await screen.findByText('Resource overview')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign to task' })).toBeInTheDocument();
  });
});

describe('client and aircraft archive controls', () => {
  it('confirms before archiving a client and an aircraft', async () => {
    render(
      <MemoryRouter>
        <ClientsPage />
      </MemoryRouter>,
    );

    await screen.findByText('Northstar Aviation');
    fireEvent.click(screen.getAllByRole('button', { name: 'Archive' })[0]);
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Archive client' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/clients/c1/archive') && item.method === 'POST',
      );
      expect(call).toBeDefined();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Aircraft' }));
    await screen.findByText('PK-ABC');
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Archive aircraft' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Archive' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/aircraft/a1/archive') && item.method === 'POST',
      );
      expect(call).toBeDefined();
    });
  });

  it('cancels an archive without calling the API', async () => {
    render(
      <MemoryRouter>
        <ClientsPage />
      </MemoryRouter>,
    );

    await screen.findByText('Northstar Aviation');
    fireEvent.click(screen.getAllByRole('button', { name: 'Archive' })[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(calls.some((item) => item.url.includes('/archive'))).toBe(false);
  });
});
