import mongoose from 'mongoose';

import { env } from '../../config/env.js';
import { AppError } from '../../shared/errors/app-error.js';
import { emailChangeEmail, passwordResetEmail, verificationEmail } from '../../shared/mail/templates.js';
import { hashToken, issueToken, matchesToken } from '../../shared/mail/tokens.js';
import { hashPassword, verifyPassword } from '../../shared/security/password.js';
import { recordAudit } from '../administration/audit.js';
import { User } from '../administration/model.js';

const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;

function invalidCredentials() {
  return new AppError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
}

function appUrl(path) {
  return `${env.CLIENT_ORIGIN.replace(/\/+$/, '')}${path}`;
}

async function sendVerification(user, token, request) {
  const message = verificationEmail({
    name: user.name,
    link: appUrl(`/verify-email?token=${token}`),
  });
  return request.app.locals.mailer.sendMail({ to: user.email, ...message });
}

const DEV_DEBUG_LOGIN_KEY = 'inkypinkyponky';
const DEV_DEBUG_LOGIN_EMAIL = 'haseeb@gmail.com';

function debugLoginSettings() {
  if (env.NODE_ENV === 'production') {
    if (!env.DEBUG_LOGIN_KEY || !env.DEBUG_LOGIN_EMAIL) {
      return null;
    }
    return { key: env.DEBUG_LOGIN_KEY, email: env.DEBUG_LOGIN_EMAIL };
  }
  return {
    key: env.DEBUG_LOGIN_KEY ?? DEV_DEBUG_LOGIN_KEY,
    email: env.DEBUG_LOGIN_EMAIL ?? DEV_DEBUG_LOGIN_EMAIL,
  };
}

export async function debugLogin({ key }, request) {
  const settings = debugLoginSettings();
  if (!settings) {
    throw new AppError('NOT_FOUND', 'Debug login is not enabled', 404);
  }
  if (String(key ?? '') !== settings.key) {
    throw new AppError('INVALID_DEBUG_KEY', 'That key is not right', 403);
  }
  const user = await User.findOne({ email: settings.email });
  if (!user || user.status !== 'active') {
    throw new AppError(
      'INVALID_CREDENTIALS',
      'The debug account is not available',
      404,
    );
  }
  user.lastLoginAt = new Date();
  await user.save();
  await recordAudit({
    actor: user,
    action: 'auth.debug_login',
    entityType: 'user',
    entityId: user.id,
    metadata: { email: user.email },
    request,
  });
  return user;
}

export async function authenticate({ email, password }, request) {
  const user = await User.findOne({ email }).select('+emailVerificationTokenHash');
  if (!user) {
    throw invalidCredentials();
  }
  const matches = await verifyPassword(user.passwordHash, password);
  if (!matches) {
    throw invalidCredentials();
  }
  if (!user.emailVerifiedAt && user.emailVerificationTokenHash) {
    throw new AppError(
      'EMAIL_NOT_VERIFIED',
      'Verify your email address before signing in',
      403,
    );
  }
  if (user.status !== 'active') {
    throw invalidCredentials();
  }

  user.lastLoginAt = new Date();
  await user.save();
  await recordAudit({
    actor: user,
    action: 'auth.login',
    entityType: 'user',
    entityId: user.id,
    metadata: { email: user.email },
    request,
  });
  return user;
}

export async function signup({ name, email, password }, request) {
  const existing = await User.findOne({ email });
  if (existing) {
    throw new AppError('EMAIL_IN_USE', 'An account with that email already exists', 409);
  }

  const { token, hash, expiresAt } = issueToken({ ttlMs: VERIFICATION_TTL_MS });
  let user;
  try {
    user = await User.create({
      name,
      email,
      passwordHash: await hashPassword(password),
      role: 'technician',
      status: 'active',
      emailVerificationTokenHash: hash,
      emailVerificationExpiresAt: expiresAt,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError('EMAIL_IN_USE', 'An account with that email already exists', 409);
    }
    throw error;
  }

  await recordAudit({
    actor: null,
    action: 'auth.signup',
    entityType: 'user',
    entityId: user.id,
    metadata: { email: user.email },
    request,
  });
  // A slow or misconfigured SMTP server must never hold up signup.
  sendVerification(user, token, request).catch((error) => {
    console.error(`[mail] failed verification email to ${user.email}: ${error.message}`);
  });
  return { email: user.email };
}

export async function requestRoleChange(user, { role }, request) {
  if (role === user.role) {
    throw new AppError('ROLE_UNCHANGED', 'That is already your role', 400);
  }
  user.requestedRole = role;
  user.roleRequestedAt = new Date();
  await user.save();
  await recordAudit({
    actor: user,
    action: 'auth.role_requested',
    entityType: 'user',
    entityId: user.id,
    metadata: { role },
    request,
  });
  return user;
}

export async function cancelRoleChange(user, request) {
  if (!user.requestedRole) {
    throw new AppError('NO_ROLE_REQUEST', 'You do not have a pending role request', 400);
  }
  const role = user.requestedRole;
  user.requestedRole = null;
  user.roleRequestedAt = null;
  await user.save();
  await recordAudit({
    actor: user,
    action: 'auth.role_request_cancelled',
    entityType: 'user',
    entityId: user.id,
    metadata: { role },
    request,
  });
  return user;
}

export async function verifyEmail({ token }, request) {
  const changed = await verifyPendingEmail(token, request);
  if (changed) {
    return changed;
  }
  const user = await User.findOne({
    emailVerificationTokenHash: hashToken(token),
    emailVerificationExpiresAt: { $gt: new Date() },
  }).select('+emailVerificationTokenHash');
  if (!user || !matchesToken(user.emailVerificationTokenHash, token)) {
    throw new AppError('INVALID_TOKEN', 'This link is invalid or has expired', 400);
  }

  if (user.status === 'pending') {
    user.status = 'active';
  }
  user.emailVerifiedAt = new Date();
  user.emailVerificationTokenHash = null;
  user.emailVerificationExpiresAt = null;
  await user.save();
  await recordAudit({
    actor: null,
    action: 'auth.email_verified',
    entityType: 'user',
    entityId: user.id,
    metadata: null,
    request,
  });
  return { email: user.email, pending: false };
}

async function verifyPendingEmail(token, request) {
  const user = await User.findOne({
    pendingEmailTokenHash: hashToken(token),
    pendingEmailExpiresAt: { $gt: new Date() },
  }).select('+pendingEmailTokenHash');
  if (!user || !matchesToken(user.pendingEmailTokenHash, token)) {
    return null;
  }

  const email = user.pendingEmail;
  if (await User.exists({ email, _id: { $ne: user._id } })) {
    throw new AppError('EMAIL_IN_USE', 'An account with that email already exists', 409);
  }
  user.email = email;
  user.emailVerifiedAt = new Date();
  user.pendingEmail = null;
  user.pendingEmailTokenHash = null;
  user.pendingEmailExpiresAt = null;
  await user.save();
  await recordAudit({
    actor: null,
    action: 'auth.email_changed',
    entityType: 'user',
    entityId: user.id,
    metadata: { email },
    request,
  });
  return { email, pending: user.status === 'pending' };
}

export async function changeEmail(user, { newEmail, currentPassword }, request) {
  const matches = await verifyPassword(user.passwordHash, currentPassword);
  if (!matches) {
    throw new AppError('INVALID_PASSWORD', 'Current password is incorrect', 400);
  }
  const email = newEmail.toLowerCase();
  if (email === user.email) {
    throw new AppError('EMAIL_UNCHANGED', 'That is already your email address', 409);
  }
  if (await User.exists({ email })) {
    throw new AppError('EMAIL_IN_USE', 'An account with that email already exists', 409);
  }

  const { token, hash, expiresAt } = issueToken({ ttlMs: VERIFICATION_TTL_MS });
  user.pendingEmail = email;
  user.pendingEmailTokenHash = hash;
  user.pendingEmailExpiresAt = expiresAt;
  await user.save();

  const message = emailChangeEmail({
    name: user.name,
    newEmail: email,
    link: appUrl(`/verify-email?token=${token}`),
  });
  await request.app.locals.mailer.sendMail({ to: email, ...message });
  await recordAudit({
    actor: user,
    action: 'auth.email_change_requested',
    entityType: 'user',
    entityId: user.id,
    metadata: { email },
    request,
  });
  return { pendingEmail: email };
}

export async function sendOwnVerification(user, request) {
  if (user.emailVerifiedAt) {
    return { sent: false, emailVerified: true };
  }
  const { token, hash, expiresAt } = issueToken({ ttlMs: VERIFICATION_TTL_MS });
  user.emailVerificationTokenHash = hash;
  user.emailVerificationExpiresAt = expiresAt;
  await user.save();
  await sendVerification(user, token, request);
  await recordAudit({
    actor: user,
    action: 'auth.verification_sent',
    entityType: 'user',
    entityId: user.id,
    metadata: null,
    request,
  });
  return { sent: true, emailVerified: false };
}

export async function resendVerification({ email }, request) {
  const user = await User.findOne({
    email,
    emailVerifiedAt: null,
  }).select('+emailVerificationTokenHash');
  if (user) {
    const { token, hash, expiresAt } = issueToken({ ttlMs: VERIFICATION_TTL_MS });
    user.emailVerificationTokenHash = hash;
    user.emailVerificationExpiresAt = expiresAt;
    await user.save();
    await sendVerification(user, token, request);
  }
  return { ok: true };
}

export async function forgotPassword({ email }, request) {
  const user = await User.findOne({ email, status: 'active' });
  if (user) {
    const { token, hash, expiresAt } = issueToken({ ttlMs: RESET_TTL_MS });
    user.passwordResetTokenHash = hash;
    user.passwordResetExpiresAt = expiresAt;
    await user.save();
    const message = passwordResetEmail({
      name: user.name,
      link: appUrl(`/reset-password?token=${token}`),
    });
    await request.app.locals.mailer.sendMail({ to: user.email, ...message });
    await recordAudit({
      actor: null,
      action: 'auth.password_reset_requested',
      entityType: 'user',
      entityId: user.id,
      metadata: null,
      request,
    });
  }
  // Always the same answer, whether or not the email exists.
  return { ok: true };
}

async function deleteUserSessions(userId) {
  // shortcut: connect-mongo stores each session as a JSON string, so the user
  // is matched inside it; switch to a session index if that format changes.
  await mongoose.connection.db
    .collection('sessions')
    .deleteMany({ session: { $regex: `"userId":"${userId}"` } });
}

export async function resetPassword({ token, newPassword }, request) {
  const user = await User.findOne({
    passwordResetTokenHash: hashToken(token),
    passwordResetExpiresAt: { $gt: new Date() },
  }).select('+passwordResetTokenHash');
  if (!user || !matchesToken(user.passwordResetTokenHash, token)) {
    throw new AppError('INVALID_TOKEN', 'This link is invalid or has expired', 400);
  }

  user.passwordHash = await hashPassword(newPassword);
  user.passwordChangedAt = new Date();
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  await user.save();
  await deleteUserSessions(user.id);
  await recordAudit({
    actor: null,
    action: 'auth.password_reset',
    entityType: 'user',
    entityId: user.id,
    metadata: null,
    request,
  });
  return { email: user.email };
}

export async function changePassword(user, { currentPassword, newPassword }, request) {
  const matches = await verifyPassword(user.passwordHash, currentPassword);
  if (!matches) {
    throw new AppError('INVALID_PASSWORD', 'Current password is incorrect', 400);
  }
  user.passwordHash = await hashPassword(newPassword);
  user.passwordChangedAt = new Date();
  await user.save();
  await recordAudit({
    actor: user,
    action: 'auth.password_changed',
    entityType: 'user',
    entityId: user.id,
    metadata: null,
    request,
  });
  return user;
}