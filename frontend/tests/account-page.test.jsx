import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  user: {
    id: 'u1',
    name: 'Tech User',
    email: 'tech@aeris.test',
    role: 'technician',
    requestedRole: null,
    emailVerified: true,
  },
}));

vi.mock('../src/shared/auth.jsx', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useViewer: () => state.user,
    useAuth: () => ({
      refresh: async () => {},
    }),
  };
});

import AccountPage from '../src/features/account/AccountPage.jsx';

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

let calls;

beforeEach(() => {
  calls = [];
  state.user = { ...state.user, requestedRole: null, roleRequestedAt: null };
  vi.stubGlobal(
    'fetch',
    vi.fn((url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, method: options.method ?? 'GET', body: options.body });
      if (target.includes('/auth/csrf')) {
        return reply({ token: 'test-token' });
      }
      if (target.includes('/auth/role-request') && options.method === 'POST') {
        state.user = {
          ...state.user,
          requestedRole: JSON.parse(options.body).role,
          roleRequestedAt: '2026-12-24T08:00:00.000Z',
        };
        return reply(state.user);
      }
      if (target.includes('/auth/role-request') && options.method === 'DELETE') {
        state.user = { ...state.user, requestedRole: null, roleRequestedAt: null };
        return reply(state.user);
      }
      return reply({});
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('account role request', () => {
  it('requests a role change and shows the pending status', async () => {
    render(<AccountPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Request role change' }));
    fireEvent.change(screen.getByLabelText('Requested role'), {
      target: { value: 'manager' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));

    expect(
      await screen.findByText(/Role change to MRO Manager requested/),
    ).toBeInTheDocument();
    expect(await screen.findByText('Pending approval')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeInTheDocument();
    await waitFor(() => {
      const call = calls.find((item) => item.url.includes('/auth/role-request'));
      expect(call).toBeDefined();
      expect(call.method).toBe('POST');
      expect(JSON.parse(call.body)).toEqual({ role: 'manager' });
    });
  });

  it('cancels a pending role request from the account page', async () => {
    state.user = {
      ...state.user,
      requestedRole: 'manager',
      roleRequestedAt: '2026-12-24T08:00:00.000Z',
    };
    render(<AccountPage />);

    expect(screen.getByText('Pending approval')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel request' }));

    expect(await screen.findByText('Role request cancelled.')).toBeInTheDocument();
    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/auth/role-request') && item.method === 'DELETE',
      );
      expect(call).toBeDefined();
    });
    expect(screen.queryByText('Pending approval')).not.toBeInTheDocument();
  });

  it('shows a viewer a read-only profile with no account actions', () => {
    state.user = { ...state.user, role: 'viewer', emailVerified: false };
    render(<AccountPage />);

    expect(screen.getByText('Viewer (read-only)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change email' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change password' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Request role change' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Verify email' })).not.toBeInTheDocument();
  });
});
