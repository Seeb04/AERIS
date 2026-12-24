import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/shared/auth.jsx', () => ({
  useAuth: () => ({
    signIn: async () => {
      const failure = new Error('Verify your email address before signing in');
      failure.code = 'EMAIL_NOT_VERIFIED';
      throw failure;
    },
  }),
}));

import LoginPage from '../src/features/auth/LoginPage.jsx';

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
      if (target.includes('/auth/resend-verification')) {
        return reply({ ok: true });
      }
      return reply({ token: 'test-token' });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('login page', () => {
  it('offers to resend the verification email for an unverified account', async () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'new@aeris.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'Long-Password-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(
      await screen.findByText('Verify your email address before signing in'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Resend verification email' }));

    expect(
      await screen.findByText(/a new link is on its way/),
    ).toBeInTheDocument();
    await waitFor(() => {
      const call = calls.find((item) => item.url.includes('/auth/resend-verification'));
      expect(call).toBeDefined();
      expect(JSON.parse(call.body)).toEqual({ email: 'new@aeris.test' });
    });
  });
});
