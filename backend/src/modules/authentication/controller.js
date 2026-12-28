import { SESSION_COOKIE } from '../../config/session.js';
import { issueCsrfToken } from '../../shared/security/csrf.js';
import { recordAudit } from '../administration/audit.js';

import * as service from './service.js';

function regenerateSession(request) {
  return new Promise((resolve, reject) => {
    request.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
}

function saveSession(request) {
  return new Promise((resolve, reject) => {
    request.session.save((error) => (error ? reject(error) : resolve()));
  });
}

function destroySession(request) {
  return new Promise((resolve, reject) => {
    request.session.destroy((error) => (error ? reject(error) : resolve()));
  });
}

export function csrfToken(request, response) {
  const token = issueCsrfToken(request, response);
  response.json({ data: { token } });
}

export async function login(request, response) {
  const user = await service.authenticate(request.body, request);
  await regenerateSession(request);
  request.session.userId = user.id;
  request.session.role = user.role;
  await saveSession(request);
  response.json({ data: user.toSafeJSON() });
}

export async function debugLogin(request, response) {
  const user = await service.debugLogin(request.body, request);
  await regenerateSession(request);
  request.session.userId = user.id;
  request.session.role = user.role;
  await saveSession(request);
  response.json({ data: user.toSafeJSON() });
}

export function me(request, response) {
  response.json({ data: request.user.toSafeJSON() });
}

export async function logout(request, response) {
  await recordAudit({
    actor: request.user,
    action: 'auth.logout',
    entityType: 'user',
    entityId: request.user.id,
    metadata: null,
    request,
  });
  await destroySession(request);
  response.clearCookie(SESSION_COOKIE, { path: '/' });
  response.status(204).end();
}

export async function changePassword(request, response) {
  const user = await service.changePassword(request.user, request.body, request);
  response.json({ data: user.toSafeJSON() });
}

export async function changeEmail(request, response) {
  const data = await service.changeEmail(request.user, request.body, request);
  response.json({ data });
}

export async function sendVerification(request, response) {
  const data = await service.sendOwnVerification(request.user, request);
  response.json({ data });
}

export async function requestRoleChange(request, response) {
  const user = await service.requestRoleChange(request.user, request.body, request);
  response.json({ data: user.toSafeJSON() });
}

export async function cancelRoleRequest(request, response) {
  const user = await service.cancelRoleChange(request.user, request);
  response.json({ data: user.toSafeJSON() });
}

export async function signup(request, response) {
  const data = await service.signup(request.body, request);
  response.status(201).json({ data });
}

export async function verifyEmail(request, response) {
  const data = await service.verifyEmail(request.body, request);
  response.json({ data });
}

export async function resendVerification(request, response) {
  const data = await service.resendVerification(request.body, request);
  response.json({ data });
}

export async function forgotPassword(request, response) {
  const data = await service.forgotPassword(request.body, request);
  response.json({ data });
}

export async function resetPassword(request, response) {
  const data = await service.resetPassword(request.body, request);
  response.json({ data });
}
