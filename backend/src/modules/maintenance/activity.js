import { recordAudit } from '../administration/audit.js';
import { AuditLog } from '../administration/model.js';

export async function recordWorkOrderActivity({
  workOrderId,
  action,
  taskCode,
  metadata,
  actor,
  request,
  session,
}) {
  const payload = { ...(metadata ?? {}) };
  if (taskCode && payload.taskCode === undefined) {
    payload.taskCode = taskCode;
  }
  await recordAudit({
    actor,
    action,
    entityType: 'workOrder',
    entityId: String(workOrderId),
    metadata: payload,
    request,
    session,
  });
}

export async function countWorkOrderActivity(workOrderId) {
  return AuditLog.countDocuments({
    entityType: 'workOrder',
    entityId: String(workOrderId),
  });
}

export async function listWorkOrderActivity(workOrderId, { limit = 50, offset = 0 } = {}) {
  const rows = await AuditLog.find({
    entityType: 'workOrder',
    entityId: String(workOrderId),
  })
    .populate('actorUserId', 'name role')
    .sort({ createdAt: -1, _id: -1 })
    .skip(offset)
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    at: row.createdAt,
    actorName: row.actorUserId?.name ?? null,
    actorRole: row.actorRole ?? row.actorUserId?.role ?? null,
    metadata: row.metadata ?? null,
  }));
}
