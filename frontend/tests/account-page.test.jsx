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
      refresh: async () => {
        state.user = { ...state.user, requestedRole: 'manager' };
      },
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
  state.user = { ...state.user, requestedRole: null };
  vi.stubGlobal(
    'fetch',
    vi.fn((url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, method: options.method ?? 'GET', body: options.body });
      if (target.includes('/auth/csrf')) {
        return reply({ token: 'test-token' });
      }
      if (target.includes('/auth/role-request')) {
        return reply({ ...state.user, requestedRole: 'manager' });
      }
      return reply({});
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('account role request', () => {
  it('requests a role change and shows it waiting for an administrator', async () => {
    render(<AccountPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Request role change' }));
    fireEvent.change(screen.getByLabelText('Requested role'), {
      target: { value: 'manager' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }));

    expect(
      await screen.findByText(/Role change to MRO Manager requested/),
    ).toBeInTheDocument();
    expect(await screen.findByText(/waiting for an administrator/)).toBeInTheDocument();
    await waitFor(() => {
      const call = calls.find((item) => item.url.includes('/auth/role-request'));
      expect(call).toBeDefined();
      expect(call.method).toBe('POST');
      expect(JSON.parse(call.body)).toEqual({ role: 'manager' });
    });
  });
});
