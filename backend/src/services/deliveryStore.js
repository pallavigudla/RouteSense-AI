import crypto from 'node:crypto';
import { isDBConnected } from '../config/db.js';
import { DeliveryTrip } from '../models/DeliveryTrip.js';
import { DeliveryStop } from '../models/DeliveryStop.js';
import { DeliveryReport } from '../models/DeliveryReport.js';

const mem = {
  trips: new Map(), // tripId -> trip
  stops: new Map(), // tripId -> stop[]
  reports: [],
};

const makeTripId = () => `trip_${crypto.randomBytes(6).toString('hex')}`;

export async function saveDeliveryTrip({ userId, tripLabel, plan, isDemoTrip = false }) {
  const tripId = makeTripId();
  const tripDoc = {
    tripId,
    userId,
    tripLabel: tripLabel || (isDemoTrip ? 'Andhra Pradesh Demo Delivery Route' : 'Delivery Trip'),
    startingLocation: plan.startingLocation,
    departureTime: new Date(plan.departureTime),
    returnToWarehouse: Boolean(plan.returnToWarehouse),
    optimizedStopSequence: plan.optimizedStopSequence,
    totalDistance: plan.totalDistance,
    predictedTotalTime: plan.predictedTotalTime,
    routeGeometry: plan.routeGeometry,
    trafficSummary: plan.trafficSummary,
    weatherSummary: plan.weatherSummary,
    alerts: plan.alerts || [],
    suggestedSequence: plan.suggestedSequence || [],
    tripStatus: 'Planned',
    isDemoTrip: Boolean(isDemoTrip),
    createdAt: new Date(),
  };

  const stopDocs = plan.stops.map((s) => ({
    tripId,
    userId,
    sequenceOrder: s.sequenceOrder,
    orderId: s.orderId,
    destination: s.destination,
    shortName: s.shortName,
    coordinates: s.coordinates,
    deadline: new Date(s.deadline),
    deadlineTime: s.deadlineTime,
    priority: s.priority,
    unloadingMin: s.unloadingMin,
    legDistanceKm: s.legDistanceKm,
    legTravelTimeMin: s.legTravelTimeMin,
    predictedArrival: new Date(s.predictedArrival),
    p95Arrival: new Date(s.p95Arrival),
    arrivalProbability: s.arrivalProbability,
    actualCompletionTime: null,
    status: s.status,
  }));

  if (isDBConnected()) {
    await DeliveryTrip.create(tripDoc);
    await DeliveryStop.insertMany(stopDocs);
  } else {
    mem.trips.set(tripId, tripDoc);
    mem.stops.set(tripId, stopDocs);
  }

  return { trip: tripDoc, stops: stopDocs };
}

export async function listTripsForUser(userId) {
  let trips = [];
  if (isDBConnected()) {
    trips = await DeliveryTrip.find({ userId }).sort({ createdAt: -1 }).lean();
  } else {
    trips = [...mem.trips.values()]
      .filter((t) => t.userId === userId)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  const out = [];
  for (const t of trips) {
    const stops = await getStopsForTrip(userId, t.tripId);
    out.push({ ...t, stops });
  }
  return out;
}

export async function getTripById(userId, tripId) {
  let trip = null;
  if (isDBConnected()) {
    trip = await DeliveryTrip.findOne({ tripId, userId }).lean();
  } else {
    const t = mem.trips.get(tripId);
    trip = t && t.userId === userId ? t : null;
  }
  if (!trip) return null;
  const stops = await getStopsForTrip(userId, tripId);
  return { ...trip, stops };
}

export async function getStopsForTrip(userId, tripId) {
  if (isDBConnected()) {
    return DeliveryStop.find({ tripId, userId }).sort({ sequenceOrder: 1 }).lean();
  }
  return [...(mem.stops.get(tripId) || [])]
    .filter((s) => s.userId === userId)
    .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
}

export async function updateTripAndStops({ userId, tripId, tripPatch, updatedStops }) {
  if (isDBConnected()) {
    const trip = await DeliveryTrip.findOneAndUpdate(
      { tripId, userId },
      { $set: tripPatch },
      { new: true }
    ).lean();
    if (Array.isArray(updatedStops)) {
      await DeliveryStop.deleteMany({ tripId, userId });
      await DeliveryStop.insertMany(updatedStops.map((s) => ({ ...s, tripId, userId })));
    }
    const stops = await getStopsForTrip(userId, tripId);
    return { ...trip, stops };
  }

  const existing = mem.trips.get(tripId);
  if (!existing || existing.userId !== userId) return null;
  const updatedTrip = { ...existing, ...tripPatch };
  mem.trips.set(tripId, updatedTrip);
  if (Array.isArray(updatedStops)) {
    mem.stops.set(tripId, updatedStops);
  }
  return { ...updatedTrip, stops: await getStopsForTrip(userId, tripId) };
}

export async function saveDeliveryReport(record) {
  if (isDBConnected()) {
    const doc = await DeliveryReport.create(record);
    return doc.toObject();
  }
  const saved = { ...record, generatedAt: new Date() };
  mem.reports.push(saved);
  return saved;
}

export async function computeDeliveryAnalytics(userId) {
  const trips = await listTripsForUser(userId);
  const allStops = trips.flatMap((t) => t.stops || []);
  const completed = allStops.filter((s) => s.status === 'Completed' && s.actualCompletionTime);
  const pending = allStops.filter((s) => s.status !== 'Completed');
  const onTimeObserved = completed.filter(
    (s) => new Date(s.actualCompletionTime).getTime() <= new Date(s.deadline).getTime()
  );
  const delayedObserved = completed.filter(
    (s) => new Date(s.actualCompletionTime).getTime() > new Date(s.deadline).getTime()
  );

  const totalDistanceKm = Number(
    trips.reduce((sum, t) => sum + Number(t.totalDistance || 0), 0).toFixed(1)
  );
  const totalRecordedTravelMin = Number(
    completed
      .reduce((sum, s) => sum + Number(s.legTravelTimeMin || 0), 0)
      .toFixed(1)
  );
  const avgPredictedReliability = allStops.length
    ? Number(
        (allStops.reduce((sum, s) => sum + Number(s.arrivalProbability || 0), 0) / allStops.length).toFixed(1)
      )
    : null;
  const observedOnTimeRate = completed.length
    ? Number(((onTimeObserved.length / completed.length) * 100).toFixed(1))
    : null;

  return {
    totalTrips: trips.length,
    totalDeliveries: allStops.length,
    completedDeliveries: completed.length,
    pendingDeliveries: pending.length,
    onTimeDeliveries: onTimeObserved.length,
    delayedDeliveries: delayedObserved.length,
    observedOnTimeRate,
    avgPredictedReliability,
    totalDistanceKm,
    totalRecordedTravelMin,
    note: 'Observed on-time delivery rate is calculated strictly from completed deliveries and kept separate from predicted arrival probabilities.',
  };
}
