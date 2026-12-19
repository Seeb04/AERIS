import { z } from 'zod';

import { idParamsSchema } from '../../shared/validation/common.js';

const booleanQuery = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

const quantity = z.number().int().min(0);
const price = z.number().int().min(0);
const page = z.coerce.number().int().min(0).optional();

export const createPartSchema = z.object({
  sku: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{2,40}$/, 'SKU must be 2–40 letters, digits or hyphens'),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional(),
  unit: z.string().trim().min(1).max(24).optional(),
  storageLocation: z.string().trim().max(120).optional(),
  onHandQty: quantity.optional(),
  reservedQty: quantity.optional(),
  reorderThreshold: quantity.optional(),
  purchaseCostMinor: price.optional(),
  currency: z.string().trim().length(3).optional(),
  modelTags: z.array(z.string().trim().min(1).max(80)).optional(),
  isBillable: z.boolean().optional(),
});

export const updatePartSchema = createPartSchema
  .omit({ onHandQty: true, reservedQty: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const listPartsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  condition: z.enum(['low', 'out', 'in']).optional(),
  includeArchived: booleanQuery,
  limit: z.coerce.number().int().min(1).max(1000).optional(),
  offset: page,
});

export const receiptSchema = z.object({
  quantity: z.number().int().min(1),
  note: z.string().trim().max(500).optional(),
});

const issueShape = {
  partId: z.string().regex(/^[a-f\d]{24}$/i),
  quantity: z.number().int().min(1),
  workOrderId: z.string().regex(/^[a-f\d]{24}$/i),
  taskId: z.string().regex(/^[a-f\d]{24}$/i),
  note: z.string().trim().max(500).optional(),
};

export const issueSchema = z.object(issueShape);
export const reservationSchema = z.object(issueShape);

export const releaseSchema = z.object({
  partId: z.string().regex(/^[a-f\d]{24}$/i),
  workOrderId: z.string().regex(/^[a-f\d]{24}$/i),
  taskId: z.string().regex(/^[a-f\d]{24}$/i),
  quantity: z.number().int().min(1).optional(),
  note: z.string().trim().max(500).optional(),
});

export const movementQuerySchema = z.object({
  partId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  taskId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  type: z.enum(['receipt', 'issue', 'reservation', 'release', 'adjustment']).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export { idParamsSchema };
