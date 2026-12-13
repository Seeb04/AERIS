import { z } from 'zod';

import { idParamsSchema, objectIdSchema } from '../../shared/validation/common.js';
import { PAYMENT_METHODS } from './model.js';

const lineSchema = z.object({
  lineType: z.enum(['labor', 'parts', 'additional']),
  description: z.string().trim().min(2).max(200),
  quantity: z.number().positive(),
  unitRateMinor: z.number().int().min(0),
  partId: objectIdSchema.optional(),
  taskId: objectIdSchema.optional(),
});

export const createInvoiceSchema = z.object({
  workOrderId: objectIdSchema,
  lines: z.array(lineSchema).max(100).optional(),
  dueDate: z.coerce.date().optional(),
  notes: z.string().trim().max(2000).optional(),
  currency: z.string().trim().length(3).optional(),
});

export const updateInvoiceSchema = z
  .object({
    lines: z.array(lineSchema).max(100).optional(),
    dueDate: z.coerce.date().optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const recordPaymentSchema = z.object({
  amountMinor: z.number().int().min(1),
  method: z.enum(PAYMENT_METHODS),
  receivedAt: z.coerce.date().optional(),
  reference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(500).optional(),
});

export const listInvoicesQuerySchema = z.object({
  status: z
    .enum(['draft', 'issued', 'void', 'unpaid', 'partially_paid', 'paid', 'overdue'])
    .optional(),
  clientId: objectIdSchema.optional(),
  workOrderId: objectIdSchema.optional(),
  search: z.string().trim().max(120).optional(),
});

export const suggestionsQuerySchema = z.object({
  workOrderId: objectIdSchema,
});

export { idParamsSchema };
