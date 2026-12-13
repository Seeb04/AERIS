import mongoose from 'mongoose';

import { toJSONTransform } from '../clients-aircraft/model.js';

const { Schema } = mongoose;

const workingHours = new Schema(
  {
    dayOfWeek: { type: Number, min: 0, max: 6 },
    startMinute: { type: Number, min: 0, max: 1440 },
    endMinute: { type: Number, min: 0, max: 1440 },
  },
  { _id: false },
);

const timeRange = new Schema(
  {
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
  },
  { _id: false },
);

const resourceSchema = new Schema(
  {
    type: { type: String, enum: ['technician', 'bay'], required: true },
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: 24,
    },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    qualifications: { type: [String], default: [] },
    workingHours: { type: [workingHours], default: [] },
    unavailability: { type: [timeRange], default: [] },
    location: { type: String, trim: true, maxlength: 120, default: null },
    capacity: { type: Number, min: 0, default: null },
    isActive: { type: Boolean, default: true },
  },
  {
    timestamps: true,
    toJSON: { versionKey: false, transform: toJSONTransform },
  },
);

resourceSchema.index({ type: 1, isActive: 1 });
resourceSchema.index({ qualifications: 1 });
resourceSchema.index({ name: 1 });

export const Resource = mongoose.model('Resource', resourceSchema);
