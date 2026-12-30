import mongoose from 'mongoose';

const subscriptionSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, unique: true, index: true },
    planType: {
      type: String,
      enum: ['free', 'premium'],
      default: 'free',
      required: true,
    },
    status: {
      type: String,
      enum: ['active', 'expired', 'none'],
      default: 'none',
    },
    startDate: { type: Date, default: null },
    expiryDate: { type: Date, default: null },
    isDemoSubscription: { type: Boolean, default: false },
  },
  { collection: 'subscriptions', timestamps: true }
);

export const Subscription = mongoose.model('Subscription', subscriptionSchema);
