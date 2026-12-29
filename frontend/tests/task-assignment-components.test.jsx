import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import AssignmentChip from '../src/shared/AssignmentChip.jsx';
import FeasibilityPanel from '../src/features/work-orders/FeasibilityPanel.jsx';
import TaskFormFields, {
  emptyTaskForm,
  parseTaskForm,
} from '../src/features/work-orders/TaskFormFields.jsx';

describe('task form parsing', () => {
  it('parses a valid task form into an API payload and reports window and slot errors', () => {
    const form = {
      ...emptyTaskForm(),
      title: 'Hydraulic check',
      description: 'Inspect lines',
      durationMinutes: 60,
      windowStart: '2026-12-29T09:00',
      windowEnd: '2026-12-29T10:00',
      bayRequired: true,
      qualifications: [{ qualification: 'General', count: 1 }],
      parts: [{ partId: 'p1', quantity: 2 }],
    };

    const ok = parseTaskForm(form);
    expect(ok.errors).toEqual([]);
    expect(ok.payload).toMatchObject({
      title: 'Hydraulic check',
      durationMinutes: 60,
      windowStart: '2026-12-29T09:00:00+05:00',
      windowEnd: '2026-12-29T10:00:00+05:00',
      bayRequired: true,
      qualificationRequirements: [{ qualification: 'General', count: 1 }],
      parts: [{ partId: 'p1', requiredQty: 2 }],
    });

    expect(parseTaskForm({ ...form, windowEnd: '' }).errors.length).toBeGreaterThan(0);
    expect(
      parseTaskForm({ ...form, windowEnd: '2026-12-29T09:30' }).errors.join(' '),
    ).toMatch(/at least 60 minutes/);
    expect(
      parseTaskForm({ ...form, windowStart: '2026-12-29T07:00', windowEnd: '2026-12-29T11:00' }).errors.join(
        ' ',
      ),
    ).toMatch(/working hours/);
    expect(
      parseTaskForm({
        ...form,
        durationMinutes: 120,
        windowStart: '2026-12-29T17:30',
        windowEnd: '2026-12-30T08:30',
      }).errors.join(' '),
    ).toMatch(/working hours/);
    expect(parseTaskForm({ ...form, qualifications: [] }).errors.join(' ')).toMatch(
      /at least one qualification slot/,
    );
    expect(
      parseTaskForm({ ...form, qualifications: [{ qualification: '', count: 1 }] }).errors
        .length,
    ).toBeGreaterThan(0);
    expect(parseTaskForm({ ...form, parts: [{ partId: 'p1', quantity: 0 }] }).errors.length).toBeGreaterThan(0);
    expect(
      parseTaskForm({ ...form, parts: [{ partId: 'p1', quantity: 51 }] }).errors.join(' '),
    ).toMatch(/1 to 50/);
    expect(
      parseTaskForm({ ...form, parts: [{ partId: 'p1', quantity: 50 }] }).errors,
    ).toEqual([]);
    const duplicate = parseTaskForm({
      ...emptyTaskForm(),
      title: 'Hydraulic check',
      durationMinutes: 60,
      qualifications: [{ qualification: 'General', count: 1 }],
      parts: [
        { partId: 'p1', quantity: 1 },
        { partId: 'p1', quantity: 2 },
      ],
    });
    expect(duplicate.errors.join(' ')).toMatch(/only once/i);

    const duplicateQualifications = parseTaskForm({
      ...form,
      qualifications: [
        { qualification: 'Electrical', count: 1 },
        { qualification: 'Electrical', count: 1 },
      ],
    });
    expect(duplicateQualifications.errors).toContain('List each qualification once.');

    const cappedQualifications = parseTaskForm({
      ...form,
      qualifications: [
        { qualification: 'General', count: 20 },
        { qualification: 'Electrical', count: 20 },
      ],
    });
    expect(cappedQualifications.errors.join(' ')).toContain(
      'Total qualification slots cannot exceed 20.',
    );

    const splitQualifications = parseTaskForm({
      ...form,
      qualifications: [
        { qualification: 'General', count: 2 },
        { qualification: 'Electrical', count: 1 },
      ],
    });
    expect(splitQualifications.errors).toEqual([]);
  });

  it('shows stock and reorder guidance for a selected part and caps the quantity at 50', () => {
    const part = {
      id: 'p1',
      sku: 'P-205',
      name: 'Seal Kit B',
      onHandQty: 5,
      reservedQty: 1,
      availableQty: 4,
      reorderThreshold: 2,
    };
    const base = {
      ...emptyTaskForm(),
      title: 'Hydraulic check',
      qualifications: [{ qualification: 'General', count: 1 }],
    };
    const { container, rerender } = render(
      <TaskFormFields
        form={{ ...base, parts: [{ partId: 'p1', quantity: '3' }] }}
        onChange={() => {}}
        qualifications={['General']}
        parts={[part]}
      />,
    );

    expect(screen.getByLabelText('Part quantity 1')).toHaveAttribute('max', '50');
    const stock = container.querySelector('.part-stock');
    expect(stock.textContent).toContain('In stock: 5');
    expect(stock.textContent).toContain('4 available (1 reserved)');
    expect(container.querySelector('.part-reorder')).toBeNull();

    rerender(
      <TaskFormFields
        form={{ ...base, parts: [{ partId: 'p1', quantity: '8' }] }}
        onChange={() => {}}
        qualifications={['General']}
        parts={[part]}
      />,
    );
    expect(container.querySelector('.part-reorder').textContent).toContain(
      'Needs reorder for 6 units (4 short + 2 reorder threshold)',
    );
  });
});

function mockFeasibility(result) {
  const calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url, options = {}) => {
      const target = String(url);
      if (target.includes('/auth/csrf')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ data: { token: 'test-token' } }),
        });
      }
      calls.push({ url: target, method: options.method ?? 'GET', body: options.body });
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ data: result }),
      });
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('FeasibilityPanel', () => {
  const draft = {
    title: 'Hydraulic check',
    description: '',
    durationMinutes: 60,
    windowStart: '2026-12-29T09:00:00+05:00',
    windowEnd: '2026-12-29T11:00:00+05:00',
    bayRequired: true,
    qualificationRequirements: [{ qualification: 'General', count: 1 }],
    parts: [{ partId: 'p1', requiredQty: 1 }],
  };

  it('shows feasible status with earliest slot, technicians, bays and part sufficiency from the preview endpoint', async () => {
    const calls = mockFeasibility({
      status: 'available',
      reasons: [],
      window: { startAt: draft.windowStart, endAt: draft.windowEnd },
      suggestedStartAt: '2026-12-29T09:00:00+05:00',
      eligibleTechnicians: [
        { id: 't1', name: 'Ayesha Khan', code: 'TEC-01' },
        { id: 't2', name: 'Bilal Ahmed', code: 'TEC-02' },
        { id: 't3', name: 'Sana Malik', code: 'TEC-03' },
        { id: 't4', name: 'Tariq Shah', code: 'TEC-04' },
      ],
      eligibleBays: [{ id: 'b1', name: 'Bay 1', code: 'BAY-01' }],
      parts: [
        { partId: 'p1', sku: 'P-205', requiredQty: 1, onHandQty: 5, reservedQty: 1, availableQty: 4, sufficient: true },
      ],
    });

    render(<FeasibilityPanel draft={draft} />);
    expect(await screen.findByText('Checking assignment…')).toBeInTheDocument();
    expect(await screen.findByText('Feasible', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.getByText(/29 Dec 2026, 9:00 AM/)).toBeInTheDocument();
    expect(screen.getByText(/Ayesha Khan/)).toBeInTheDocument();
    expect(screen.getByText(/and 1 more/)).toBeInTheDocument();
    expect(screen.getByText(/BAY-01/)).toBeInTheDocument();
    expect(screen.getByText('✓')).toBeInTheDocument();
    const chips = document.querySelectorAll('.feasibility-chip');
    expect(chips).toHaveLength(4);
    expect([...chips].every((chip) => chip.tagName === 'SPAN')).toBe(true);
    expect(screen.queryByText(/Tariq Shah/)).not.toBeInTheDocument();

    const more = screen.getByRole('button', { name: 'and 1 more' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(more);
    expect(screen.getByText(/Tariq Shah/)).toBeInTheDocument();
    expect(document.querySelectorAll('.feasibility-chip')).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(screen.queryByText(/Tariq Shah/)).not.toBeInTheDocument();
    expect(document.querySelectorAll('.feasibility-chip')).toHaveLength(4);

    await waitFor(() => {
      const preview = calls.find((call) => call.url.includes('/availability/feasibility'));
      expect(preview).toBeDefined();
      expect(preview.method).toBe('POST');
      const body = JSON.parse(preview.body);
      expect(body.durationMinutes).toBe(60);
      expect(body.qualificationRequirements).toEqual([{ qualification: 'General', count: 1 }]);
      expect(body.parts).toEqual([{ partId: 'p1', requiredQty: 1 }]);
    });
    expect(calls.filter((call) => call.url.includes('/availability/feasibility'))).toHaveLength(1);
  });

  it('shows conflict reasons for an infeasible draft and never blocks saving', async () => {
    mockFeasibility({
      status: 'conflict',
      reasons: ['Insufficient stock for part P-205: needs 1, 0 available'],
      window: { startAt: draft.windowStart, endAt: draft.windowEnd },
      suggestedStartAt: null,
      eligibleTechnicians: [],
      eligibleBays: [],
      parts: [
        { partId: 'p1', sku: 'P-205', requiredQty: 1, onHandQty: 0, reservedQty: 0, availableQty: 0, sufficient: false },
      ],
    });

    render(
      <div>
        <FeasibilityPanel draft={draft} />
        <button type="button">Save task</button>
      </div>,
    );

    expect(await screen.findByText('Conflict', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(screen.getByText(/Insufficient stock for part P-205/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save task' })).toBeEnabled();
    expect(screen.getByText('✗')).toBeInTheDocument();
  });
});

describe('AssignmentChip', () => {
  it('renders each assignment chip state', () => {
    const { rerender, container } = render(
      <AssignmentChip state="booked" at="2026-12-28T05:00:00.000Z" technician="Ayesha Khan" />,
    );
    expect(screen.getByText('Booked 28 Dec, 10:00 AM · Ayesha Khan')).toBeInTheDocument();
    expect(container.querySelector('.assignment-chip.is-booked')).toBeTruthy();

    rerender(<AssignmentChip state="proposed" at="2026-12-28T05:00:00.000Z" />);
    expect(screen.getByText('Proposed 28 Dec, 10:00 AM')).toBeInTheDocument();

    rerender(<AssignmentChip state="unassigned" />);
    expect(screen.getByText('Unassigned')).toBeInTheDocument();

    rerender(<AssignmentChip state="in_progress" progress={40} />);
    expect(screen.getByText('In progress · 40%')).toBeInTheDocument();

    rerender(<AssignmentChip state="completed" />);
    expect(screen.getByText('Completed')).toBeInTheDocument();
  });
});
