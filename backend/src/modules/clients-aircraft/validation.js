import { z } from 'zod';

import {
  emailSchema,
  idParamsSchema,
  objectIdSchema,
} from '../../shared/validation/common.js';

const booleanQuery = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

const optionalEmail = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  emailSchema.optional(),
);

const optionalText = (max) => z.string().trim().max(max).optional();

export const createClientSchema = z.object({
  type: z.enum(['organization', 'individual']),
  displayName: z.string().trim().min(2).max(160),
  organizationName: optionalText(160),
  contactName: optionalText(120),
  email: optionalEmail,
  phone: optionalText(40),
  billingAddress: optionalText(500),
  notes: optionalText(2000),
});

export const updateClientSchema = createClientSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const listClientsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  type: z.enum(['organization', 'individual']).optional(),
  includeArchived: booleanQuery,
});

export const createAircraftSchema = z.object({
  registration: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{3,16}$/, 'Registration must be 3–16 letters, digits or hyphens'),
  manufacturer: z.string().trim().min(2).max(80),
  model: z.string().trim().min(1).max(80),
  serialNumber: optionalText(80),
  clientId: objectIdSchema,
  modelTags: z.array(z.string().trim().min(1).max(80)).optional(),
  notes: optionalText(2000),
});

export const updateAircraftSchema = createAircraftSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const listAircraftQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  clientId: objectIdSchema.optional(),
  includeArchived: booleanQuery,
});

export { idParamsSchema };
