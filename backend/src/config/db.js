import mongoose from 'mongoose';
import { config } from './env.js';

let isConnected = false;

export async function connectDB() {
  if (!config.mongoUri) {
    console.warn('[MongoDB] MONGODB_URI not set — running without Atlas persistence.');
    isConnected = false;
    return false;
  }

  try {
    await mongoose.connect(config.mongoUri, {
      serverSelectionTimeoutMS: 6000,
    });
    isConnected = true;
    console.log('[MongoDB] Connected to MongoDB Atlas.');
    return true;
  } catch (err) {
    isConnected = false;
    console.error('[MongoDB] Connection failed:', err.message);
    return false;
  }
}

export function isDBConnected() {
  return isConnected && mongoose.connection.readyState === 1;
}
