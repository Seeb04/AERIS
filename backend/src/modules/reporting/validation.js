import { z } from 'zod';

const rangeSchema = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .refine((value) => !value.from || !value.to || value.to > value.from, {
    message: 'to must be after from',
  });

export const reportRangeSchema = rangeSchema;
