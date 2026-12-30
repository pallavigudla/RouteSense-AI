import mongoose from 'mongoose';

const deliveryStopSchema = new mongoose.Schema(
  {
    tripId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    sequenceOrder: { type: Number, required: true },
    orderId: { type: String, required: true },
    destination: { type: String, required: true },
    shortName: { type: String, default: '' },
    coordinates: {
      lat: { type: Number, required: true },
      lon: { type: Number, required: true },
    },
    deadline: { type: Date, required: true },
    deadlineTime: { type: String, default: '' },
    priority: {
      type: String,
      enum: ['High', 'Medium', 'Low'],
      default: 'Medium',
    },
    unloadingMin: { type: Number, default: 10 },
    legDistanceKm: { type: Number, default: 0 },
    legTravelTimeMin: { type: Number, default: 0 },
    predictedArrival: { type: Date, default: null },
    p95Arrival: { type: Date, default: null },
    arrivalProbability: { type: Number, default: 0 },
    actualCompletionTime: { type: Date, default: null },
    status: {
      type: String,
      enum: ['Pending', 'On track', 'At risk', 'Delayed', 'Completed'],
      default: 'Pending',
    },
  },
  { collection: 'delivery_stops' }
);

export const DeliveryStop = mongoose.model('DeliveryStop', deliveryStopSchema);
