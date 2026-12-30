import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  addRouteHistory,
  isUserPremiumActive,
  listPaymentRequestsForUser,
  listRouteHistory,
  updateUserProfile,
} from '../services/subscriptionStore.js';
import { listTripsForUser } from '../services/deliveryStore.js';

const router = express.Router();

// All /api/user/* routes strictly require authentication and scope by verified JWT userId
router.use(requireAuth);

router.get('/profile', (req, res) => {
  res.json({ user: req.user });
});

router.patch('/profile', async (req, res, next) => {
  try {
    const { fullName, accountPurpose, companyName } = req.body || {};
    const updated = await updateUserProfile(req.user.userId, {
      fullName,
      accountPurpose,
      companyName,
    });
    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

router.get('/subscription', (req, res) => {
  const active = isUserPremiumActive(req.user);
  res.json({
    subscription: {
      planType: active ? 'premium' : 'free',
      status: active ? 'active' : req.user.subscriptionStatus,
      startDate: req.user.subscriptionStart,
      expiryDate: req.user.subscriptionExpiry,
    },
  });
});

router.get('/history', async (req, res, next) => {
  try {
    const history = await listRouteHistory(req.user.userId, 100);
    res.json({ history });
  } catch (err) {
    next(err);
  }
});

router.post('/history', async (req, res, next) => {
  try {
    const {
      origin,
      destination,
      selectedRoute,
      travelTime,
      distanceKm,
      arrivalDeadline,
      arrivalProbability,
    } = req.body || {};

    if (!origin || !destination) {
      return res.status(400).json({ error: 'Origin and destination are required.' });
    }
    const entry = await addRouteHistory({
      userId: req.user.userId, // Strictly from verified JWT — NEVER from body!
      origin: String(origin),
      destination: String(destination),
      selectedRoute: String(selectedRoute || ''),
      travelTime: Number(travelTime) || 0,
      distanceKm: distanceKm !== undefined ? Number(distanceKm) : null,
      arrivalDeadline: arrivalDeadline ? new Date(arrivalDeadline) : null,
      arrivalProbability: Number(arrivalProbability) || 0,
    });
    res.status(201).json({ entry });
  } catch (err) {
    next(err);
  }
});

router.get('/deliveries', async (req, res, next) => {
  try {
    if (!isUserPremiumActive(req.user)) {
      return res.status(403).json({
        error: 'An active Premium subscription is required to access delivery trips.',
      });
    }
    const trips = await listTripsForUser(req.user.userId);
    res.json({ trips });
  } catch (err) {
    next(err);
  }
});

router.get('/payments', async (req, res, next) => {
  try {
    const payments = await listPaymentRequestsForUser(req.user.userId);
    res.json({
      payments: payments.map((p) => ({
        paymentId: p.paymentId,
        amount: p.amount,
        transactionReference: p.transactionReference,
        verificationStatus: p.status,
        status: p.status,
        submittedAt: p.submittedAt,
        verifiedAt: p.verifiedAt,
        verificationNotes: p.verificationNotes,
        isDemoPayment: p.isDemoPayment,
      })),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
