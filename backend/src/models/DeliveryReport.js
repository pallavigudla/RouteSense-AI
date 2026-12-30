import mongoose from 'mongoose';

const deliveryReportSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    tripId: { type: String, required: true, index: true },
    totalDeliveries: { type: Number, required: true, default: 0 },
    completedDeliveries: { type: Number, required: true, default: 0 },
    onTimeDeliveries: { type: Number, required: true, default: 0 },
    delayedDeliveries: { type: Number, required: true, default: 0 },
    generatedAt: { type: Date, default: Date.now },
  },
  { collection: 'delivery_reports' }
);

export const DeliveryReport = mongoose.model('DeliveryReport', deliveryReportSchema);
