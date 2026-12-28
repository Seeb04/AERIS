import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const authState = vi.hoisted(() => ({ signInWithKey: null }));

vi.mock('../src/shared/auth.jsx', () => ({
  useAuth: () => ({
    signIn: async () => {
      throw new Error('not used');
    },
    signInWithKey: authState.signInWithKey,
  }),
}));

import LoginPage from '../src/features/auth/LoginPage.jsx';

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<h1>Home</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

function tapLogo(times) {
  const logo = screen.getByRole('button', { name: 'AERIS logo' });
  for (let index = 0; index < times; index += 1) {
    fireEvent.click(logo);
  }
}

describe('hidden debug login', () => {
  beforeEach(() => {
    authState.signInWithKey = vi.fn();
  });

  it('starts bouncing the logo from the fifth tap and opens the dialog only after seven', () => {
    const { container } = renderLogin();
    tapLogo(4);
    expect(container.querySelector('.brand-mark-bounce')).toBeNull();
    tapLogo(1);
    expect(container.querySelector('.brand-mark-bounce')).not.toBeNull();
    tapLogo(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    tapLogo(1);
    expect(screen.getByRole('dialog', { name: 'Debug access' })).toBeInTheDocument();
  });

  it('unlocks and navigates to the account home with the right key', async () => {
    authState.signInWithKey.mockResolvedValue({ role: 'admin', email: 'haseeb@gmail.com' });
    renderLogin();
    tapLogo(7);
    fireEvent.change(screen.getByLabelText('Secret key'), {
      target: { value: 'inkypinkyponky' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    await waitFor(() =>
      expect(authState.signInWithKey).toHaveBeenCalledWith('inkypinkyponky'),
    );
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });

  it('shows the rejection message and keeps the dialog open for a wrong key', async () => {
    authState.signInWithKey.mockRejectedValue(new Error('That key is not right'));
    renderLogin();
    tapLogo(7);
    fireEvent.change(screen.getByLabelText('Secret key'), { target: { value: 'nope' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByText('That key is not right')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Debug access' })).toBeInTheDocument();
  });
});
