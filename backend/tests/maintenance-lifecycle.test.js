import { describe, expect, it, vi } from 'vitest';

import { syncWorkOrderStatusesForTasks } from '../src/modules/maintenance/lifecycle.js';
import { Task, WorkOrder } from '../src/modules/maintenance/model.js';

function thenable(value) {
  return {
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    },
  };
}

describe('syncWorkOrderStatusesForTasks', () => {
  it('syncs work orders one at a time so the same session is not used concurrently', async () => {
    const taskQuery = {
      select: () => taskQuery,
      session: () => taskQuery,
      then: (resolve, reject) =>
        Promise.resolve([{ workOrderId: 'wo-1' }, { workOrderId: 'wo-2' }]).then(resolve, reject),
    };
    const findTasks = vi.spyOn(Task, 'find').mockReturnValue(taskQuery);

    let inFlight = 0;
    let maxInFlight = 0;
    const findWorkOrder = vi.spyOn(WorkOrder, 'findById').mockImplementation(() => {
      const query = {
        session: () => query,
        then: (resolve, reject) => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          return new Promise((done) => {
            setTimeout(() => {
              inFlight -= 1;
              done({ status: 'completed' });
            }, 10);
          }).then(resolve, reject);
        },
      };
      return query;
    });

    try {
      const statuses = await syncWorkOrderStatusesForTasks(['t1', 't2'], { fakeSession: true });
      expect(maxInFlight).toBe(1);
      expect(statuses).toEqual(['completed', 'completed']);
    } finally {
      findTasks.mockRestore();
      findWorkOrder.mockRestore();
    }
  });
});
