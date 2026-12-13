import { AppError } from '../../shared/errors/app-error.js';
import { hashPassword, verifyPassword } from '../../shared/security/password.js';
import { recordAudit } from '../administration/audit.js';
import { User } from '../administration/model.js';

function invalidCredentials() {
  return new AppError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
}

export async function authenticate({ email, password }, request) {
  const user = await User.findOne({ email });
  if (!user || user.status !== 'active') {
    throw invalidCredentials();
  }
  const matches = await verifyPassword(user.passwordHash, password);
  if (!matches) {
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
