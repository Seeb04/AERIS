import mongoose from 'mongoose';

import { toJSONTransform } from '../clients-aircraft/model.js';

const { Schema } = mongoose;

const taskBookingSchema = new Schema(
  {
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', required: true, unique: true },
    scheduleId: { type: Schema.Types.ObjectId, ref: 'Schedule', default: null },
  },
  {
    timestamps: true,
    toJSON: { versionKey: false, transform: toJSONTransform },
  },
);

export const TaskBooking = mongoose.model('TaskBooking', taskBookingSchema);
