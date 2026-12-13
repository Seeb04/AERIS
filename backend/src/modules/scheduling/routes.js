import { Router } from 'express';

import { requireAuth } from '../../shared/middleware/require-auth.js';
import { requireRole } from '../../shared/middleware/require-role.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import {
  approveSchema,
  createProposalSchema,
  idParamsSchema,
  listSchedulesQuerySchema,
  manualProposalSchema,
  repairSchema,
} from './validation.js';

const manager = requireRole('manager', 'admin');

export const schedulesRouter = Router();

schedulesRouter.use(requireAuth);
schedulesRouter.get('/', manager, validate({ query: listSchedulesQuerySchema }), controller.list);
schedulesRouter.post(
  '/proposals',
  manager,
  validate({ body: createProposalSchema }),
  controller.propose,
);
schedulesRouter.post(
  '/manual-proposals',
  manager,
  validate({ body: manualProposalSchema }),
  controller.manualProposal,
);
schedulesRouter.get('/:id', manager, validate({ params: idParamsSchema }), controller.detail);
schedulesRouter.post(
  '/:id/approve',
  manager,
  validate({ params: idParamsSchema, body: approveSchema }),
  controller.approve,
);
schedulesRouter.post(
  '/:id/reject',
  manager,
  validate({ params: idParamsSchema }),
  controller.reject,
);
schedulesRouter.post(
  '/:id/repair-proposals',
  manager,
  validate({ params: idParamsSchema, body: repairSchema }),
  controller.repair,
);
