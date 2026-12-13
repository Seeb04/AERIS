import mongoose from 'mongoose';

import { toJSONTransform } from '../clients-aircraft/model.js';

const { Schema } = mongoose;

const partSchema = new Schema(
  {
    sku: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: 40,
    },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 1000, default: null },
    unit: { type: String, trim: true, maxlength: 24, default: 'unit' },
    storageLocation: { type: String, trim: true, maxlength: 120, default: null },
    onHandQty: { type: Number, min: 0, default: 0 },
    reservedQty: { type: Number, min: 0, default: 0 },
    reorderThreshold: { type: Number, min: 0, default: 0 },
    purchaseCostMinor: { type: Number, min: 0, default: 0 },
    defaultBillingPriceMinor: { type: Number, min: 0, default: 0 },
    currency: { type: String, trim: true, maxlength: 3, uppercase: true, default: 'PKR' },
    modelTags: { type: [String], default: [] },
    isBillable: { type: Boolean, default: true },
    isArchived: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true, versionKey: false, transform: toJSONTransform },
  },
);

partSchema.virtual('availableQty').get(function availableQty() {
  return Math.max(0, this.onHandQty - this.reservedQty);
});

partSchema.index({ name: 1 });
partSchema.index({ isArchived: 1 });
partSchema.index({ modelTags: 1 });
partSchema.index({ onHandQty: 1, reorderThreshold: 1 });

export const Part = mongoose.model('Part', partSchema);
