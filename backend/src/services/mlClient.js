import axios from 'axios';
import { config } from '../config/env.js';

const mlHttp = axios.create({
  baseURL: config.mlServiceUrl,
  timeout: 20000,
});

export async function checkMLHealth() {
  const { data } = await mlHttp.get('/health', { timeout: 5000 });
  return data;
}

export async function predictRoutesWithML({ minutesUntilDeadline, routeFeatures }) {
  try {
    const { data } = await mlHttp.post('/predict', {
      minutes_until_deadline: minutesUntilDeadline,
      routes: routeFeatures,
    });
    return data;
  } catch (err) {
    const detail = err.response?.data?.detail || err.message;
    const error = new Error(
      `ML prediction service unavailable at ${config.mlServiceUrl} (${detail}). Ensure the Python FastAPI ML service is running.`
    );
    error.statusCode = 503;
    throw error;
  }
}
