import mongoose from 'mongoose';

/**
 * Manual UPI QR payment verification request.
 * NEVER stores UPI PINs, bank passwords, card numbers, or CVV.
 */
const paymentRequestSchema = new mongoose.Schema(
  {
    paymentId: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    customerName: { type: String, required: true, trim: true },
    customerEmail: { type: String, required: true, lowercase: true, trim: true },
    amount: { type: Number, required: true, default: 99 },
    transactionReference: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    screenshotReference: { type: String, default: '' },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected'],
      default: 'Pending',
      index: true,
    },
    submittedAt: { type: Date, default: Date.now },
    verifiedAt: { type: Date, default: null },
    verificationNotes: { type: String, default: '' },
    isDemoPayment: { type: Boolean, default: false, index: true },
  },
  { collection: 'payment_requests' }
);

export const PaymentRequest = mongoose.model('PaymentRequest', paymentRequestSchema);
