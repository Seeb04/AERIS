import { AppError } from '../../shared/errors/app-error.js';
import { ROLE_LABELS, User } from '../administration/model.js';

import { Notification } from './model.js';

const KIND_TYPES = {
  assigned: 'booking_assigned',
  moved: 'booking_moved',
  removed: 'booking_removed',
  work_order_cancelled: 'work_order_cancelled',
};

function facilityDate(value) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).formatToParts(new Date(value));
  const pick = (type) => parts.find((part) => part.type === type)?.value ?? '';
  return `${pick('weekday')} ${pick('day')} ${pick('month')}`;
}

function facilityTime(value) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Karachi',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(new Date(value));
  const pick = (type) => parts.find((part) => part.type === type)?.value ?? '';
  return `${pick('hour')}:${pick('minute')} ${pick('dayPeriod')}`;
}

export function formatSlot(startAt, endAt) {
  return `${facilityDate(startAt)}, ${facilityTime(startAt)} – ${facilityTime(endAt)}`;
}

export async function notifyBookingChange({
  technicianIds = [],
  kind,
  taskId,
  taskCode,
  taskTitle,
  workOrderId,
  workOrderCode,
  startAt,
  endAt,
  session,
}) {
  const type = KIND_TYPES[kind];
  if (!type || !technicianIds.length) {
    return 0;
  }
  const users = await User.find({
    technicianId: { $in: technicianIds },
    status: 'active',
  }).select('_id');
  if (!users.length) {
    return 0;
  }
  const label = workOrderCode ? `${workOrderCode} / ${taskCode ?? 'Task'}` : taskCode ?? 'Task';
  let title;
  if (kind === 'assigned') {
    title = `New assignment: ${label}`;
  } else if (kind === 'moved') {
    title = `Assignment moved: ${label}`;
  } else if (kind === 'removed') {
    title = `Assignment removed: ${label}`;
  } else {
    title = `Work order cancelled: ${workOrderCode ?? 'Work order'}`;
  }
  const slot = startAt && endAt ? formatSlot(startAt, endAt) : null;
  let body;
  if (kind === 'assigned' || kind === 'moved') {
    body = [slot, taskTitle].filter(Boolean).join(' · ');
  } else if (kind === 'removed') {
    body = [taskTitle, slot ? `was ${slot}` : null].filter(Boolean).join(' · ');
  } else {
    body = [taskCode, taskTitle].filter(Boolean).join(' · ') || 'This work order was cancelled.';
  }
  const metadata = { workOrderId: workOrderId ? String(workOrderId) : null, taskId: taskId ? String(taskId) : null, startAt, endAt, kind };
  const docs = users.map((user) => ({
    userId: user._id,
    type,
    title,
    body,
    metadata,
  }));
  await Notification.insertMany(docs, session ? { session } : {});
  return docs.length;
}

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
