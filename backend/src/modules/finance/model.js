import mongoose from 'mongoose';

import { toJSONTransform } from '../clients-aircraft/model.js';

const { Schema } = mongoose;

export const INVOICE_STATUSES = ['draft', 'issued', 'void'];
export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'card', 'cheque', 'other'];

const lineSchema = new Schema(
  {
    lineType: { type: String, enum: ['labor', 'parts', 'additional'], required: true },
    description: { type: String, required: true, trim: true, maxlength: 200 },
    quantity: { type: Number, required: true, min: 0.01 },
    unitRateMinor: { type: Number, required: true, min: 0 },
    lineTotalMinor: { type: Number, required: true, min: 0 },
    partId: { type: Schema.Types.ObjectId, ref: 'Part', default: null },
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
  },
  { _id: false },
);

const invoiceSchema = new Schema(
  {
    invoiceNumber: { type: String, required: true, unique: true, trim: true },
    clientId: { type: Schema.Types.ObjectId, ref: 'Client', required: true },
    workOrderId: { type: Schema.Types.ObjectId, ref: 'WorkOrder', required: true },
    status: { type: String, enum: INVOICE_STATUSES, default: 'draft' },
    currency: { type: String, trim: true, uppercase: true, default: 'PKR' },
    issueDate: { type: Date, default: null },
    dueDate: { type: Date, required: true },
    lines: { type: [lineSchema], default: [] },
    subtotalMinor: { type: Number, min: 0, default: 0 },
    totalMinor: { type: Number, min: 0, default: 0 },
    notes: { type: String, trim: true, maxlength: 2000, default: null },
    issuedAt: { type: Date, default: null },
    issuedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  {
    timestamps: true,
    toJSON: { versionKey: false, transform: toJSONTransform },
  },
);

invoiceSchema.index({ clientId: 1, status: 1 });
invoiceSchema.index({ workOrderId: 1 });
invoiceSchema.index({ dueDate: 1 });

const paymentSchema = new Schema(
  {
    invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice', required: true },
    amountMinor: { type: Number, required: true, min: 1 },
    currency: { type: String, trim: true, uppercase: true, default: 'PKR' },
    method: { type: String, enum: PAYMENT_METHODS, required: true },
    receivedAt: { type: Date, default: Date.now },
    reference: { type: String, trim: true, maxlength: 120, default: null },
    note: { type: String, trim: true, maxlength: 500, default: null },
    recordedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: { versionKey: false, transform: toJSONTransform },
  },
);

paymentSchema.index({ invoiceId: 1, receivedAt: -1 });
paymentSchema.index({ receivedAt: -1 });

export const Invoice = mongoose.model('Invoice', invoiceSchema);
export const Payment = mongoose.model('Payment', paymentSchema);
