import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, unique: true, index: true },
    fullName: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true }, // mirrored alias for compatibility
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    accountPurpose: {
      type: String,
      enum: ['Personal Travel', 'Delivery and Logistics'],
      default: 'Personal Travel',
    },
    companyName: { type: String, default: '', trim: true },
    subscriptionPlan: {
      type: String,
      enum: ['free', 'premium'],
      default: 'free',
      required: true,
    },
    subscriptionStatus: {
      type: String,
      enum: ['active', 'expired', 'none'],
      default: 'none',
    },
    subscriptionStart: { type: Date, default: null },
    subscriptionExpiry: { type: Date, default: null },
    role: { type: String, default: 'Commuter' },
    lastLogin: { type: Date, default: null },
    passwordResetTokenHash: { type: String, default: null },
    passwordResetExpires: { type: Date, default: null },
    isDemoUser: { type: Boolean, default: false, index: true },
  },
  { collection: 'users', timestamps: true }
);

export const User = mongoose.model('User', userSchema);
