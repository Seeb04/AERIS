import { z } from 'zod';

import { ROLES, USER_STATUSES } from './model.js';

export const emailSchema = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
  z.email(),
);

export const createUserSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: emailSchema,
  password: z.string().min(10).max(128),
  role: z.enum(ROLES),
  technicianId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
});

export const updateUserSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    role: z.enum(ROLES).optional(),
    status: z.enum(USER_STATUSES).optional(),
    technicianId: z.string().regex(/^[a-f\d]{24}$/i).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one field is required',
  });

export const resetPasswordSchema = z.object({
  newPassword: z.string().min(10).max(128),
});

export const listUsersQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  role: z.enum(ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
});

export const idParamsSchema = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid identifier'),
});

export const activityCategorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  qualification: z.string().trim().max(80).optional(),
});
