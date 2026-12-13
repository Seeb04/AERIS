import { Router } from 'express';

import { requireAuth } from '../../shared/middleware/require-auth.js';
import { requireRole } from '../../shared/middleware/require-role.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import { reportRangeSchema } from './validation.js';

const manager = requireRole('manager', 'admin');
const financeAccess = requireRole('manager', 'inventory_finance', 'admin');

export const reportsRouter = Router();

reportsRouter.use(requireAuth);
reportsRouter.get('/dashboard', manager, controller.dashboard);
reportsRouter.get(
  '/maintenance',
  manager,
  validate({ query: reportRangeSchema }),
  controller.maintenance,
);
reportsRouter.get(
  '/inventory',
  financeAccess,
  validate({ query: reportRangeSchema }),
  controller.inventory,
);
reportsRouter.get('/finance', financeAccess, controller.finance);
reportsRouter.get(
  '/workload',
  manager,
  validate({ query: reportRangeSchema }),
  controller.workload,
);
