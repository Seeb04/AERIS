import { z } from 'zod';

import {
  idParamsSchema,
  timeRangeSchema,
  workingHoursSchema,
} from '../../shared/validation/common.js';

const booleanQuery = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

export const createResourceSchema = z.object({
  type: z.enum(['technician', 'bay']),
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{2,24}$/, 'Code must be 2–24 letters, digits or hyphens'),
  name: z.string().trim().min(2).max(120),
  qualifications: z.array(z.string().trim().min(1).max(80)).optional(),
  workingHours: z.array(workingHoursSchema).optional(),
  unavailability: z.array(timeRangeSchema).optional(),
  location: z.string().trim().max(120).optional(),
  capacity: z.number().int().min(0).optional(),
});

export const updateResourceSchema = createResourceSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const listResourcesQuerySchema = z.object({
  type: z.enum(['technician', 'bay']).optional(),
  search: z.string().trim().max(120).optional(),
  includeInactive: booleanQuery,
});

export const availabilityQuerySchema = z
  .object({
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
    qualification: z.string().trim().max(80).optional(),
    type: z.enum(['technician', 'bay']).optional(),
  })
  .refine((value) => value.endAt > value.startAt, {
    message: 'endAt must be after startAt',
  });

export const bookingsQuerySchema = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .refine((value) => !value.from || !value.to || value.to > value.from, {
    message: 'to must be after from',
  });

export { idParamsSchema };
