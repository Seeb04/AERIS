import { Router } from 'express';
import { z } from 'zod';

import { requireAuth } from '../../shared/middleware/require-auth.js';
import { requireRole } from '../../shared/middleware/require-role.js';
import { validate } from '../../shared/middleware/validate.js';

import * as controller from './controller.js';
import {
  createTaskSchema,
  createWorkOrderSchema,
  idParamsSchema,
  listTasksQuerySchema,
  listWorkOrdersQuerySchema,
  prerequisitesSchema,
  progressSchema,
  taskStatusSchema,
  updateTaskSchema,
  updateWorkOrderSchema,
  workOrderAvailabilityQuerySchema,
  workOrderStatusSchema,
} from './validation.js';

const manager = requireRole('manager', 'admin');

const activityQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(1000).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export const workOrdersRouter = Router();
export const tasksRouter = Router();

workOrdersRouter.use(requireAuth);
workOrdersRouter.get('/', validate({ query: listWorkOrdersQuerySchema }), controller.listWorkOrders);
workOrdersRouter.post(
  '/',
  manager,
  validate({ body: createWorkOrderSchema }),
  controller.createWorkOrder,
);
workOrdersRouter.get(
  '/availability',
  validate({ query: workOrderAvailabilityQuerySchema }),
  controller.availabilityBatch,
);
workOrdersRouter.get('/:id', validate({ params: idParamsSchema }), controller.getWorkOrder);
workOrdersRouter.get(
  '/:id/activity',
  validate({ params: idParamsSchema, query: activityQuerySchema }),
  controller.activity,
);
workOrdersRouter.get(
  '/:id/availability',
  validate({ params: idParamsSchema }),
  controller.availability,
);
workOrdersRouter.patch(
  '/:id',
  manager,
  validate({ params: idParamsSchema, body: updateWorkOrderSchema }),
  controller.updateWorkOrder,
);
workOrdersRouter.post(
  '/:id/status',
  manager,
  validate({ params: idParamsSchema, body: workOrderStatusSchema }),
  controller.transitionWorkOrder,
);
workOrdersRouter.post(
  '/:id/reschedule',
  manager,
  validate({ params: idParamsSchema }),
  controller.rescheduleWorkOrder,
);
workOrdersRouter.get('/:id/tasks', validate({ params: idParamsSchema }), controller.listTasks);
workOrdersRouter.post(
  '/:id/tasks',
  manager,
  validate({ params: idParamsSchema, body: createTaskSchema }),
  controller.createTask,
);

tasksRouter.use(requireAuth);
tasksRouter.get('/mine', controller.myTasks);
tasksRouter.get('/', manager, validate({ query: listTasksQuerySchema }), controller.listAllTasks);
tasksRouter.get('/:id', validate({ params: idParamsSchema }), controller.getTask);
tasksRouter.patch(
  '/:id',
  manager,
  validate({ params: idParamsSchema, body: updateTaskSchema }),
  controller.updateTask,
);
tasksRouter.patch(
  '/:id/progress',
  requireRole('manager', 'admin', 'technician'),
  validate({ params: idParamsSchema, body: progressSchema }),
  controller.updateTaskProgress,
);
tasksRouter.post(
  '/:id/status',
  validate({ params: idParamsSchema, body: taskStatusSchema }),
  controller.transitionTask,
);
tasksRouter.post(
  '/:id/prerequisites',
  manager,
  validate({ params: idParamsSchema, body: prerequisitesSchema }),
  controller.setPrerequisites,
);
