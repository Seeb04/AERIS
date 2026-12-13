import { AuditLog } from './model.js';

export async function recordAudit({
  actor,
  action,
  entityType,
  entityId,
  metadata,
  request,
  session,
}) {
  const payload = {
    actorUserId: actor?.id ?? actor?._id ?? null,
    actorRole: actor?.role ?? null,
    action,
    entityType: entityType ?? null,
    entityId: entityId ?? null,
    metadata: metadata ?? null,
    ip: request?.ip ?? null,
    userAgent: request?.get?.('user-agent') ?? null,
  };
  await AuditLog.create([payload], session ? { session } : {});
}
