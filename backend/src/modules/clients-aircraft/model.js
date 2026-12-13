import mongoose from 'mongoose';

const { Schema } = mongoose;

export function toJSONTransform(document, returned) {
  if (returned._id !== undefined && returned._id !== null) {
    returned.id = returned._id.toString();
    delete returned._id;
  }
  delete returned.__v;
  return returned;
}

const clientSchema = new Schema(
  {
    type: {
      type: String,
      enum: ['organization', 'individual'],
      required: true,
      default: 'organization',
    },
    displayName: { type: String, required: true, trim: true, maxlength: 160 },
    organizationName: { type: String, trim: true, maxlength: 160, default: null },
    contactName: { type: String, trim: true, maxlength: 120, default: null },
    email: { type: String, trim: true, lowercase: true, maxlength: 254, default: null },
    phone: { type: String, trim: true, maxlength: 40, default: null },
    billingAddress: { type: String, trim: true, maxlength: 500, default: null },
    notes: { type: String, trim: true, maxlength: 2000, default: null },
    isArchived: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    toJSON: { versionKey: false, transform: toJSONTransform },
  },
);

clientSchema.index({ displayName: 1 });
clientSchema.index({ type: 1, isArchived: 1 });
clientSchema.index({ email: 1 });

const aircraftSchema = new Schema(
  {
    registration: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: 16,
    },
    manufacturer: { type: String, required: true, trim: true, maxlength: 80 },
    model: { type: String, required: true, trim: true, maxlength: 80 },
    serialNumber: { type: String, trim: true, maxlength: 80, default: null },
    clientId: { type: Schema.Types.ObjectId, ref: 'Client', required: true },
    modelTags: { type: [String], default: [] },
    notes: { type: String, trim: true, maxlength: 2000, default: null },
    isArchived: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    toJSON: { versionKey: false, transform: toJSONTransform },
  },
);

aircraftSchema.index({ clientId: 1, isArchived: 1 });
aircraftSchema.index({ model: 1 });

export const Client = mongoose.model('Client', clientSchema);
export const Aircraft = mongoose.model('Aircraft', aircraftSchema);
