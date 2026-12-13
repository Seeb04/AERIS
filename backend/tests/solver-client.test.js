import { describe, expect, it } from 'vitest';

import { runSolver, SolverError } from '../src/modules/scheduling/solverClient.js';

const feasibleRequest = {
  requestId: 'backend-smoke',
  mode: 'csp',
  slotMinutes: 30,
  horizon: {
    startAt: '2026-12-14T03:00:00Z',
    endAt: '2026-12-14T13:00:00Z',
  },
  tasks: [
    {
      id: 'T1',
      workOrderId: 'WO-0001',
      durationMinutes: 60,
      window: {
        startAt: '2026-12-14T03:00:00Z',
        endAt: '2026-12-14T13:00:00Z',
      },
      prerequisites: [],
      qualificationRequirements: [{ qualification: 'general', count: 1 }],
      bayRequired: false,
      parts: [],
    },
  ],
  technicians: [
    {
      id: 'tech-1',
      name: 'Ayesha Khan',
      qualifications: ['general'],
      workingHours: [{ dayOfWeek: 0, startMinute: 480, endMinute: 1080 }],
      unavailability: [],
    },
  ],
  bays: [],
  parts: [],
  baselineAssignments: [],
  affectedTaskIds: [],
};

describe('python solver client', () => {
  it('round-trips a feasible request through the real solver', async () => {
    const result = await runSolver(feasibleRequest, { timeoutMs: 30000 });

    expect(result.status).toBe('feasible');
    expect(result.assignments).toHaveLength(1);
    expect(result.metrics.statesExplored).toBeGreaterThan(0);
  });

  it('maps a contract violation to a 400 solver error', async () => {
    await expect(
      runSolver({ requestId: 'bad', horizon: {} }, { timeoutMs: 30000 }),
    ).rejects.toMatchObject({ code: 'invalid_solver_input', status: 400 });
  });

  it('reports an unavailable interpreter cleanly', async () => {
    await expect(
      runSolver(feasibleRequest, { pythonBin: 'definitely-not-python', timeoutMs: 5000 }),
    ).rejects.toBeInstanceOf(SolverError);
  });
});
