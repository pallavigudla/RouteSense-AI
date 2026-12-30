import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { config } from '../config/env.js';
import {
  PLAN_CATALOG,
  PREMIUM_PRICE_INR,
  PREMIUM_VALIDITY_DAYS,
  addSavedRoute,
  addTravelHistory,
  createPaymentRequest,
  createUser,
  deleteSavedRoute,
  findRawUserByEmail,
  listPaymentRequestsForUser,
  listSavedRoutes,
  listTravelHistory,
} from '../services/subscriptionStore.js';
import {
  hashPassword,
  optionalAuth,
  requireAuth,
  requirePremium,
  setAuthCookie,
  signAccessToken,
  verifyPassword,
} from '../middleware/auth.js';
import { isValidCoordinate, isWithinIndia } from '../services/geo.js';
import { evaluateCorridor, resolveIndiaDeadlineDate } from '../services/routePipeline.js';

const router = express.Router();

const BUSINESS_MODEL_SUMMARY = {
  note: 'RouteSense AI uses a simple two-plan model (Free and ₹99/30-day Premium). Hackathon demo activity is kept strictly separate from real revenue.',
  streams: [
    {
      title: 'Free Plan (₹0)',
      description:
        'Ad-free core route planning, live traffic, weather, accident alerts, travel-time prediction, and arrival probability — no login required.',
    },
    {
      title: 'Premium Plan (₹99 / 30 days)',
      description:
        'Supports everyday commuters with saved favourite routes, P95 departure recommendations, deadline alerts, active-journey reliability refreshes, travel history, analytics, and CSV reports.',
    },
  ],
  operatingExpenses: [
    'Live traffic, weather, and Geoapify autocomplete API quotas',
    'Cloud hosting for Express.js backend, FastAPI ML service, and MongoDB Atlas',
    'Self-hosted routing infrastructure at production scale',
    'Payment verification & user support operations',
  ],
};

function sanitizeCsvCell(val) {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * Save an optional base64 payment screenshot into a PRIVATE server directory
 * (never inside frontend/public or any publicly served path).
 */
async function savePrivateScreenshot(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') return '';
  const match = dataUrl.match(/^data:(image\/(png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    const err = new Error('Screenshot must be a PNG, JPEG, or WebP image.');
    err.statusCode = 400;
    throw err;
  }
  const ext = match[2] === 'jpg' ? 'jpeg' : match[2];
  const buffer = Buffer.from(match[3], 'base64');
  if (buffer.length > 3 * 1024 * 1024) {
    const err = new Error('Screenshot file size must be under 3 MB.');
    err.statusCode = 400;
    throw err;
  }

  await fs.mkdir(config.privateUploadsDir, { recursive: true });
  const filename = `receipt_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
  await fs.writeFile(path.join(config.privateUploadsDir, filename), buffer);
  return filename;
}

// Public two-plan catalog & Business Model summary
router.get('/plans', (_req, res) => {
  res.json({
    plans: PLAN_CATALOG,
    premiumPriceInr: PREMIUM_PRICE_INR,
    validityDays: PREMIUM_VALIDITY_DAYS,
    realQrPaymentsEnabled: config.realQrPaymentsEnabled,
    qrImagePath: '/images/payment-qr.png',
    businessModel: BUSINESS_MODEL_SUMMARY,
  });
});

// Lightweight optional authentication (Free plan never requires login)
router.post('/auth/register', async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (name.length < 2) {
      return res.status(400).json({ error: 'Please enter your name.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (email === 'pallavi@example.com') {
      return res.status(400).json({
        error: 'This email is reserved for the prototype demo user. Click "Try Premium Demo" instead.',
      });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const existing = await findRawUserByEmail(email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await hashPassword(password);
    const user = await createUser({ fullName: name, email, passwordHash });
    const token = signAccessToken(user.userId, { isDemo: false });
    setAuthCookie(res, token, false);
    res.status(201).json({ token, user });
  } catch (err) {
    next(err);
  }
});

router.post('/auth/login', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const rawUser = await findRawUserByEmail(email);
    if (!rawUser || !(await verifyPassword(password, rawUser.passwordHash))) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signAccessToken(rawUser.userId, { isDemo: Boolean(rawUser.isDemoUser) });
    setAuthCookie(res, token, false);
    const {
      passwordHash,
      passwordResetTokenHash,
      passwordResetExpires,
      isDemoUser,
      ...user
    } = rawUser;
    res.json({ token, user });
  } catch (err) {
    next(err);
  }
});

router.get('/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// Manual UPI QR Payment Submission (ALWAYS creates Pending record — NEVER auto-unlocks Premium!)
router.post('/payments/submit', optionalAuth, async (req, res, next) => {
  try {
    const {
      customerName,
      email,
      transactionReference,
      screenshotDataUrl,
    } = req.body || {};

    const cleanName = String(customerName || req.user?.name || '').trim();
    const cleanEmail = String(email || req.user?.email || '').trim().toLowerCase();
    const utr = String(transactionReference || '').trim().toUpperCase();

    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Please enter your name.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (utr.length < 6) {
      return res.status(400).json({
        error: 'Please enter a valid UPI transaction reference / UTR number.',
      });
    }

    // Associate with verified signed-in user if available; otherwise tie to guest email key
    // (NEVER grant Premium just because someone typed "Pallavi" or another user's name!)
    const userId = req.user && !req.user.isDemoUser
      ? req.user.userId
      : `pending_${crypto.createHash('sha256').update(cleanEmail).digest('hex').slice(0, 12)}`;

    const screenshotReference = screenshotDataUrl
      ? await savePrivateScreenshot(screenshotDataUrl)
      : '';

    const paymentRequest = await createPaymentRequest({
      userId,
      customerName: cleanName,
      customerEmail: cleanEmail,
      transactionReference: utr,
      screenshotReference,
      isDemoPayment: !config.realQrPaymentsEnabled,
    });

    res.status(201).json({
      paymentRequest: {
        paymentId: paymentRequest.paymentId,
        amount: paymentRequest.amount,
        transactionReference: paymentRequest.transactionReference,
        status: paymentRequest.status, // Always 'Pending'
        submittedAt: paymentRequest.submittedAt,
        isDemoPayment: paymentRequest.isDemoPayment,
      },
      message:
        'Payment submitted. Your subscription will be activated after manual verification.',
    });
  } catch (err) {
    next(err);
  }
});

router.get('/payments/my-requests', requireAuth, async (req, res, next) => {
  try {
    const requests = await listPaymentRequestsForUser(req.user.userId);
    res.json({
      requests: requests.map((r) => ({
        paymentId: r.paymentId,
        amount: r.amount,
        transactionReference: r.transactionReference,
        status: r.status,
        submittedAt: r.submittedAt,
        verifiedAt: r.verifiedAt,
        verificationNotes: r.verificationNotes,
        isDemoPayment: r.isDemoPayment,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ================= PROTECTED PREMIUM FEATURES =================

router.get('/saved-routes', requireAuth, requirePremium, async (req, res, next) => {
  try {
    const routes = await listSavedRoutes(req.user.userId);
    res.json({ routes });
  } catch (err) {
    next(err);
  }
});

router.post('/saved-routes', requireAuth, requirePremium, async (req, res, next) => {
  try {
    const { routeName, origin, destination, deadline } = req.body || {};
    if (!routeName || !String(routeName).trim()) {
      return res.status(400).json({ error: 'Please enter a name for your saved route.' });
    }
    if (
      !origin ||
      !isValidCoordinate(Number(origin.lat), Number(origin.lon)) ||
      !isWithinIndia(Number(origin.lat), Number(origin.lon))
    ) {
      return res.status(400).json({ error: 'Valid Indian origin coordinates are required.' });
    }
    if (
      !destination ||
      !isValidCoordinate(Number(destination.lat), Number(destination.lon)) ||
      !isWithinIndia(Number(destination.lat), Number(destination.lon))
    ) {
      return res.status(400).json({ error: 'Valid Indian destination coordinates are required.' });
    }

    const saved = await addSavedRoute({
      userId: req.user.userId,
      routeName: String(routeName).trim().slice(0, 80),
      origin: {
        displayName: String(origin.displayName || origin.shortName || 'Origin'),
        shortName: String(origin.shortName || origin.displayName || 'Origin'),
        lat: Number(origin.lat),
        lon: Number(origin.lon),
      },
      destination: {
        displayName: String(destination.displayName || destination.shortName || 'Destination'),
        shortName: String(destination.shortName || destination.displayName || 'Destination'),
        lat: Number(destination.lat),
        lon: Number(destination.lon),
      },
      deadline: /^\d{2}:\d{2}$/.test(String(deadline || '')) ? deadline : '09:00',
    });
    res.status(201).json({ route: saved });
  } catch (err) {
    next(err);
  }
});

router.delete('/saved-routes/:id', requireAuth, requirePremium, async (req, res, next) => {
  try {
    const deleted = await deleteSavedRoute(req.user.userId, req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Saved route not found.' });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

router.get('/travel-history', requireAuth, requirePremium, async (req, res, next) => {
  try {
    const history = await listTravelHistory(req.user.userId, 100);
    res.json({ history });
  } catch (err) {
    next(err);
  }
});

router.post('/travel-history', requireAuth, requirePremium, async (req, res, next) => {
  try {
    const {
      routeDetails,
      predictedTravelTime,
      observedTravelTime,
      onTimeProbability,
      journeyDate,
    } = req.body || {};

    const predNum = Number(predictedTravelTime);
    const probNum = Number(onTimeProbability);
    const obsNum =
      observedTravelTime !== undefined && observedTravelTime !== null && observedTravelTime !== ''
        ? Number(observedTravelTime)
        : null;

    if (!Number.isFinite(predNum) || predNum <= 0) {
      return res.status(400).json({ error: 'Valid predicted travel time (minutes) is required.' });
    }
    if (!Number.isFinite(probNum) || probNum < 0 || probNum > 100) {
      return res.status(400).json({ error: 'Valid on-time probability (0-100%) is required.' });
    }
    if (obsNum !== null && (!Number.isFinite(obsNum) || obsNum <= 0)) {
      return res.status(400).json({ error: 'Observed travel time must be a positive number.' });
    }

    const entry = await addTravelHistory({
      userId: req.user.userId,
      routeDetails: {
        routeId: String(routeDetails?.routeId || ''),
        routeLabel: String(routeDetails?.routeLabel || 'Saved journey').slice(0, 100),
        origin: String(routeDetails?.origin || ''),
        destination: String(routeDetails?.destination || ''),
        distanceKm: Number.isFinite(Number(routeDetails?.distanceKm))
          ? Number(routeDetails.distanceKm)
          : null,
      },
      predictedTravelTime: Number(predNum.toFixed(1)),
      observedTravelTime: obsNum !== null ? Number(obsNum.toFixed(1)) : null,
      onTimeProbability: Number(probNum.toFixed(1)),
      journeyDate: journeyDate ? new Date(journeyDate) : new Date(),
    });
    res.status(201).json({ entry });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics', requireAuth, requirePremium, async (req, res, next) => {
  try {
    const history = await listTravelHistory(req.user.userId, 200);
    const observed = history.filter(
      (h) => h.observedTravelTime !== null && h.observedTravelTime !== undefined
    );

    res.json({
      totalJourneys: history.length,
      observedJourneys: observed.length,
      avgPredictedTimeMin: history.length
        ? Number((history.reduce((s, h) => s + h.predictedTravelTime, 0) / history.length).toFixed(1))
        : null,
      avgObservedTimeMin: observed.length
        ? Number((observed.reduce((s, h) => s + h.observedTravelTime, 0) / observed.length).toFixed(1))
        : null,
      avgOnTimeProbability: history.length
        ? Number((history.reduce((s, h) => s + h.onTimeProbability, 0) / history.length).toFixed(1))
        : null,
      avgDifferenceMin: observed.length
        ? Number(
            (
              observed.reduce((s, h) => s + (h.observedTravelTime - h.predictedTravelTime), 0) /
              observed.length
            ).toFixed(1)
          )
        : null,
      note: 'Predicted and actual observed travel times are displayed separately.',
    });
  } catch (err) {
    next(err);
  }
});

router.get('/journey-reports/export.csv', requireAuth, requirePremium, async (req, res, next) => {
  try {
    const history = await listTravelHistory(req.user.userId, 500);
    const header = [
      'Journey Date',
      'Route',
      'Origin',
      'Destination',
      'Distance (km)',
      'Predicted Travel Time (min)',
      'Observed Travel Time (min)',
      'On-Time Probability (%)',
    ];
    const rows = history.map((h) => [
      new Date(h.journeyDate).toISOString(),
      h.routeDetails?.routeLabel || '',
      h.routeDetails?.origin || '',
      h.routeDetails?.destination || '',
      h.routeDetails?.distanceKm ?? '',
      h.predictedTravelTime,
      h.observedTravelTime ?? '',
      h.onTimeProbability,
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map(sanitizeCsvCell).join(','))
      .join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="routesense-journey-report.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

router.post('/departure-recommendation', requireAuth, requirePremium, (req, res, next) => {
  try {
    const { arrivalDeadlineTime, p95TravelTimeMin, safetyBufferMin = 5 } = req.body || {};
    const p95 = Number(p95TravelTimeMin);
    const buffer = Math.max(0, Math.min(60, Number(safetyBufferMin) || 0));

    if (!Number.isFinite(p95) || p95 <= 0) {
      return res.status(400).json({ error: 'Valid P95 travel time (minutes) is required.' });
    }

    const deadlineDate = resolveIndiaDeadlineDate(arrivalDeadlineTime);
    const leaveDate = new Date(deadlineDate.getTime() - (p95 + buffer) * 60000);
    const shouldLeaveNow = leaveDate.getTime() <= Date.now();

    res.json({
      arrivalDeadlineIso: deadlineDate.toISOString(),
      recommendedDepartureIso: leaveDate.toISOString(),
      p95TravelTimeMin: p95,
      safetyBufferMin: buffer,
      shouldLeaveNow,
      deadlineRiskAlert: shouldLeaveNow
        ? 'Deadline risk: current time is inside or past the P95 departure window.'
        : null,
    });
  } catch (err) {
    next(err);
  }
});

// Controlled-interval reliability refresh for active Premium journeys
const refreshCooldowns = new Map();
router.post('/refresh-reliability', requireAuth, requirePremium, async (req, res, next) => {
  try {
    const lastAt = refreshCooldowns.get(req.user.userId) || 0;
    if (Date.now() - lastAt < 45000) {
      return res.status(429).json({
        error: 'Reliability refreshes are limited to once every 45 seconds.',
      });
    }
    refreshCooldowns.set(req.user.userId, Date.now());

    const { origin, destination, arrivalDeadlineIso, preference = 'reliable' } = req.body || {};
    if (
      !origin ||
      !destination ||
      !isValidCoordinate(Number(origin.lat), Number(origin.lon)) ||
      !isValidCoordinate(Number(destination.lat), Number(destination.lon))
    ) {
      return res.status(400).json({ error: 'Valid origin and destination coordinates required.' });
    }

    const evaluated = await evaluateCorridor({
      origin: {
        displayName: origin.displayName || 'Origin',
        shortName: origin.shortName || 'Origin',
        lat: Number(origin.lat),
        lon: Number(origin.lon),
      },
      destination: {
        displayName: destination.displayName || 'Destination',
        shortName: destination.shortName || 'Destination',
        lat: Number(destination.lat),
        lon: Number(destination.lon),
      },
      deadlineIso: arrivalDeadlineIso,
      preference,
    });

    const best = evaluated.routes[0];
    res.json({
      refreshedAtIso: new Date().toISOString(),
      predictedTravelTimeMin: best.predictedTravelTimeMin,
      p95TravelTimeMin: best.p95TravelTimeMin,
      onTimeProbability: best.onTimeProbability,
      deadlineRiskLevel: best.deadlineRiskLevel,
      estimatedArrivalIso: best.estimatedArrivalIso,
      trafficCondition: best.traffic?.live ? best.traffic.condition : 'Live traffic information unavailable.',
    });
  } catch (err) {
    next(err);
  }
});

export default router;
