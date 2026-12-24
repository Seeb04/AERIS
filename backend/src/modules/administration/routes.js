import { Router } from 'express';

import { requireAuth } from '../../shared/middleware/require-auth.js';
import { requireRole } from '../../shared/middleware/require-role.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import {
  activityCategorySchema,
  createUserSchema,
  idParamsSchema,
  listUsersQuerySchema,
  resetPasswordSchema,
  updateUserSchema,
} from './validation.js';

export const usersRouter = Router();
export const auditRouter = Router();
export const referenceAdminRouter = Router();

usersRouter.use(requireAuth, requireRole('admin'));

usersRouter.get('/', validate({ query: listUsersQuerySchema }), controller.list);
usersRouter.post('/', validate({ body: createUserSchema }), controller.create);
usersRouter.get('/:id', validate({ params: idParamsSchema }), controller.detail);
usersRouter.patch(
  '/:id',
  validate({ params: idParamsSchema, body: updateUserSchema }),
  controller.update,
);
usersRouter.post(
  '/:id/disable',
  validate({ params: idParamsSchema }),
  controller.disable,
);
usersRouter.post(
  '/:id/role-request/approve',
  validate({ params: idParamsSchema }),
  controller.approveRoleRequest,
);
usersRouter.post(
  '/:id/role-request/reject',
  validate({ params: idParamsSchema }),
  controller.rejectRoleRequest,
);
usersRouter.post(
  '/:id/reset-password',
  validate({ params: idParamsSchema, body: resetPasswordSchema }),
  controller.reset,
);

auditRouter.use(requireAuth, requireRole('admin'));
auditRouter.get('/', controller.auditLogs);

referenceAdminRouter.use(requireAuth);
referenceAdminRouter.get('/activity-categories', controller.activityCategories);
referenceAdminRouter.post(
  '/activity-categories',
  requireRole('admin'),
  validate({ body: activityCategorySchema }),
  controller.createActivityCategoryHandler,
);
