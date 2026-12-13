import { Router } from 'express';

import { requireAuth } from '../../shared/middleware/require-auth.js';
import { requireRole } from '../../shared/middleware/require-role.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import {
  createPartSchema,
  idParamsSchema,
  issueSchema,
  listPartsQuerySchema,
  movementQuerySchema,
  receiptSchema,
  releaseSchema,
  reservationSchema,
  updatePartSchema,
} from './validation.js';

const canWrite = requireRole('manager', 'inventory_finance', 'admin');

export const partsRouter = Router();
export const inventoryRouter = Router();

partsRouter.use(requireAuth);
partsRouter.get('/', validate({ query: listPartsQuerySchema }), controller.list);
partsRouter.post('/', canWrite, validate({ body: createPartSchema }), controller.create);
partsRouter.get('/:id', validate({ params: idParamsSchema }), controller.detail);
partsRouter.patch(
  '/:id',
  canWrite,
  validate({ params: idParamsSchema, body: updatePartSchema }),
  controller.update,
);
partsRouter.post(
  '/:id/archive',
  canWrite,
  validate({ params: idParamsSchema }),
  controller.archive,
);
partsRouter.post(
  '/:id/receipts',
  canWrite,
  validate({ params: idParamsSchema, body: receiptSchema }),
  controller.receive,
);

inventoryRouter.use(requireAuth);
inventoryRouter.get('/demand', controller.demand);
inventoryRouter.get(
  '/movements',
  validate({ query: movementQuerySchema }),
  controller.movements,
);
inventoryRouter.post('/issues', canWrite, validate({ body: issueSchema }), controller.issue);
inventoryRouter.post(
  '/reservations',
  canWrite,
  validate({ body: reservationSchema }),
  controller.reserve,
);
inventoryRouter.post(
  '/reservations/release',
  canWrite,
  validate({ body: releaseSchema }),
  controller.release,
);
