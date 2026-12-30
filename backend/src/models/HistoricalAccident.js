import mongoose from 'mongoose';

const historicalAccidentSchema = new mongoose.Schema(
  {
    regionKey: { type: String, required: true, index: true },
    state: String,
    cityOrDistrict: String,
    year: String,
    totalAccidents: Number,
    fatalities: Number,
    injuries: Number,
    riskScore: { type: Number, min: 0, max: 1 },
    source: { type: String, default: 'data.gov.in' },
    fetchedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export const HistoricalAccident = mongoose.model('HistoricalAccident', historicalAccidentSchema);
