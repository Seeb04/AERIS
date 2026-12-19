import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MyTasksPage from '../src/features/technician/MyTasksPage.jsx';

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
      if (target.includes('/auth/csrf')) {
        return reply({ token: 'test-token' });
      }
      if (target.includes('/tasks/mine')) {
        return reply([
          {
            id: 't1',
            code: 'T-01',
            title: 'Electrical inspection',
            status: 'scheduled',
            progressPercent: 0,
            workOrderId: { code: 'WO-0001', title: 'Job' },
            assignment: {
              startAt: '2026-12-14T03:00:00.000Z',
              endAt: '2026-12-14T04:00:00.000Z',
            },
          },
          {
            id: 't2',
            code: 'T-02',
            title: 'Urgent hydraulic repair',
            status: 'in_progress',
            progressPercent: 10,
            workOrderId: { code: 'WO-0002', title: 'Other job' },
            assignment: {
              startAt: '2026-12-15T03:00:00.000Z',
              endAt: '2026-12-15T04:00:00.000Z',
            },
          },
        ]);
      }
      if (target.includes('/tasks/t1/status')) {
        return reply({ id: 't1', status: 'in_progress' });
      }
      return reply([]);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('technician task view', () => {
  it('lists assigned tasks and starts one', async () => {
    render(
      <MemoryRouter>
        <MyTasksPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Electrical inspection/)).toBeInTheDocument();
    expect(screen.getByText('WO-0001')).toBeInTheDocument();

    const rows = screen.getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Urgent hydraulic repair');

    fireEvent.click(screen.getByRole('button', { name: 'Start' }));

    await waitFor(() => {
      const call = calls.find(
        (item) => item.url.includes('/tasks/t1/status') && item.method === 'POST',
      );
      expect(call).toBeDefined();
      expect(JSON.parse(call.body)).toMatchObject({ status: 'in_progress' });
    });
  });
});
