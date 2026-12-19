import mongoose from 'mongoose';

import { toJSONTransform } from '../clients-aircraft/model.js';

const { Schema } = mongoose;

export const WORK_ORDER_STATUSES = [
  'draft',
  'open',
  'scheduled',
  'in_progress',
  'completed',
  'cancelled',
];

export const TASK_STATUSES = ['pending', 'scheduled', 'in_progress', 'completed', 'cancelled'];

export const WORK_ORDER_TRANSITIONS = {
  draft: ['open', 'cancelled'],
  open: ['scheduled', 'cancelled'],
  scheduled: ['in_progress', 'completed', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export const TASK_TRANSITIONS = {
  pending: ['scheduled', 'in_progress', 'cancelled'],
  scheduled: ['pending', 'in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

const counterSchema = new Schema({
  key: { type: String, required: true, unique: true },
  seq: { type: Number, default: 0 },
});

export async function nextSequence(key, session) {
  const options = { upsert: true, new: true };
  if (session) {
    options.session = session;
  }
  const counter = await Counter.findOneAndUpdate({ key }, { $inc: { seq: 1 } }, options);
  return counter.seq;
}

const workOrderSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, trim: true },
    clientId: { type: Schema.Types.ObjectId, ref: 'Client', required: true },
    aircraftId: { type: Schema.Types.ObjectId, ref: 'Aircraft', required: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 2000, default: null },
    status: { type: String, enum: WORK_ORDER_STATUSES, default: 'draft' },
    priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal' },
    requestedStart: { type: Date, default: null },
    requestedEnd: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: { versionKey: false, transform: toJSONTransform },
  },
);

workOrderSchema.index({ status: 1, createdAt: -1 });
workOrderSchema.index({ aircraftId: 1 });
workOrderSchema.index({ clientId: 1 });

const qualificationRequirement = new Schema(
  {
    qualification: { type: String, required: true, trim: true, maxlength: 80 },
    count: { type: Number, required: true, min: 1, default: 1 },
  },
  { _id: false },
);

const partRequirement = new Schema(
  {
    partId: { type: Schema.Types.ObjectId, ref: 'Part', required: true },
    requiredQty: { type: Number, required: true, min: 1 },
    reservedQty: { type: Number, min: 0, default: 0 },
    issuedQty: { type: Number, min: 0, default: 0 },
  },
  { _id: false },
);

const taskSchema = new Schema(
  {
    code: { type: String, required: true, trim: true },
    workOrderId: { type: Schema.Types.ObjectId, ref: 'WorkOrder', required: true },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 2000, default: null },
    status: { type: String, enum: TASK_STATUSES, default: 'pending' },
    durationMinutes: { type: Number, required: true, min: 1, max: 10080 },
    windowStart: { type: Date, default: null },
    windowEnd: { type: Date, default: null },
    bayRequired: { type: Boolean, default: false },
    prerequisites: [{ type: Schema.Types.ObjectId, ref: 'Task' }],
    qualificationRequirements: { type: [qualificationRequirement], default: [] },
    parts: { type: [partRequirement], default: [] },
    progressPercent: { type: Number, min: 0, max: 100, default: 0 },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: { versionKey: false, transform: toJSONTransform },
  },
);

taskSchema.index({ workOrderId: 1, status: 1 });
taskSchema.index({ status: 1, windowStart: 1 });
taskSchema.index({ prerequisites: 1 });
taskSchema.index({ code: 1, workOrderId: 1 });

export const WorkOrder = mongoose.model('WorkOrder', workOrderSchema);
export const Task = mongoose.model('Task', taskSchema);
export const Counter = mongoose.model('Counter', counterSchema);
