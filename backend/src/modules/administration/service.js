import { env } from '../../config/env.js';
import { AppError } from '../../shared/errors/app-error.js';
import { escapeRegex } from '../../shared/utils/regex.js';
import { accountApprovedEmail, roleRequestEmail } from '../../shared/mail/templates.js';
import { hashPassword } from '../../shared/security/password.js';

import { notifyRoleRequestDecision } from '../notifications/service.js';

import { recordAudit } from './audit.js';
import { ActivityCategory, AuditLog, ROLE_LABELS, User } from './model.js';

export async function createUser(input, actor, request) {
  const passwordHash = await hashPassword(input.password);
  try {
    const user = await User.create({
      name: input.name,
      email: input.email,
      passwordHash,
      role: input.role,
      technicianId: input.technicianId ?? null,
    });
    await recordAudit({
      actor,
      action: 'user.create',
      entityType: 'user',
      entityId: user.id,
      metadata: { role: user.role },
      request,
    });
    return user;
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError('EMAIL_TAKEN', 'A user with that email already exists', 409);
    }
    throw error;
  }
}

export async function listUsers({ search, role, status } = {}) {
  const filter = {};
  if (role) {
    filter.role = role;
  }
  if (status) {
    filter.status = status;
  }
  if (search) {
    const pattern = { $regex: escapeRegex(search), $options: 'i' };
    filter.$or = [{ name: pattern }, { email: pattern }];
  }
  return User.find(filter).sort({ name: 1 }).limit(200);
}

async function findUser(id) {
  const user = await User.findById(id);
  if (!user) {
    throw new AppError('USER_NOT_FOUND', 'The requested user does not exist', 404);
  }
  return user;
}

export async function getUser(id) {
  return findUser(id);
}

export async function updateUser(id, input, actor, request) {
  const user = await findUser(id);
  const wasPending = user.status === 'pending';

  if (actor?.id === user.id && input.role && input.role !== user.role) {
    throw new AppError('SELF_ROLE_CHANGE', 'You cannot change your own role', 400);
  }

  if (input.name !== undefined) {
    user.name = input.name;
  }
  if (input.role !== undefined) {
    if (input.role !== user.role) {
      user.role = input.role;
      user.requestedRole = null;
      user.roleRequestedAt = null;
    }
  }
  if (input.status !== undefined) {
    if (actor?.id === user.id && input.status === 'disabled') {
      throw new AppError('SELF_DISABLE', 'You cannot disable your own account', 400);
    }
    user.status = input.status;
  }
  if (input.technicianId !== undefined) {
    user.technicianId = input.technicianId;
  }

  await user.save();
  if (wasPending && user.status === 'active') {
    const message = accountApprovedEmail({
      name: user.name,
      role: ROLE_LABELS[user.role] ?? user.role,
      loginUrl: `${env.CLIENT_ORIGIN.replace(/\/+$/, '')}/login`,
    });
    await request?.app?.locals?.mailer?.sendMail({ to: user.email, ...message });
  }
  await recordAudit({
    actor,
    action: 'user.update',
    entityType: 'user',
    entityId: user.id,
    metadata: { fields: Object.keys(input) },
    request,
  });
  return user;
}

export async function resolveRoleRequest(id, approve, actor, request) {
  const user = await findUser(id);
  if (!user.requestedRole) {
    throw new AppError('NO_ROLE_REQUEST', 'This account has no pending role request', 400);
  }
  if (actor?.id === user.id) {
    throw new AppError('SELF_ROLE_CHANGE', 'You cannot change your own role', 400);
  }

  const role = user.requestedRole;
  if (approve) {
    user.role = role;
  }
  user.requestedRole = null;
  user.roleRequestedAt = null;
  await user.save();

  await notifyRoleRequestDecision({ userId: user.id, role, approved: approve });
  const message = roleRequestEmail({
    name: user.name,
    role: ROLE_LABELS[role] ?? role,
    approved: approve,
    loginUrl: `${env.CLIENT_ORIGIN.replace(/\/+$/, '')}/login`,
  });
  await request?.app?.locals?.mailer?.sendMail({ to: user.email, ...message });
  await recordAudit({
    actor,
    action: approve ? 'user.role_request_approved' : 'user.role_request_rejected',
    entityType: 'user',
    entityId: user.id,
    metadata: { role },
    request,
  });
  return user;
}

export async function disableUser(id, actor, request) {
  return updateUser(id, { status: 'disabled' }, actor, request);
}

export async function resetPassword(id, newPassword, actor, request) {
  const user = await findUser(id);
  user.passwordHash = await hashPassword(newPassword);
  user.passwordChangedAt = new Date();
  await user.save();
  await recordAudit({
    actor,
    action: 'user.reset_password',
    entityType: 'user',
    entityId: user.id,
    metadata: null,
    request,
  });
  return user;
}

export async function listAuditLogs({ limit = 100 } = {}) {
  return AuditLog.find({}).sort({ createdAt: -1 }).limit(limit);
}

export async function listActivityCategories() {
  return ActivityCategory.find({}).sort({ name: 1 });
}

export async function createActivityCategory(name, qualification, actor, request) {
  try {
    const category = await ActivityCategory.create({ name, qualification: qualification ?? null });
    await recordAudit({
      actor,
      action: 'reference.activity_create',
      entityType: 'activityCategory',
      entityId: category.id,
      metadata: { name, qualification: qualification ?? null },
      request,
    });
    return category;
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError('ACTIVITY_EXISTS', 'That activity category already exists', 409);
    }
    throw error;
  }
}
