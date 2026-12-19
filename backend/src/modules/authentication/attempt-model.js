import mongoose from 'mongoose';

import { toJSONTransform } from '../clients-aircraft/model.js';

const { Schema } = mongoose;

const loginAttemptSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    count: { type: Number, default: 0 },
    resetAt: { type: Date, required: true },
  },
  {
    timestamps: true,
    toJSON: { versionKey: false, transform: toJSONTransform },
  },
);

// Expired attempts are cleaned by MongoDB's TTL monitor even if nobody retries.
loginAttemptSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

export const LoginAttempt = mongoose.model('LoginAttempt', loginAttemptSchema);
