import express from 'express';
import { requireAuth, requirePremium } from '../middleware/auth.js';
import { planOrRecalculateDeliveryTrip } from '../services/deliveryOptimizer.js';
import {
  computeDeliveryAnalytics,
  getTripById,
  listTripsForUser,
  saveDeliveryReport,
  saveDeliveryTrip,
  updateTripAndStops,
} from '../services/deliveryStore.js';
import { DEMO_USER_ID } from '../services/subscriptionStore.js';

const router = express.Router();

function sanitizeCsvCell(val) {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

// Genuine Andhra Pradesh locations used for Pallavi's clearly labeled demo delivery trip
const PALLAVI_DEMO_WAREHOUSE = {
  displayName: 'Vijayawada Central Depot, Andhra Pradesh, India',
  shortName: 'Vijayawada Depot',
  lat: 16.5115,
  lon: 80.616,
};

function buildPallaviDemoStops() {
  const fmt = (offsetMin) => {
    const d = new Date(Date.now() + offsetMin * 60000);
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
        .formatToParts(d)
        .map((p) => [p.type, p.value])
    );
    return `${String(Number(parts.hour) % 24).padStart(2, '0')}:${parts.minute}`;
  };

  return [
    {
      orderId: 'AP-101',
      destination: {
        displayName: 'Mangalagiri, Guntur, Andhra Pradesh, India',
        shortName: 'Mangalagiri',
        lat: 16.4307,
        lon: 80.5681,
      },
      deadlineTime: fmt(90),
      priority: 'High',
      unloadingMin: 8,
    },
    {
      orderId: 'AP-102',
      destination: {
        displayName: 'Guntur, Andhra Pradesh, India',
        shortName: 'Guntur',
        lat: 16.3067,
        lon: 80.4365,
      },
      deadlineTime: fmt(140),
      priority: 'High',
      unloadingMin: 10,
    },
    {
      orderId: 'AP-103',
      destination: {
        displayName: 'Tenali, Guntur, Andhra Pradesh, India',
        shortName: 'Tenali',
        lat: 16.2428,
        lon: 80.64,
      },
      deadlineTime: fmt(210),
      priority: 'Medium',
      unloadingMin: 10,
    },
    {
      orderId: 'AP-104',
      destination: {
        displayName: 'Gannavaram, Krishna, Andhra Pradesh, India',
        shortName: 'Gannavaram',
        lat: 16.5416,
        lon: 80.8054,
      },
      deadlineTime: fmt(280),
      priority: 'Low',
      unloadingMin: 8,
    },
    {
      orderId: 'AP-105',
      destination: {
        displayName: 'Nunna, NTR District, Andhra Pradesh, India',
        shortName: 'Nunna',
        lat: 16.565,
        lon: 80.684,
      },
      deadlineTime: fmt(330),
      priority: 'Medium',
      unloadingMin: 6,
    },
  ];
}

// All delivery endpoints strictly enforce Premium access on the backend
router.use(requireAuth, requirePremium);

router.get('/trips', async (req, res, next) => {
  try {
    let trips = await listTripsForUser(req.user.userId);
    // Auto-create Pallavi's 5-stop AP demo delivery trip on first visit (real OSRM + RF + Monte Carlo!)
    if (req.user.isDemoUser && req.user.userId === DEMO_USER_ID && trips.length === 0) {
      const plan = await planOrRecalculateDeliveryTrip({
        startingLocation: PALLAVI_DEMO_WAREHOUSE,
        stops: buildPallaviDemoStops(),
        returnToWarehouse: false,
      });
      await saveDeliveryTrip({
        userId: req.user.userId,
        tripLabel: 'Andhra Pradesh Demo Delivery Route (5 Stops)',
        plan,
        isDemoTrip: true,
      });
      trips = await listTripsForUser(req.user.userId);
    }
    res.json({ trips });
  } catch (err) {
    next(err);
  }
});

router.post('/trips/plan', async (req, res, next) => {
  try {
    const {
      tripLabel,
      startingLocation,
      stops,
      departureTimeIso,
      returnToWarehouse = false,
      manualOrderIds = null,
    } = req.body || {};

    const plan = await planOrRecalculateDeliveryTrip({
      startingLocation,
      stops,
      departureTimeIso,
      returnToWarehouse: Boolean(returnToWarehouse),
      manualOrderIds,
    });

    const saved = await saveDeliveryTrip({
      userId: req.user.userId,
      tripLabel: tripLabel || 'Delivery Trip',
      plan,
      isDemoTrip: Boolean(req.user.isDemoUser),
    });

    res.status(201).json({
      trip: { ...saved.trip, stops: saved.stops, heuristicNote: plan.heuristicNote },
    });
  } catch (err) {
    next(err);
  }
});

// Recalculate after manual operator reorder / confirmation
router.post('/trips/:tripId/reorder', async (req, res, next) => {
  try {
    const trip = await getTripById(req.user.userId, req.params.tripId);
    if (!trip) return res.status(404).json({ error: 'Delivery trip not found.' });

    const { orderedOrderIds } = req.body || {};
    if (!Array.isArray(orderedOrderIds) || !orderedOrderIds.length) {
      return res.status(400).json({ error: 'Ordered stop IDs are required.' });
    }

    const completedStops = trip.stops.filter((s) => s.status === 'Completed');
    const pendingStops = trip.stops.filter((s) => s.status !== 'Completed');
    if (!pendingStops.length) {
      return res.json({ trip });
    }

    const originNode = completedStops.length
      ? {
          displayName: completedStops[completedStops.length - 1].destination,
          shortName: completedStops[completedStops.length - 1].shortName,
          lat: completedStops[completedStops.length - 1].coordinates.lat,
          lon: completedStops[completedStops.length - 1].coordinates.lon,
        }
      : trip.startingLocation;

    const pendingOrderIds = orderedOrderIds.filter((id) =>
      pendingStops.some((s) => s.orderId === id)
    );

    const plan = await planOrRecalculateDeliveryTrip({
      startingLocation: originNode,
      stops: pendingStops.map((s) => ({
        orderId: s.orderId,
        destination: {
          displayName: s.destination,
          shortName: s.shortName,
          lat: s.coordinates.lat,
          lon: s.coordinates.lon,
        },
        deadlineIso: s.deadline,
        deadlineTime: s.deadlineTime,
        priority: s.priority,
        unloadingMin: s.unloadingMin,
      })),
      departureTimeIso: completedStops.length ? new Date().toISOString() : trip.departureTime,
      returnToWarehouse: trip.returnToWarehouse,
      manualOrderIds: pendingOrderIds,
    });

    const mergedStops = [
      ...completedStops.map((s, idx) => ({ ...s, sequenceOrder: idx + 1 })),
      ...plan.stops.map((s, idx) => ({
        ...s,
        tripId: trip.tripId,
        userId: req.user.userId,
        sequenceOrder: completedStops.length + idx + 1,
        deadline: new Date(s.deadline),
        predictedArrival: new Date(s.predictedArrival),
        p95Arrival: new Date(s.p95Arrival),
        actualCompletionTime: null,
      })),
    ];

    const updated = await updateTripAndStops({
      userId: req.user.userId,
      tripId: trip.tripId,
      tripPatch: {
        optimizedStopSequence: mergedStops.map((s) => s.orderId),
        totalDistance: plan.totalDistance,
        predictedTotalTime: plan.predictedTotalTime,
        routeGeometry: plan.routeGeometry,
        trafficSummary: plan.trafficSummary,
        weatherSummary: plan.weatherSummary,
        alerts: plan.alerts,
        suggestedSequence: plan.suggestedSequence,
      },
      updatedStops: mergedStops,
    });

    res.json({ trip: updated });
  } catch (err) {
    next(err);
  }
});

// Mark a delivery stop completed (explicit operator action — NEVER inferred from GPS!)
router.post('/trips/:tripId/stops/:orderId/deliver', async (req, res, next) => {
  try {
    const trip = await getTripById(req.user.userId, req.params.tripId);
    if (!trip) return res.status(404).json({ error: 'Delivery trip not found.' });

    const target = trip.stops.find((s) => s.orderId === req.params.orderId);
    if (!target) return res.status(404).json({ error: 'Delivery stop not found.' });

    const now = new Date();
    const updatedTarget = {
      ...target,
      status: 'Completed',
      actualCompletionTime: now,
    };

    const completed = trip.stops
      .filter((s) => s.status === 'Completed' && s.orderId !== target.orderId)
      .concat(updatedTarget);
    const remaining = trip.stops.filter(
      (s) => s.status !== 'Completed' && s.orderId !== target.orderId
    );

    if (!remaining.length) {
      const mergedStops = [...completed].map((s, idx) => ({ ...s, sequenceOrder: idx + 1 }));
      const finished = await updateTripAndStops({
        userId: req.user.userId,
        tripId: trip.tripId,
        tripPatch: { tripStatus: 'Completed', alerts: [], suggestedSequence: [] },
        updatedStops: mergedStops,
      });
      return res.json({ trip: finished });
    }

    // Recalculate remaining stops cumulatively starting from NOW at the completed stop
    const plan = await planOrRecalculateDeliveryTrip({
      startingLocation: {
        displayName: updatedTarget.destination,
        shortName: updatedTarget.shortName,
        lat: updatedTarget.coordinates.lat,
        lon: updatedTarget.coordinates.lon,
      },
      stops: remaining.map((s) => ({
        orderId: s.orderId,
        destination: {
          displayName: s.destination,
          shortName: s.shortName,
          lat: s.coordinates.lat,
          lon: s.coordinates.lon,
        },
        deadlineIso: s.deadline,
        deadlineTime: s.deadlineTime,
        priority: s.priority,
        unloadingMin: s.unloadingMin,
      })),
      departureTimeIso: now.toISOString(),
      returnToWarehouse: trip.returnToWarehouse,
      manualOrderIds: remaining.map((s) => s.orderId),
    });

    const mergedStops = [
      ...completed.map((s, idx) => ({ ...s, sequenceOrder: idx + 1 })),
      ...plan.stops.map((s, idx) => ({
        ...s,
        tripId: trip.tripId,
        userId: req.user.userId,
        sequenceOrder: completed.length + idx + 1,
        deadline: new Date(s.deadline),
        predictedArrival: new Date(s.predictedArrival),
        p95Arrival: new Date(s.p95Arrival),
        actualCompletionTime: null,
      })),
    ];

    const updated = await updateTripAndStops({
      userId: req.user.userId,
      tripId: trip.tripId,
      tripPatch: {
        tripStatus: 'In Progress',
        optimizedStopSequence: mergedStops.map((s) => s.orderId),
        predictedTotalTime: plan.predictedTotalTime,
        routeGeometry: plan.routeGeometry,
        trafficSummary: plan.trafficSummary,
        weatherSummary: plan.weatherSummary,
        alerts: plan.alerts,
        suggestedSequence: plan.suggestedSequence,
      },
      updatedStops: mergedStops,
    });

    res.json({ trip: updated });
  } catch (err) {
    next(err);
  }
});

router.get('/analytics', async (req, res, next) => {
  try {
    const analytics = await computeDeliveryAnalytics(req.user.userId);
    res.json(analytics);
  } catch (err) {
    next(err);
  }
});

router.get('/trips/:tripId/export.csv', async (req, res, next) => {
  try {
    const trip = await getTripById(req.user.userId, req.params.tripId);
    if (!trip) return res.status(404).json({ error: 'Delivery trip not found.' });

    const completed = trip.stops.filter((s) => s.status === 'Completed' && s.actualCompletionTime);
    const onTime = completed.filter(
      (s) => new Date(s.actualCompletionTime).getTime() <= new Date(s.deadline).getTime()
    );
    await saveDeliveryReport({
      userId: req.user.userId,
      tripId: trip.tripId,
      totalDeliveries: trip.stops.length,
      completedDeliveries: completed.length,
      onTimeDeliveries: onTime.length,
      delayedDeliveries: completed.length - onTime.length,
    });

    const header = [
      'Order ID',
      'Destination',
      'Priority',
      'Deadline',
      'Predicted Arrival',
      'Actual Completion Time',
      'Delivery Status',
      'Predicted Reliability (%)',
    ];
    const rows = trip.stops.map((s) => [
      s.orderId,
      s.destination,
      s.priority,
      new Date(s.deadline).toISOString(),
      s.predictedArrival ? new Date(s.predictedArrival).toISOString() : '',
      s.actualCompletionTime ? new Date(s.actualCompletionTime).toISOString() : '',
      s.status,
      s.arrivalProbability,
    ]);
    const csv = [header, ...rows].map((r) => r.map(sanitizeCsvCell).join(',')).join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="routesense-delivery-${trip.tripId}.csv"`
    );
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

export default router;
