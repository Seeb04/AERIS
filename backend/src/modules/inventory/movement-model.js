import mongoose from 'mongoose';

import { toJSONTransform } from '../clients-aircraft/model.js';

const { Schema } = mongoose;

export const MOVEMENT_TYPES = ['receipt', 'issue', 'reservation', 'release', 'adjustment'];

const movementSchema = new Schema(
  {
    type: { type: String, enum: MOVEMENT_TYPES, required: true },
    partId: { type: Schema.Types.ObjectId, ref: 'Part', required: true },
    quantity: { type: Number, required: true, min: 1 },
    workOrderId: { type: Schema.Types.ObjectId, ref: 'WorkOrder', default: null },
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
    unitCostMinor: { type: Number, min: 0, default: null },
    totalCostMinor: { type: Number, min: 0, default: null },
    unitPriceMinor: { type: Number, min: 0, default: null },
    totalPriceMinor: { type: Number, min: 0, default: null },
    balanceAfter: { type: Number, min: 0, required: true },
    reservedAfter: { type: Number, min: 0, default: null },
    note: { type: String, trim: true, maxlength: 500, default: null },
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    createdAt: { type: Date, default: Date.now },
  },
  {
    toJSON: { versionKey: false, transform: toJSONTransform },
  },
);

movementSchema.index({ partId: 1, createdAt: -1 });
movementSchema.index({ taskId: 1, createdAt: -1 });
movementSchema.index({ workOrderId: 1, createdAt: -1 });
movementSchema.index({ type: 1, createdAt: -1 });

export const InventoryMovement = mongoose.model('InventoryMovement', movementSchema);
