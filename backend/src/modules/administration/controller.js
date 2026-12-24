import {
  createActivityCategory,
  createUser,
  disableUser,
  getUser,
  listActivityCategories,
  listAuditLogs,
  listUsers,
  resetPassword,
  resolveRoleRequest,
  updateUser,
} from './service.js';

export async function list(request, response) {
  const users = await listUsers(request.validatedQuery ?? {});
  response.json({ data: users.map((user) => user.toSafeJSON()) });
}

export async function detail(request, response) {
  const user = await getUser(request.validatedParams.id);
  response.json({ data: user.toSafeJSON() });
}

export async function create(request, response) {
  const user = await createUser(request.body, request.user, request);
  response.status(201).json({ data: user.toSafeJSON() });
}

export async function update(request, response) {
  const user = await updateUser(request.validatedParams.id, request.body, request.user, request);
  response.json({ data: user.toSafeJSON() });
}

export async function approveRoleRequest(request, response) {
  const user = await resolveRoleRequest(
    request.validatedParams.id,
    true,
    request.user,
    request,
  );
  response.json({ data: user.toSafeJSON() });
}

export async function rejectRoleRequest(request, response) {
  const user = await resolveRoleRequest(
    request.validatedParams.id,
    false,
    request.user,
    request,
  );
  response.json({ data: user.toSafeJSON() });
}

export async function disable(request, response) {
  const user = await disableUser(request.validatedParams.id, request.user, request);
  response.json({ data: user.toSafeJSON() });
}

export async function reset(request, response) {
  const user = await resetPassword(
    request.validatedParams.id,
    request.body.newPassword,
    request.user,
    request,
  );
  response.json({ data: user.toSafeJSON() });
}

export async function auditLogs(request, response) {
  const limit = Number(request.query.limit ?? 100);
  const logs = await listAuditLogs({ limit: Number.isFinite(limit) ? Math.min(limit, 500) : 100 });
  response.json({
    data: logs.map((log) => ({
      id: log.id,
      actorUserId: log.actorUserId,
      actorRole: log.actorRole,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      metadata: log.metadata,
      createdAt: log.createdAt,
    })),
  });
}

export async function activityCategories(request, response) {
  const items = await listActivityCategories();
  response.json({ data: items.map((item) => item.toJSON()), meta: { count: items.length } });
}

export async function createActivityCategoryHandler(request, response) {
  const category = await createActivityCategory(
    request.body.name,
    request.body.qualification,
    request.user,
    request,
  );
  response.status(201).json({ data: category.toJSON() });
}
