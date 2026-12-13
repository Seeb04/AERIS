import { Router } from 'express';

import { requireAuth } from '../../shared/middleware/require-auth.js';
import { requireRole } from '../../shared/middleware/require-role.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import {
  availabilityQuerySchema,
  bookingsQuerySchema,
  createResourceSchema,
  idParamsSchema,
  listResourcesQuerySchema,
  updateResourceSchema,
} from './validation.js';

const manager = requireRole('manager', 'admin');

export const resourcesRouter = Router();
export const referenceRouter = Router();

resourcesRouter.use(requireAuth);
resourcesRouter.get('/', validate({ query: listResourcesQuerySchema }), controller.list);
resourcesRouter.get(
  '/availability',
  validate({ query: availabilityQuerySchema }),
  controller.availability,
);
resourcesRouter.get(
  '/:id/bookings',
  validate({ params: idParamsSchema, query: bookingsQuerySchema }),
  controller.bookings,
);
resourcesRouter.post('/', manager, validate({ body: createResourceSchema }), controller.create);
resourcesRouter.get('/:id', validate({ params: idParamsSchema }), controller.detail);
resourcesRouter.patch(
  '/:id',
  manager,
  validate({ params: idParamsSchema, body: updateResourceSchema }),
  controller.update,
);
resourcesRouter.post(
  '/:id/deactivate',
  manager,
  validate({ params: idParamsSchema }),
  controller.deactivate,
);

referenceRouter.use(requireAuth);
referenceRouter.get('/qualifications', controller.qualifications);
