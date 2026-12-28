import { z } from 'zod';

import { idParamsSchema, objectIdSchema } from '../../shared/validation/common.js';
import {
  TASK_STATUSES,
  WORK_ORDER_STATUSES,
} from './model.js';

// z.null() must come first: z.coerce.date() would turn null into the epoch date.
const nullableDate = z.union([z.null(), z.coerce.date()]).optional();

const qualificationRequirementSchema = z.object({
  qualification: z.string().trim().min(1).max(80),
  count: z.number().int().min(1).max(20),
});

const QUALIFICATION_SLOTS_MAX = 20;

const qualificationRequirementsSchema = z
  .array(qualificationRequirementSchema)
  .min(1)
  .superRefine((requirements, ctx) => {
    const seen = new Set();
    let total = 0;
    requirements.forEach((requirement, index) => {
      if (seen.has(requirement.qualification)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'qualification'],
          message: 'Each qualification can be listed only once',
        });
      }
      seen.add(requirement.qualification);
      total += requirement.count;
    });
    if (total > QUALIFICATION_SLOTS_MAX) {
      ctx.addIssue({
        code: 'custom',
        message: 'Total qualification slots cannot exceed 20',
      });
    }
  });

const PART_REQUIREMENT_MAX = 50;

const partRequirementSchema = z.object({
  partId: objectIdSchema,
  requiredQty: z.number().int().min(1).max(PART_REQUIREMENT_MAX),
});

const partsArraySchema = z.array(partRequirementSchema).superRefine((parts, ctx) => {
  const seen = new Set();
  parts.forEach((part, index) => {
    const id = String(part.partId).toLowerCase();
    if (seen.has(id)) {
      ctx.addIssue({
        code: 'custom',
        path: [index, 'partId'],
        message: 'Each part can be listed only once',
      });
    }
    seen.add(id);
  });
});

function checkWindowPair(value, ctx) {
  const hasStart = value.windowStart !== undefined && value.windowStart !== null;
  const hasEnd = value.windowEnd !== undefined && value.windowEnd !== null;
  if (hasStart !== hasEnd) {
    ctx.addIssue({
      code: 'custom',
      path: ['windowEnd'],
      message: 'windowStart and windowEnd must be provided together',
    });
    return;
  }
  if (hasStart && hasEnd && value.windowEnd <= value.windowStart) {
    ctx.addIssue({
      code: 'custom',
      path: ['windowEnd'],
      message: 'windowEnd must be after windowStart',
    });
  }
}

function checkRequestedWindowPair(value, ctx) {
  const hasStart = value.requestedStart !== undefined && value.requestedStart !== null;
  const hasEnd = value.requestedEnd !== undefined && value.requestedEnd !== null;
  if (hasStart !== hasEnd) {
    ctx.addIssue({
      code: 'custom',
      path: ['requestedEnd'],
      message: 'requestedStart and requestedEnd must be provided together',
    });
    return;
  }
  if (hasStart && hasEnd && value.requestedEnd <= value.requestedStart) {
    ctx.addIssue({
      code: 'custom',
      path: ['requestedEnd'],
      message: 'requestedEnd must be after requestedStart',
    });
  }
}

export const createTaskSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(2000).optional(),
    durationMinutes: z.number().int().min(1).max(10080),
    windowStart: nullableDate,
    windowEnd: nullableDate,
    bayRequired: z.boolean().optional(),
    qualificationRequirements: qualificationRequirementsSchema,
    parts: partsArraySchema.optional(),
  })
  .superRefine(checkWindowPair);

export const createWorkOrderSchema = z
  .object({
    clientId: objectIdSchema,
    aircraftId: objectIdSchema,
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(2000).optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    requestedStart: nullableDate,
    requestedEnd: nullableDate,
    tasks: z.array(createTaskSchema).max(20).optional(),
  })
  .superRefine(checkRequestedWindowPair);

export const updateWorkOrderSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(2000).optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    requestedStart: nullableDate,
    requestedEnd: nullableDate,
  })
  .superRefine(checkRequestedWindowPair)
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
    windowStart: nullableDate,
    windowEnd: nullableDate,
    bayRequired: z.boolean().optional(),
    qualificationRequirements: qualificationRequirementsSchema.optional(),
    parts: partsArraySchema.optional(),
  })
  .superRefine(checkWindowPair)
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const taskStatusSchema = z.object({
  status: z.enum(TASK_STATUSES),
  progressPercent: z.number().int().min(0).max(100).optional(),
});

export const progressSchema = z.object({
  progressPercent: z.number().int().min(1).max(99),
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
