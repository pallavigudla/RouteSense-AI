import dns from 'node:dns';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { config } from './config/env.js';
import { connectDB } from './config/db.js';
import { seedPallaviFromEnv } from './services/subscriptionStore.js';
import apiRoutes from './routes/api.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/user.js';
import economyRoutes from './routes/economy.js';
import deliveryRoutes from './routes/delivery.js';

// Prefer IPv4 DNS resolution on Windows/dual-stack networks to reduce lookup timeouts
dns.setDefaultResultOrder('ipv4first');

const app = express();

app.use(
  cors({
    origin: config.corsOrigin.split(',').map((s) => s.trim()),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  })
);
app.use(cookieParser());
app.use(express.json({ limit: '8mb' }));

app.use('/api', apiRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/user', userRoutes);
app.use('/api/economy', economyRoutes);
app.use('/api/delivery', deliveryRoutes);

app.use((err, _req, res, _next) => {
  const status = err.statusCode || err.response?.status || 500;
  console.error('[API Error]', status, err.message);
  res.status(status >= 400 && status < 600 ? status : 500).json({
    error: err.message || 'Internal server error',
  });
});

app.listen(config.port, async () => {
  console.log(`[RouteSense Backend] Listening on http://127.0.0.1:${config.port}`);
  console.log(`[RouteSense Backend] ML service target: ${config.mlServiceUrl}`);
  await connectDB();
  if (config.demoUserPassword && config.demoUserPassword.length >= 6) {
    const hash = await bcrypt.hash(config.demoUserPassword, 10);
    await seedPallaviFromEnv(hash);
    console.log('[Seed] Pallavi account initialized from DEMO_USER_PASSWORD (bcrypt hashed).');
  }
});
