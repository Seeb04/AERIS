import mongoose from 'mongoose';

import { toJSONTransform } from '../clients-aircraft/model.js';

const { Schema } = mongoose;

export const READ_ONLY_ROLE = 'viewer';
export const ROLES = ['manager', 'technician', 'inventory_finance', 'admin', READ_ONLY_ROLE];
export const ROLE_LABELS = {
  manager: 'MRO Manager',
  technician: 'Technician',
  inventory_finance: 'Inventory/Finance',
  admin: 'Administrator',
  [READ_ONLY_ROLE]: 'Viewer (read-only)',
};
export const USER_STATUSES = ['active', 'disabled', 'pending'];

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ROLES, required: true, default: 'technician' },
    requestedRole: { type: String, enum: ROLES, default: null },
    roleRequestedAt: { type: Date, default: null },
    technicianId: { type: Schema.Types.ObjectId, ref: 'Resource', default: null },
    status: { type: String, enum: USER_STATUSES, default: 'active' },
    lastLoginAt: { type: Date, default: null },
    passwordChangedAt: { type: Date, default: null },
    emailVerifiedAt: { type: Date, default: null },
    emailVerificationTokenHash: { type: String, default: null, select: false },
    emailVerificationExpiresAt: { type: Date, default: null },
    pendingEmail: { type: String, default: null, lowercase: true, trim: true },
    pendingEmailTokenHash: { type: String, default: null, select: false },
    pendingEmailExpiresAt: { type: Date, default: null },
    passwordResetTokenHash: { type: String, default: null, select: false },
    passwordResetExpiresAt: { type: Date, default: null },
  },
  { timestamps: true },
);

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this.id,
    name: this.name,
    email: this.email,
    role: this.role,
    requestedRole: this.requestedRole ?? null,
    roleRequestedAt: this.roleRequestedAt ?? null,
    technicianId: this.technicianId ? String(this.technicianId) : null,
    status: this.status,
    lastLoginAt: this.lastLoginAt,
    emailVerified: Boolean(this.emailVerifiedAt),
    pendingEmail: this.pendingEmail ?? null,
    createdAt: this.createdAt,
  };
};

const auditLogSchema = new Schema({
  actorUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  actorRole: { type: String, default: null },
  action: { type: String, required: true },
  entityType: { type: String, default: null },
  entityId: { type: String, default: null },
  metadata: { type: Schema.Types.Mixed, default: null },
  ip: { type: String, default: null },
  userAgent: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
});

auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ actorUserId: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });

const activityCategorySchema = new Schema(
  {
    name: { type: String, required: true, unique: true, trim: true, maxlength: 80 },
    qualification: { type: String, trim: true, maxlength: 80, default: null },
    isActive: { type: Boolean, default: true },
  },
  {
    timestamps: true,
    toJSON: { versionKey: false, transform: toJSONTransform },
  },
);

export const User = mongoose.model('User', userSchema);
export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
export const ActivityCategory = mongoose.model('ActivityCategory', activityCategorySchema);
