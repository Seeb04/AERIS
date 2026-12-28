import { z } from 'zod';

import { emailSchema } from '../administration/validation.js';
import { ROLES } from '../administration/model.js';

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const debugLoginSchema = z.object({
  key: z.string().min(1).max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(10).max(128),
});

export const changeEmailSchema = z.object({
  newEmail: emailSchema,
  currentPassword: z.string().min(1).max(128),
});

export const signupSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: emailSchema,
  password: z.string().min(10).max(128),
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16).max(256),
});

export const resendVerificationSchema = z.object({
  email: emailSchema,
});

export const roleRequestSchema = z.object({
  role: z.enum(ROLES),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16).max(256),
  newPassword: z.string().min(10).max(128),
});
