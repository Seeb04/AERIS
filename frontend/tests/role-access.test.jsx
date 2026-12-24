import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ user: null }));

vi.mock('../src/shared/auth.jsx', () => ({
  ROLE_LABELS: {
    manager: 'MRO Manager',
    technician: 'Technician',
    inventory_finance: 'Inventory/Finance',
    admin: 'Administrator',
  },
  useAuth: () => ({
    status: 'authenticated',
    user: state.user,
    signOut: () => {},
  }),
}));

vi.mock('../src/shared/useHealth.js', () => ({
  useHealth: () => ({ status: 'online', database: 'connected' }),
}));

vi.mock('../src/shared/NotificationBell.jsx', () => ({
  default: () => null,
}));

import AppShell from '../src/app/AppShell.jsx';
import RequireRole from '../src/app/RequireRole.jsx';

const USERS = {
  manager: { id: 'u1', name: 'Mira Manager', role: 'manager' },
  admin: { id: 'u2', name: 'AERIS Administrator', role: 'admin' },
  technician: { id: 'u3', name: 'Ayesha Khan', role: 'technician' },
  inventory_finance: { id: 'u4', name: 'Sana Malik', role: 'inventory_finance' },
};

function renderShell(role) {
  state.user = USERS[role];
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<div>dashboard body</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

function link(name) {
  return screen.queryByRole('link', { name });
}

function openGroup(name) {
  fireEvent.click(screen.getByRole('button', { name }));
}

beforeEach(() => {
  state.user = USERS.manager;
});

describe('role-aware navigation', () => {
  it('shows administrators the full workspace including Administration', () => {
    renderShell('admin');

    expect(link('Dashboard')).toBeInTheDocument();
    expect(link('Work Orders')).toBeInTheDocument();
    expect(link('Scheduling')).toBeInTheDocument();
    expect(link('Administration')).toBeInTheDocument();

    openGroup('Finance & Insights');
    expect(link('Finance')).toBeInTheDocument();
    expect(link('Reports')).toBeInTheDocument();
  });

  it('hides Administration from managers', () => {
    renderShell('manager');

    expect(link('Dashboard')).toBeInTheDocument();
    expect(link('Scheduling')).toBeInTheDocument();
    expect(link('Administration')).not.toBeInTheDocument();
  });

  it('limits inventory/finance staff to inventory, finance and reports', () => {
    renderShell('inventory_finance');

    expect(link('Dashboard')).not.toBeInTheDocument();
    expect(link('Administration')).not.toBeInTheDocument();

    openGroup('Management');
    expect(link('Inventory')).toBeInTheDocument();
    expect(link('Clients & Aircraft')).not.toBeInTheDocument();

    openGroup('Finance & Insights');
    expect(link('Finance')).toBeInTheDocument();
    expect(link('Reports')).toBeInTheDocument();
  });

  it('keeps technicians on their tasks and the floor records', () => {
    renderShell('technician');

    expect(link('My Tasks')).toBeInTheDocument();
    expect(link('Work Orders')).toBeInTheDocument();
    expect(link('Dashboard')).not.toBeInTheDocument();
    expect(link('Scheduling')).not.toBeInTheDocument();
    expect(link('Administration')).not.toBeInTheDocument();
  });
});

describe('route guards', () => {
  function renderGuarded(role, path, allowed) {
    state.user = USERS[role];
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path={path}
            element={
              <RequireRole roles={allowed}>
                <div>protected body</div>
              </RequireRole>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
  }

  it('lets an administrator open Administration', () => {
    renderGuarded('admin', '/administration', ['admin']);
    expect(screen.getByText('protected body')).toBeInTheDocument();
  });

  it('stops a manager at the Administration route', () => {
    renderGuarded('manager', '/administration', ['admin']);
    expect(screen.getByText('Access denied')).toBeInTheDocument();
    expect(screen.queryByText('protected body')).not.toBeInTheDocument();
  });

  it('stops inventory/finance staff at Scheduling', () => {
    renderGuarded('inventory_finance', '/scheduling', ['manager', 'admin']);
    expect(screen.getByText('Access denied')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to your home page' })).toHaveAttribute(
      'href',
      '/finance',
    );
  });
});
