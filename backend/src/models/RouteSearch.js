import mongoose from 'mongoose';

const routeSummarySchema = new mongoose.Schema(
  {
    routeId: String,
    label: String,
    distanceKm: Number,
    baselineDurationMin: Number,
    predictedTravelTimeMin: Number,
    estimatedArrivalIso: String,
    onTimeProbability: Number,
    deadlineRiskLevel: String,
    trafficCondition: String,
    weatherCondition: String,
    incidentCount: Number,
    hasRoadClosure: Boolean,
  },
  { _id: false }
);

const routeSearchSchema = new mongoose.Schema(
  {
    origin: {
      query: String,
      displayName: String,
      lat: Number,
      lon: Number,
    },
    destination: {
      query: String,
      displayName: String,
      lat: Number,
      lon: Number,
    },
    arrivalDeadlineIso: String,
    selectedPreference: {
      type: String,
      enum: ['fastest', 'shortest', 'reliable'],
      required: true,
    },
    routeCount: Number,
    routes: [routeSummarySchema],
    dataSources: {
      osrm: String,
      traffic: String,
      weather: String,
      accidents: String,
      mlModelVersion: String,
    },
  },
  { timestamps: true }
);

export const RouteSearch = mongoose.model('RouteSearch', routeSearchSchema);
