import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SignupPage, VerifyEmailPage } from '../src/features/auth/AuthPages.jsx';

function reply(data) {
  return Promise.resolve({ ok: true, status: 200, json: async () => ({ data }) });
}

let calls;

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url, options = {}) => {
      const target = String(url);
      calls.push({ url: target, method: options.method ?? 'GET', body: options.body });
      if (target.includes('/auth/verify-email')) {
        return reply({ email: 'new@aeris.test' });
      }
      if (target.includes('/auth/signup')) {
        return reply({ email: 'new@aeris.test' });
      }
      return reply({ token: 'test-token' });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('auth pages', () => {
  it('signs up and asks the user to verify their email', async () => {
    render(
      <MemoryRouter>
        <SignupPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Full name'), {
      target: { value: 'New Person' },
    });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'new@aeris.test' },
    });
    fireEvent.change(screen.getByLabelText(/Password \(at least/), {
      target: { value: 'Long-Password-1' },
    });
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'Long-Password-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByText('Check your email')).toBeInTheDocument();
    const call = calls.find((item) => item.url.includes('/auth/signup'));
    expect(JSON.parse(call.body)).toMatchObject({ email: 'new@aeris.test' });
  });

  it('verifies the token from the email link', async () => {
    render(
      <MemoryRouter initialEntries={['/verify-email?token=abcdefabcdefabcdef']}>
        <Routes>
          <Route path="/verify-email" element={<VerifyEmailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Email verified')).toBeInTheDocument();
    const call = calls.find((item) => item.url.includes('/auth/verify-email'));
    expect(JSON.parse(call.body)).toEqual({ token: 'abcdefabcdefabcdef' });
  });
});
