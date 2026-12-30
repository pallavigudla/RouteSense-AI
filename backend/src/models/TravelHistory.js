import mongoose from 'mongoose';

const travelHistorySchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    routeDetails: {
      routeId: { type: String, default: '' },
      routeLabel: { type: String, default: '' },
      origin: { type: String, default: '' },
      destination: { type: String, default: '' },
      distanceKm: { type: Number, default: null },
    },
    predictedTravelTime: { type: Number, required: true },
    observedTravelTime: { type: Number, default: null },
    onTimeProbability: { type: Number, required: true },
    journeyDate: { type: Date, default: Date.now },
  },
  { collection: 'travel_history' }
);

export const TravelHistory = mongoose.model('TravelHistory', travelHistorySchema);
