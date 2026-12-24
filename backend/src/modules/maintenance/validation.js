import { z } from 'zod';

import { idParamsSchema, objectIdSchema } from '../../shared/validation/common.js';
import {
  TASK_STATUSES,
  WORK_ORDER_STATUSES,
} from './model.js';

const optionalDate = z.coerce.date().optional();

const qualificationRequirementSchema = z.object({
  qualification: z.string().trim().min(1).max(80),
  count: z.number().int().min(1).max(20),
});

const partRequirementSchema = z.object({
  partId: objectIdSchema,
  requiredQty: z.number().int().min(1),
});

export const createTaskSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(2000).optional(),
    durationMinutes: z.number().int().min(1).max(10080),
    windowStart: optionalDate,
    windowEnd: optionalDate,
    bayRequired: z.boolean().optional(),
    qualificationRequirements: z.array(qualificationRequirementSchema).optional(),
    parts: z.array(partRequirementSchema).optional(),
  })
  .refine(
    (value) => !value.windowStart || !value.windowEnd || value.windowEnd > value.windowStart,
    { message: 'windowEnd must be after windowStart' },
  );

export const createWorkOrderSchema = z
  .object({
    clientId: objectIdSchema,
    aircraftId: objectIdSchema,
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(2000).optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    requestedStart: optionalDate,
    requestedEnd: optionalDate,
    tasks: z.array(createTaskSchema).max(20).optional(),
  })
  .refine(
    (value) =>
      !value.requestedStart ||
      !value.requestedEnd ||
      value.requestedEnd > value.requestedStart,
    { message: 'requestedEnd must be after requestedStart' },
  );

export const updateWorkOrderSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(2000).optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    requestedStart: optionalDate,
    requestedEnd: optionalDate,
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const workOrderStatusSchema = z.object({
  status: z.enum(WORK_ORDER_STATUSES),
});

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(2000).optional(),
    durationMinutes: z.number().int().min(1).max(10080).optional(),
    windowStart: optionalDate,
    windowEnd: optionalDate,
    bayRequired: z.boolean().optional(),
    qualificationRequirements: z.array(qualificationRequirementSchema).optional(),
    parts: z.array(partRequirementSchema).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const taskStatusSchema = z.object({
  status: z.enum(TASK_STATUSES),
  progressPercent: z.number().int().min(0).max(100).optional(),
});

export const prerequisitesSchema = z.object({
  prerequisites: z.array(objectIdSchema).max(50),
});

export const listWorkOrdersQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(WORK_ORDER_STATUSES).optional(),
  aircraftId: objectIdSchema.optional(),
  clientId: objectIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export const workOrderAvailabilityQuerySchema = z.object({
  workOrderIds: z
    .string()
    .trim()
    .min(1)
    .transform((value) => value.split(',').map((item) => item.trim()))
    .pipe(z.array(objectIdSchema).min(1).max(100)),
});

export const listTasksQuerySchema = z.object({
  status: z
    .string()
    .trim()
    .min(1)
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.enum(TASK_STATUSES)).min(1))
    .optional(),
  limit: z.coerce.number().int().min(1).max(2000).optional(),
});

export { idParamsSchema };
