import { AppError } from '../../shared/errors/app-error.js';
import { ROLE_LABELS } from '../administration/model.js';

import { Notification } from './model.js';

function view(doc) {
  return {
    id: doc.id,
    type: doc.type,
    title: doc.title,
    body: doc.body,
    metadata: doc.metadata ?? null,
    readAt: doc.readAt ?? null,
    createdAt: doc.createdAt,
  };
}

function roleLabel(role) {
  return ROLE_LABELS[role] ?? role;
}

export async function notifyRoleRequestDecision({ userId, role, approved }) {
  const label = roleLabel(role);
  return Notification.create({
    userId,
    type: approved ? 'role_request_approved' : 'role_request_denied',
    title: approved ? 'Role request approved' : 'Role request declined',
    body: approved
      ? `Your role is now ${label}.`
      : `Your request to change your role to ${label} was declined.`,
    metadata: { role },
  });
}

export async function listNotifications(userId, { limit = 20 } = {}) {
  const [items, unreadCount] = await Promise.all([
    Notification.find({ userId }).sort({ createdAt: -1 }).limit(limit),
    Notification.countDocuments({ userId, readAt: null }),
  ]);
  return { items: items.map(view), unreadCount };
}

export async function markNotificationRead(userId, id) {
  const notification = await Notification.findOne({ _id: id, userId });
  if (!notification) {
    throw new AppError('NOTIFICATION_NOT_FOUND', 'Notification not found', 404);
  }
  if (!notification.readAt) {
    notification.readAt = new Date();
    await notification.save();
  }
  return view(notification);
}

export async function markAllNotificationsRead(userId) {
  const result = await Notification.updateMany(
    { userId, readAt: null },
    { $set: { readAt: new Date() } },
  );
  return { updated: result.modifiedCount ?? 0 };
}
