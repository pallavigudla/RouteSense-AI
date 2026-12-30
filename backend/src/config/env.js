import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const generatedSessionSecret = crypto.randomBytes(32).toString('hex');

export const config = {
  port: Number(process.env.PORT || 5000),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  mongoUri: process.env.MONGODB_URI || '',
  mlServiceUrl: (process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/$/, ''),
  osrmBaseUrl: (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').trim().replace(/\/$/, ''),
  nominatimBaseUrl: (process.env.NOMINATIM_BASE_URL || 'https://nominatim.openstreetmap.org').trim().replace(/\/$/, ''),
  nominatimUserAgent: process.env.NOMINATIM_USER_AGENT || 'RouteSenseAI/1.0 (https://github.com/routesense-ai)',
  tomtomApiKey: process.env.TOMTOM_API_KEY || '',
  openWeatherApiKey: process.env.OPENWEATHER_API_KEY || '',
  dataGovInApiKey: process.env.DATA_GOV_IN_API_KEY || '',
  dataGovInResourceId: process.env.DATA_GOV_IN_RESOURCE_ID || '',
  geoapifyApiKey: (process.env.GEOAPIFY_API_KEY || '').trim(),
  // Real QR payment mode defaults to false (hackathon prototype mode)
  realQrPaymentsEnabled: String(process.env.REAL_QR_PAYMENTS_ENABLED || 'false').toLowerCase() === 'true',
  // Private server-side folder for uploaded payment screenshots (never publicly served)
  privateUploadsDir:
    (process.env.PRIVATE_UPLOADS_DIR || '').trim() ||
    path.resolve(__dirname, '../../private_uploads'),
  // JWT authentication & cookie settings
  jwtSecret: (process.env.JWT_SECRET || process.env.SESSION_SECRET || '').trim() || generatedSessionSecret,
  jwtExpiresIn: (process.env.JWT_EXPIRES_IN || '2h').trim(),
  jwtRememberExpiresIn: (process.env.JWT_REMEMBER_EXPIRES_IN || '7d').trim(),
  cookieSecure: String(process.env.COOKIE_SECURE || 'false').toLowerCase() === 'true',
  // Password recovery email delivery (optional — honestly marked unavailable when unset)
  smtpHost: (process.env.SMTP_HOST || '').trim(),
  smtpUser: (process.env.SMTP_USER || '').trim(),
  smtpPass: (process.env.SMTP_PASS || '').trim(),
  // Seeded demo user password (read ONLY from env, never hardcoded!)
  demoUserPassword: process.env.DEMO_USER_PASSWORD || '',
};
