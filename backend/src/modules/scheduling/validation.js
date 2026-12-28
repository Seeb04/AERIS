import { z } from 'zod';

import { idParamsSchema, objectIdSchema } from '../../shared/validation/common.js';

const horizonSchema = z
  .object({
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
  })
  .refine((value) => value.endAt > value.startAt, {
    message: 'horizon.endAt must be after startAt',
  })
  .refine(
    (value) => value.endAt - value.startAt <= 60 * 24 * 60 * 60 * 1000,
    { message: 'The horizon cannot exceed 60 days' },
  );

const limitsSchema = z.object({
  maxStates: z.number().int().min(1).optional(),
  maxRuntimeMs: z.number().int().min(1).optional(),
  slotRadiusSlots: z.number().int().min(0).nullable().optional(),
  maxDomain: z.number().int().min(1).optional(),
});

export const createProposalSchema = z.object({
  workOrderIds: z.array(objectIdSchema).max(50).optional(),
  horizon: horizonSchema.optional(),
  slotMinutes: z.number().int().min(15).max(60).optional(),
  limits: limitsSchema.optional(),
});

export const approveSchema = z.object({
  version: z.number().int().min(1),
});

export const repairSchema = z.object({
  affectedTaskIds: z.array(objectIdSchema).min(1).max(50),
  conflict: z
    .object({
      description: z.string().trim().max(500).optional(),
    })
    .optional(),
  horizon: horizonSchema.optional(),
  slotMinutes: z.number().int().min(15).max(60).optional(),
  limits: limitsSchema.optional(),
});

export const listSchedulesQuerySchema = z.object({
  status: z
    .string()
    .trim()
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.enum(['proposed', 'approved', 'rejected', 'superseded'])).min(1))
    .optional(),
  kind: z.enum(['initial', 'repair', 'manual']).optional(),
  taskId: objectIdSchema.optional(),
});

export const manualProposalSchema = z
  .object({
    taskId: objectIdSchema,
    technicianId: objectIdSchema,
    activityCategoryId: objectIdSchema,
    bayId: objectIdSchema.nullable().optional(),
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
  })
  .refine((value) => value.endAt > value.startAt, {
    message: 'endAt must be after startAt',
  });

export const assignmentParamsSchema = z.object({
  id: objectIdSchema,
  taskId: objectIdSchema,
});

export const rescheduleAssignmentSchema = z
  .object({
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
  })
  .refine((value) => value.endAt > value.startAt, {
    message: 'endAt must be after startAt',
  });

export const manualAssignmentSchema = z
  .object({
    taskId: objectIdSchema,
    technicianIds: z.array(objectIdSchema).min(1).max(20),
    bayId: objectIdSchema.nullable().optional(),
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
  })
  .refine((value) => value.endAt > value.startAt, {
    message: 'endAt must be after startAt',
  });

export const feasibilitySchema = z
  .object({
    durationMinutes: z.number().int().min(1).max(10080),
    windowStart: z.coerce.date().nullable().optional(),
    windowEnd: z.coerce.date().nullable().optional(),
    bayRequired: z.boolean().optional().default(false),
    qualificationRequirements: z
      .array(
        z.object({
          qualification: z.string().trim().min(1).max(80),
          count: z.number().int().min(1).max(20),
        }),
      )
      .min(1)
      .max(20),
    parts: z
      .array(
        z.object({
          partId: objectIdSchema,
          requiredQty: z.number().int().min(1),
        }),
      )
      .max(50)
      .optional(),
    excludeTaskId: objectIdSchema.optional(),
  })
  .superRefine((value, ctx) => {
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
    if (!hasStart) {
      return;
    }
    if (value.windowEnd <= value.windowStart) {
      ctx.addIssue({
        code: 'custom',
        path: ['windowEnd'],
        message: 'windowEnd must be after windowStart',
      });
      return;
    }
    if (value.windowEnd - value.windowStart < value.durationMinutes * 60000) {
      ctx.addIssue({
        code: 'custom',
        path: ['windowEnd'],
        message: 'The window must be at least as long as the task duration',
      });
    }
  });

export { idParamsSchema };
