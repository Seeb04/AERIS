import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/shared/auth.jsx', () => ({
  ROLE_LABELS: { admin: 'Administrator' },
  useAuth: () => ({
    status: 'authenticated',
    user: { id: 'u2', name: 'AERIS Administrator', role: 'admin' },
    signOut: () => {},
  }),
}));

vi.mock('../src/shared/useHealth.js', () => ({
  useHealth: () => ({ status: 'online', database: 'connected' }),
}));

vi.mock('../src/shared/NotificationBell.jsx', () => ({ default: () => null }));

import AppShell from '../src/app/AppShell.jsx';

function renderShell() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route element={<AppShell />}>
          <Route index element={<div>dashboard body</div>} />
          <Route path="*" element={<div>other page body</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('mobile navigation drawer', () => {
  it('opens from the topbar menu and closes after navigating', () => {
    const { container } = renderShell();
    const shell = container.querySelector('.shell');
    const menu = screen.getByRole('button', { name: 'Open menu' });

    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(container.querySelector('.sidebar-backdrop')).toBeNull();

    fireEvent.click(menu);

    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(shell).toHaveClass('is-mobile-nav-open');
    expect(document.body).toHaveClass('nav-open');
    expect(container.querySelector('.sidebar-backdrop')).not.toBeNull();

    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: 'Queue' }));

    expect(screen.getByText('other page body')).toBeInTheDocument();
    expect(shell).not.toHaveClass('is-mobile-nav-open');
    expect(document.body).not.toHaveClass('nav-open');
    expect(container.querySelector('.sidebar-backdrop')).toBeNull();
  });

  it('closes from the close button, backdrop and Escape, returning focus to the menu', () => {
    const { container } = renderShell();
    const shell = container.querySelector('.shell');
    const menu = screen.getByRole('button', { name: 'Open menu' });

    fireEvent.click(menu);
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    expect(shell).not.toHaveClass('is-mobile-nav-open');
    expect(menu).toHaveFocus();

    fireEvent.click(menu);
    fireEvent.click(container.querySelector('.sidebar-backdrop'));
    expect(shell).not.toHaveClass('is-mobile-nav-open');
    expect(menu).toHaveFocus();

    fireEvent.click(menu);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(shell).not.toHaveClass('is-mobile-nav-open');
    expect(document.body).not.toHaveClass('nav-open');
    expect(menu).toHaveFocus();
  });
});
