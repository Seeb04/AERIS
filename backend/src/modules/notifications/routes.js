import { Router } from 'express';

import { requireAuth } from '../../shared/middleware/require-auth.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import { notificationIdParamsSchema } from './validation.js';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);
notificationsRouter.get('/', controller.list);
notificationsRouter.post('/read-all', controller.readAll);
notificationsRouter.post(
  '/:id/read',
  validate({ params: notificationIdParamsSchema }),
  controller.read,
);
