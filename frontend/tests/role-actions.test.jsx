import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ role: 'manager' }));

vi.mock('../src/shared/auth.jsx', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useViewerRole: () => state.role };
});

import ClientsPage from '../src/features/clients/ClientsPage.jsx';
import InventoryPage from '../src/features/inventory/InventoryPage.jsx';
import ResourcesPage from '../src/features/resources/ResourcesPage.jsx';
import WorkOrdersPage from '../src/features/work-orders/WorkOrdersPage.jsx';
import {
  canAdvanceTask,
  canManageFinance,
  canManageInventory,
  canManageRecords,
  isReadOnly,
} from '../src/shared/permissions.js';

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

const order = {
  id: 'wo1',
  code: 'WO-0001',
  title: 'Routine inspection package',
  status: 'open',
  taskCount: 1,
  completedTaskCount: 0,
  clientId: { id: 'c1', displayName: 'Northstar Aviation' },
  aircraftId: { id: 'a1', registration: 'PK-ABC', model: 'ATR 72-600' },
};

const task = {
  id: 't1',
  code: 'T-01',
  title: 'Initial assessment',
  status: 'pending',
  durationMinutes: 60,
  windowStart: null,
  windowEnd: null,
  bayRequired: false,
  progressPercent: 0,
  prerequisites: [],
  qualificationRequirements: [{ qualification: 'General', count: 1 }],
  parts: [],
  workOrderId: { id: 'wo1', code: 'WO-0001', title: 'Routine inspection package' },
};

beforeEach(() => {
  state.role = 'manager';
  vi.stubGlobal(
    'fetch',
    vi.fn((url) => {
      const target = String(url);
      if (target.includes('/auth/csrf')) {
        return reply({ token: 'test-token' });
      }
      if (target.includes('/schedules')) {
        return reply([
          {
            id: 'sched-1',
            status: 'approved',
            kind: 'manual',
            approvedAt: new Date().toISOString(),
            createdAt: new Date().toISOString(),
            assignments: [
              {
                taskId: {
                  id: 't1',
                  code: 'T-01',
                  title: 'Initial assessment',
                  status: 'pending',
                  workOrderId: { id: 'wo1', code: 'WO-0001' },
                },
                status: 'approved',
                startAt: new Date(Date.now() + 3600 * 1000).toISOString(),
                endAt: new Date(Date.now() + 7200 * 1000).toISOString(),
                technicianIds: [{ id: 'r1', name: 'Ayesha Khan' }],
                bayId: null,
              },
            ],
          },
        ]);
      }
      if (target.includes('/work-orders/wo1/activity')) {
        return reply([]);
      }
      if (target.includes('/availability/feasibility')) {
        return reply({
          status: 'available',
          reasons: [],
          suggestedStartAt: new Date(Date.now() + 3600 * 1000).toISOString(),
          eligibleTechnicians: [],
          eligibleBays: [],
          parts: [],
        });
      }
      if (target.includes('/reference/qualifications')) {
        return reply(['General', 'Electrical']);
      }
      if (target.includes('/work-orders/wo1/availability')) {
        return reply({ workOrderId: 'wo1', tasks: [] });
      }
      if (target.includes('/tasks/t1')) {
        return reply(task);
      }
      if (target.includes('/work-orders/wo1/tasks')) {
        return reply([task]);
      }
      if (target.includes('/work-orders/wo1')) {
        return reply(order);
      }
      if (/\/work-orders(\?|$)/.test(target)) {
        return reply([order]);
      }
      if (target.includes('/clients')) {
        return reply([
          {
            id: 'c1',
            type: 'organization',
            displayName: 'Northstar Aviation',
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
      if (target.includes('/resources/availability')) {
        return reply([
          {
            id: 'r1',
            type: 'technician',
            code: 'TEC-01',
            name: 'Ayesha Khan',
            qualifications: ['Electrical', 'General'],
            available: true,
            availabilityReason: 'Available',
            bookedBy: [],
          },
        ]);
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

function renderPage(page) {
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/work-orders" element={page} />
        <Route path="/work-orders/:workOrderId" element={page} />
        <Route path="/work-orders/:workOrderId/tasks/:taskId" element={page} />
        <Route path="*" element={page} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('client write access', () => {
  it('lets managers register and edit clients', async () => {
    renderPage(<ClientsPage />);

    expect(await screen.findByText('Northstar Aviation')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register client' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register aircraft' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });

  it('shows technicians a read-only client list', async () => {
    state.role = 'technician';
    renderPage(<ClientsPage />);

    expect(await screen.findByText('Northstar Aviation')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register client' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register aircraft' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });
});

describe('resource write access', () => {
  it('lets managers add, edit and propose assignments', async () => {
    renderPage(<ResourcesPage />);

    expect(await screen.findByText('Ayesha Khan')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add resource' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview' })).toBeInTheDocument();
  });

  it('keeps the calendar but hides manager actions from technicians', async () => {
    state.role = 'technician';
    renderPage(<ResourcesPage />);

    expect(await screen.findByText('Ayesha Khan')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add resource' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Preview' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Calendar' })).toBeInTheDocument();
  });
});

describe('inventory write access', () => {
  it('lets inventory/finance staff add and receive stock', async () => {
    state.role = 'inventory_finance';
    renderPage(<InventoryPage />);

    expect(await screen.findByText('Seal Kit B')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New part' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Receive' })).toBeInTheDocument();
  });

  it('shows technicians a read-only parts catalog', async () => {
    state.role = 'technician';
    renderPage(<InventoryPage />);

    expect(await screen.findByText('Seal Kit B')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New part' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Receive' })).not.toBeInTheDocument();
  });
});

describe('work order write access', () => {
  it('hides creation and management controls from technicians but keeps task progress', async () => {
    state.role = 'technician';
    renderPage(<WorkOrdersPage />);

    expect(await screen.findByText('WO-0001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New work order' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('WO-0001').closest('button'));
    expect(await screen.findByText('T-01')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add task' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start work' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete work order' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('T-01').closest('a'));
    expect(await screen.findByText('Task information')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Start work' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit task' })).not.toBeInTheDocument();
  });

  it('lets managers manage the work order and cancel tasks', async () => {
    renderPage(<WorkOrdersPage />);

    expect(await screen.findByText('WO-0001')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New work order' })).toBeInTheDocument();

    fireEvent.click(screen.getByText('WO-0001').closest('button'));
    expect(await screen.findByText('T-01')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add task' })).toBeInTheDocument();

    fireEvent.click(screen.getByText('T-01').closest('a'));
    expect(await screen.findByText('Task information')).toBeInTheDocument();
    const actions = screen.getByText('Task information').closest('.card');
    expect(await within(actions).findByRole('button', { name: 'Start work' })).toBeInTheDocument();
    expect(within(actions).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit task' })).toBeInTheDocument();
  });
});

describe('viewer read-only access', () => {
  it('grants no write permission helpers to the viewer', () => {
    expect(canManageRecords('viewer')).toBe(false);
    expect(canManageInventory('viewer')).toBe(false);
    expect(canManageFinance('viewer')).toBe(false);
    expect(canAdvanceTask('viewer')).toBe(false);
    expect(isReadOnly('viewer')).toBe(true);
    expect(isReadOnly('admin')).toBe(false);
  });

  it('shows viewers a read-only client list', async () => {
    state.role = 'viewer';
    renderPage(<ClientsPage />);

    expect(await screen.findByText('Northstar Aviation')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register client' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register aircraft' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('keeps the resources calendar but hides every viewer write action', async () => {
    state.role = 'viewer';
    renderPage(<ResourcesPage />);

    expect(await screen.findByText('Ayesha Khan')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Calendar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add resource' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Preview' })).not.toBeInTheDocument();
  });

  it('shows viewers the parts catalog without stock controls', async () => {
    state.role = 'viewer';
    renderPage(<InventoryPage />);

    expect(await screen.findByText('Seal Kit B')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New part' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Receive' })).not.toBeInTheDocument();
  });

  it('lets viewers browse work orders and task details with no actions', async () => {
    state.role = 'viewer';
    renderPage(<WorkOrdersPage />);

    expect(await screen.findByText('WO-0001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New work order' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('WO-0001').closest('button'));
    expect(await screen.findByText('T-01')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add task' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start work' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('T-01').closest('a'));
    expect(await screen.findByText('Task information')).toBeInTheDocument();
    expect(await screen.findByText('Ayesha Khan')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start work' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete task' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit task' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Reschedule' })).not.toBeInTheDocument();
  });
});
