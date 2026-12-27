import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AdministrationPage from '../src/features/administration/AdministrationPage.jsx';

const authState = vi.hoisted(() => ({ user: null }));

vi.mock('../src/shared/auth.jsx', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useViewer: () => authState.user,
    useViewerRole: () => authState.user?.role ?? 'manager',
  };
});

let calls;

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

beforeEach(() => {
  calls = [];
  authState.user = null;
  vi.stubGlobal(
    'fetch',
    vi.fn((url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, method: options.method ?? 'GET', body: options.body });
      if (target.includes('/auth/csrf')) {
        return reply({ token: 'test-token' });
      }
      if (target.includes('/users/u1/reset-password')) {
        return reply({ id: 'u1' });
      }
      if (target.includes('/users/u1')) {
        return reply({
          id: 'u1',
          name: 'Danish Qureshi',
          email: 'danish@aeris.test',
          role: 'technician',
          status: 'active',
        });
      }
      if (target.includes('/reference/qualifications')) {
        return reply(['Electrical', 'General']);
      }
      if (target.includes('/audit-logs')) {
        return reply([
          {
            id: 'a1',
            action: 'schedule.approve',
            actorRole: 'admin',
            entityType: 'schedule',
            entityId: 'schedule-1',
            createdAt: '2026-12-12T10:00:00.000Z',
          },
        ]);
      }
      if (target.includes('/resources')) {
        return reply([
          { id: 'r1', code: 'TEC-01', name: 'Ayesha Khan', type: 'technician' },
        ]);
      }
      if (target.includes('/users')) {
        return reply([
          {
            id: 'u1',
            name: 'Danish Qureshi',
            email: 'danish@aeris.test',
            role: 'manager',
            status: 'active',
            technicianId: 'r1',
            lastLoginAt: '2026-12-12T09:00:00.000Z',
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

function renderPage() {
  return render(
    <MemoryRouter>
      <AdministrationPage />
    </MemoryRouter>,
  );
}

function renderStaff(userId) {
  return render(
    <MemoryRouter initialEntries={[`/administration/users/${userId}`]}>
      <Routes>
        <Route path="/administration" element={<AdministrationPage />} />
        <Route path="/administration/users/:userId" element={<AdministrationPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('administration page', () => {
  it('lists staff from the API', async () => {
    renderPage();

    expect(await screen.findByText('Danish Qureshi')).toBeInTheDocument();
    expect((await screen.findAllByText('MRO Manager')).length).toBeGreaterThan(0);
    expect(screen.getByText('danish@aeris.test')).toBeInTheDocument();
  });

  it('shows reference qualifications and audit history', async () => {
    renderPage();

    await screen.findByText('Danish Qureshi');

    fireEvent.click(screen.getByRole('tab', { name: 'Reference Data' }));
    expect((await screen.findAllByText('Electrical')).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: 'Activity History' }));
    expect(await screen.findByText('schedule.approve')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Search activity by action, role or record'), {
      target: { value: 'no-such-action' },
    });
    expect(screen.queryByText('schedule.approve')).not.toBeInTheDocument();
    expect(screen.getByText('No activity matches')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Search activity by action, role or record'), {
      target: { value: 'schedule' },
    });
    expect(await screen.findByText('schedule.approve')).toBeInTheDocument();
  });

  it('filters staff and edits a role with access settings', async () => {
    renderPage();

    await screen.findByText('Danish Qureshi');
    fireEvent.change(screen.getByLabelText('Role filter'), {
      target: { value: 'manager' },
    });

    await waitFor(() => {
      const call = calls.find((item) => item.url.includes('/users?') && item.url.includes('role=manager'));
      expect(call).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(await screen.findByRole('heading', { name: 'Edit staff account' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Application role'), {
      target: { value: 'technician' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/users/u1') && item.method === 'PATCH',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(call.body)).toMatchObject({ role: 'technician' });
    });
  });

  it('loads a staff account directly with role, status and technician link', async () => {
    renderStaff('u1');

    expect(await screen.findByRole('heading', { name: 'Danish Qureshi' })).toBeInTheDocument();
    expect(screen.getByText('Staff overview')).toBeInTheDocument();
    expect(screen.getByText('danish@aeris.test')).toBeInTheDocument();
    expect((await screen.findAllByText('MRO Manager')).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'TEC-01 · Ayesha Khan' })).toHaveAttribute(
      'href',
      '/resources/r1',
    );
    expect(screen.getByRole('button', { name: 'Reset password' })).toBeInTheDocument();
  });

  it('opens edit and reset-password flows from the staff detail', async () => {
    renderStaff('u1');

    await screen.findByRole('heading', { name: 'Danish Qureshi' });
    fireEvent.click(screen.getByRole('button', { name: 'Edit account' }));
    expect(await screen.findByRole('heading', { name: 'Edit staff account' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(await screen.findByRole('heading', { name: 'Reset password' })).toBeInTheDocument();
  });

  it('navigates from the staff directory into the routed account', async () => {
    render(
      <MemoryRouter initialEntries={['/administration']}>
        <Routes>
          <Route path="/administration" element={<AdministrationPage />} />
          <Route path="/administration/users/:userId" element={<AdministrationPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('link', { name: 'Danish Qureshi' }));
    expect(await screen.findByText('Staff overview')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit account' })).toBeInTheDocument();
  });

  it('protects the signed-in administrator on their own detail page', async () => {
    authState.user = { id: 'u1', name: 'Danish Qureshi', role: 'admin' };
    renderStaff('u1');

    expect(
      await screen.findByText('This is your signed-in administrator account'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit account' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Disable account' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset password' })).toBeInTheDocument();
  });

  it('approves a pending role request from the staff directory', async () => {
    authState.user = { id: 'admin-1', name: 'Admin', role: 'admin' };
    const original = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn((url, options = {}) => {
        const target = String(url);
        calls.push({ url: target, method: options.method ?? 'GET', body: options.body });
        if (target.includes('/auth/csrf')) {
          return reply({ token: 'test-token' });
        }
        if (target.includes('/users/u1/role-request/approve')) {
          return reply({ id: 'u1', role: 'admin', requestedRole: null });
        }
        if (target.includes('/users')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              data: [
                {
                  id: 'u1',
                  name: 'Danish Qureshi',
                  email: 'danish@aeris.test',
                  role: 'manager',
                  requestedRole: 'admin',
                  status: 'active',
                },
              ],
            }),
          });
        }
        return original(url, options);
      }),
    );

    renderPage();

    expect(await screen.findByText(/requested Administrator/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Approve role' }));

    await waitFor(() => {
      const call = calls.find(
        (item) =>
          item.url.includes('/users/u1/role-request/approve') && item.method === 'POST',
      );
      expect(call).toBeDefined();
    });
  });

  it('marks the signed-in administrator as the current account in the directory', async () => {
    authState.user = { id: 'u1', name: 'Danish Qureshi', role: 'admin' };
    renderPage();

    expect(await screen.findByText('Current account')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Disable' })).not.toBeInTheDocument();
  });

  it('lets a viewer read the staff directory, reference data and audit history with no controls', async () => {
    authState.user = { id: 'u9', name: 'AERIS Viewer', email: 'aeris.demo@aeris.test', role: 'viewer' };
    renderPage();

    expect(await screen.findByText('Danish Qureshi')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add staff' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset password' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Disable' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve role' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Reference Data' }));
    expect(await screen.findByText('Activity categories')).toBeInTheDocument();
    expect(screen.getByText('Technician qualifications')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Viewer (read-only)').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('tab', { name: 'Activity History' }));
    expect(await screen.findByText('schedule.approve')).toBeInTheDocument();
  });

  it('lets a viewer read a staff detail page without account actions', async () => {
    authState.user = { id: 'u9', name: 'AERIS Viewer', email: 'aeris.demo@aeris.test', role: 'viewer' };
    renderStaff('u1');

    expect(await screen.findByRole('heading', { name: 'Danish Qureshi' })).toBeInTheDocument();
    expect(screen.getByText('danish@aeris.test')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit account' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reset password' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Disable account' })).not.toBeInTheDocument();
  });
});
