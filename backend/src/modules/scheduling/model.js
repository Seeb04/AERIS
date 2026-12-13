import mongoose from 'mongoose';

import { toJSONTransform } from '../clients-aircraft/model.js';

const { Schema } = mongoose;

const assignmentSchema = new Schema(
  {
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    technicianIds: [{ type: Schema.Types.ObjectId, ref: 'Resource' }],
    bayId: { type: Schema.Types.ObjectId, ref: 'Resource', default: null },
    status: {
      type: String,
      enum: ['proposed', 'approved', 'superseded'],
      default: 'proposed',
    },
  },
  { _id: false },
);

const unscheduledSchema = new Schema(
  {
    taskId: { type: Schema.Types.ObjectId, ref: 'Task' },
    reason: String,
    conflicts: { type: [String], default: [] },
  },
  { _id: false },
);

const scheduleSchema = new Schema(
  {
    kind: { type: String, enum: ['initial', 'repair', 'manual'], default: 'initial' },
    status: {
      type: String,
      enum: ['proposed', 'approved', 'rejected', 'superseded'],
      default: 'proposed',
    },
    baseScheduleId: { type: Schema.Types.ObjectId, ref: 'Schedule', default: null },
    version: { type: Number, default: 1 },
    assignments: { type: [assignmentSchema], default: [] },
    unscheduled: { type: [unscheduledSchema], default: [] },
    changes: { type: [Schema.Types.Mixed], default: [] },
    metrics: { type: Schema.Types.Mixed, default: {} },
    proposedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    rejectedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: { versionKey: false, transform: toJSONTransform },
  },
);

scheduleSchema.index({ status: 1, kind: 1, createdAt: -1 });
scheduleSchema.index({ 'assignments.taskId': 1 });
scheduleSchema.index({ baseScheduleId: 1 });
scheduleSchema.index({ createdAt: -1 });

export const Schedule = mongoose.model('Schedule', scheduleSchema);
