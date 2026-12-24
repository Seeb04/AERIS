import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  refresh: vi.fn(async () => {}),
  user: { id: 'u1', role: 'technician' },
}));

vi.mock('../src/shared/auth.jsx', () => ({
  useAuth: () => ({
    user: state.user,
    refresh: state.refresh,
  }),
}));

import NotificationBell from '../src/shared/NotificationBell.jsx';

const ITEM = {
  id: 'n1',
  type: 'role_request_approved',
  title: 'Role request approved',
  body: 'Your role is now MRO Manager.',
  metadata: { role: 'manager' },
  readAt: null,
  createdAt: '2026-12-24T08:00:00.000Z',
};

let calls;

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

beforeEach(() => {
  calls = [];
  state.refresh = vi.fn(async () => {});
  state.user = { id: 'u1', role: 'technician' };
  vi.stubGlobal(
    'fetch',
    vi.fn((url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, method: options.method ?? 'GET', body: options.body });
      if (target.includes('/notifications/n1/read')) {
        return reply({ ...ITEM, readAt: '2026-12-24T08:05:00.000Z' });
      }
      if (target.includes('/notifications/read-all')) {
        return reply({ updated: 1 });
      }
      if (target.includes('/notifications')) {
        return reply({ items: [ITEM], unreadCount: 1 });
      }
      return reply({});
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('notification bell', () => {
  it('opens the dropdown, marks a notification read and refreshes the role', async () => {
    render(<NotificationBell />);

    const button = await screen.findByRole('button', { name: 'Notifications, 1 unread' });
    fireEvent.click(button);
    const item = await screen.findByRole('button', { name: /Role request approved/ });
    expect(screen.getByText('Your role is now MRO Manager.')).toBeInTheDocument();
    fireEvent.click(item);

    await waitFor(() => {
      expect(
        calls.find((call) => call.url.includes('/notifications/n1/read') && call.method === 'POST'),
      ).toBeDefined();
      expect(state.refresh).toHaveBeenCalled();
    });
    expect(
      await screen.findByRole('button', { name: 'Notifications' }),
    ).toBeInTheDocument();
  });

  it('marks all notifications read', async () => {
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Mark all read' }));

    await waitFor(() => {
      expect(
        calls.find(
          (call) => call.url.includes('/notifications/read-all') && call.method === 'POST',
        ),
      ).toBeDefined();
    });
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
  });

  it('keeps the panel mounted while the close animation finishes', async () => {
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }));
    expect(screen.getByRole('region', { name: 'Notifications' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('region', { name: 'Notifications' })).toHaveClass('is-closing');
    expect(
      screen.getByRole('button', { name: 'Notifications, 1 unread' }),
    ).toHaveAttribute('aria-expanded', 'false');

    await waitFor(
      () => {
        expect(screen.queryByRole('region', { name: 'Notifications' })).not.toBeInTheDocument();
      },
      { timeout: 1500 },
    );
  });

  it('renders without a user and shows an inline error when the fetch fails', async () => {
    state.user = null;
    const signedOut = render(<NotificationBell />);
    expect(screen.queryByRole('button', { name: /Notifications/ })).not.toBeInTheDocument();
    signedOut.unmount();

    state.user = { id: 'u1', role: 'technician' };
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    render(<NotificationBell />);
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications' }));
    expect(await screen.findByText(/API is not reachable/)).toBeInTheDocument();
  });
});
