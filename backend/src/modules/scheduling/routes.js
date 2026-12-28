import { Router } from 'express';

import { requireAuth } from '../../shared/middleware/require-auth.js';
import { requireRole } from '../../shared/middleware/require-role.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import {
  approveSchema,
  assignmentParamsSchema,
  createProposalSchema,
  feasibilitySchema,
  idParamsSchema,
  listSchedulesQuerySchema,
  manualAssignmentSchema,
  manualProposalSchema,
  repairSchema,
  rescheduleAssignmentSchema,
} from './validation.js';

const manager = requireRole('manager', 'admin');

// Read-only feasibility preview. Authenticated only, so the viewer role can use it too.
export const availabilityRouter = Router();
availabilityRouter.use(requireAuth);
availabilityRouter.post(
  '/feasibility',
  validate({ body: feasibilitySchema }),
  controller.feasibility,
);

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
schedulesRouter.post(
  '/manual-assignments',
  manager,
  validate({ body: manualAssignmentSchema }),
  controller.manualAssignment,
);
schedulesRouter.patch(
  '/:id/assignments/:taskId',
  manager,
  validate({ params: assignmentParamsSchema, body: rescheduleAssignmentSchema }),
  controller.rescheduleAssignment,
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
