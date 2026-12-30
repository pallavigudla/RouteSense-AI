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

const savedRouteSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    routeName: { type: String, required: true, trim: true },
    origin: { type: pointSchema, required: true },
    destination: { type: pointSchema, required: true },
    deadline: { type: String, default: '09:00' },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: 'saved_routes' }
);

export const SavedRoute = mongoose.model('SavedRoute', savedRouteSchema);
