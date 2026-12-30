import mongoose from 'mongoose';

const pointSchema = new mongoose.Schema(
  {
    displayName: { type: String, required: true },
    shortName: { type: String, default: '' },
    lat: { type: Number, required: true },
    lon: { type: Number, required: true },
  },
  { _id: false }
);

const deliveryTripSchema = new mongoose.Schema(
  {
    tripId: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    tripLabel: { type: String, default: 'Delivery Trip' },
    startingLocation: { type: pointSchema, required: true },
    departureTime: { type: Date, required: true },
    returnToWarehouse: { type: Boolean, default: false },
    optimizedStopSequence: { type: [String], default: [] },
    totalDistance: { type: Number, required: true, default: 0 },
    predictedTotalTime: { type: Number, required: true, default: 0 },
    routeGeometry: { type: mongoose.Schema.Types.Mixed, default: null },
    trafficSummary: { type: String, default: '' },
    weatherSummary: { type: String, default: '' },
    alerts: { type: [mongoose.Schema.Types.Mixed], default: [] },
    suggestedSequence: { type: [String], default: [] },
    tripStatus: {
      type: String,
      enum: ['Planned', 'In Progress', 'Completed'],
      default: 'Planned',
    },
    isDemoTrip: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: 'delivery_trips' }
);

export const DeliveryTrip = mongoose.model('DeliveryTrip', deliveryTripSchema);
