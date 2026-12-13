import { Router } from 'express';

import { requireAuth } from '../../shared/middleware/require-auth.js';
import { requireRole } from '../../shared/middleware/require-role.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import {
  createAircraftSchema,
  createClientSchema,
  idParamsSchema,
  listAircraftQuerySchema,
  listClientsQuerySchema,
  updateAircraftSchema,
  updateClientSchema,
} from './validation.js';

const manager = requireRole('manager', 'admin');

export const clientsRouter = Router();
export const aircraftRouter = Router();

clientsRouter.use(requireAuth);
clientsRouter.get('/', validate({ query: listClientsQuerySchema }), controller.listClients);
clientsRouter.post('/', manager, validate({ body: createClientSchema }), controller.createClient);
clientsRouter.get('/:id', validate({ params: idParamsSchema }), controller.getClient);
clientsRouter.patch(
  '/:id',
  manager,
  validate({ params: idParamsSchema, body: updateClientSchema }),
  controller.updateClient,
);
clientsRouter.post(
  '/:id/archive',
  manager,
  validate({ params: idParamsSchema }),
  controller.archiveClient,
);

aircraftRouter.use(requireAuth);
aircraftRouter.get('/', validate({ query: listAircraftQuerySchema }), controller.listAircraft);
aircraftRouter.post('/', manager, validate({ body: createAircraftSchema }), controller.createAircraft);
aircraftRouter.get('/:id', validate({ params: idParamsSchema }), controller.getAircraft);
aircraftRouter.patch(
  '/:id',
  manager,
  validate({ params: idParamsSchema, body: updateAircraftSchema }),
  controller.updateAircraft,
);
aircraftRouter.post(
  '/:id/archive',
  manager,
  validate({ params: idParamsSchema }),
  controller.archiveAircraft,
);
