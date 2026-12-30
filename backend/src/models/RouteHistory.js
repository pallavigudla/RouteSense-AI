import mongoose from 'mongoose';

const routeHistorySchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    origin: { type: String, required: true },
    destination: { type: String, required: true },
    selectedRoute: { type: String, default: '' },
    travelTime: { type: Number, required: true },
    distanceKm: { type: Number, default: null },
    arrivalDeadline: { type: Date, default: null },
    arrivalProbability: { type: Number, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: 'route_history' }
);

export const RouteHistory = mongoose.model('RouteHistory', routeHistorySchema);
