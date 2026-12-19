import { z } from 'zod';

// A date-only input ("2026-12-19") means the whole day, not midnight.
const inclusiveDate = z.preprocess((value) => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return `${value}T23:59:59.999Z`;
  }
  return value;
}, z.coerce.date().optional());

const rangeSchema = z
  .object({
    from: z.coerce.date().optional(),
    to: inclusiveDate,
  })
  .refine((value) => !value.from || !value.to || value.to > value.from, {
    message: 'to must be after from',
  });

export const reportRangeSchema = rangeSchema;
