/**
 * Automated GPS trace tests (TESTING ENVIRONMENT ONLY — simulated trace).
 * Live navigation never simulates GPS movement.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapStepsToRouteVertices,
  findNearestPolylineVertex,
  selectActiveManeuver,
  getVoiceAnnouncement,
  evaluateOffRoute,
  isDestinationArrived,
  computeBearingDeg,
} from '../src/utils/navigationEngine.js';

// Simulated trace along a short ~1.4 km urban corridor
const routeCoords = [
  [16.5062, 80.6480], // 0: start
  [16.5085, 80.6480], // 1: ~255 m north
  [16.5108, 80.6480], // 2: ~510 m north
  [16.5130, 80.6480], // 3: ~756 m north (turn left here)
  [16.5130, 80.6515], // 4: ~375 m east
  [16.5130, 80.6545], // 5: destination
];

const sampleSteps = [
  {
    instruction: 'Continue straight on MG Road',
    maneuverType: 'depart',
    modifier: 'straight',
    location: { lat: 16.5062, lon: 80.6480 },
  },
  {
    instruction: 'Turn left onto NH165',
    maneuverType: 'turn',
    modifier: 'left',
    location: { lat: 16.5130, lon: 80.6480 },
  },
  {
    instruction: 'Arrive at destination',
    maneuverType: 'arrive',
    modifier: '',
    location: { lat: 16.5130, lon: 80.6545 },
  },
];

test('maps steps, advances automatically after passing turn, and computes bearing', () => {
  const mapped = mapStepsToRouteVertices(sampleSteps, routeCoords);
  assert.equal(mapped[1].vertexIndex, 3);

  // Before turn (vertex 2)
  const before = selectActiveManeuver(mapped, 2, routeCoords);
  assert.equal(before.currentStep.instruction, 'Turn left onto NH165');
  assert.equal(before.nextStep.instruction, 'Arrive at destination');
  assert.ok(before.distanceToManeuverMeters > 200 && before.distanceToManeuverMeters < 300);

  // After passing turn (vertex 4)
  const after = selectActiveManeuver(mapped, 4, routeCoords);
  assert.equal(after.currentStep.instruction, 'Arrive at destination');

  // Bearing north is ~0 deg
  const b = computeBearingDeg(16.5062, 80.6480, 16.5130, 80.6480);
  assert.ok(b < 5 || b > 355);
});

test('voice announcements fire at 500m, 200m, now without duplicates', () => {
  const announced = new Set();
  const step = { stepIndex: 1, instruction: 'Turn left onto NH165', maneuverType: 'turn' };

  const a500 = getVoiceAnnouncement({ step, distanceMeters: 495, announcedKeys: announced });
  assert.equal(a500, 'In 500 metres, turn left onto NH165.');
  // Duplicate check
  assert.equal(getVoiceAnnouncement({ step, distanceMeters: 470, announcedKeys: announced }), null);

  const a200 = getVoiceAnnouncement({ step, distanceMeters: 190, announcedKeys: announced });
  assert.equal(a200, 'In 200 metres, turn left onto NH165.');

  const aNow = getVoiceAnnouncement({ step, distanceMeters: 25, announcedKeys: announced });
  assert.equal(aNow, 'Turn left onto NH165 now.');

  const arr = getVoiceAnnouncement({ arrived: true, announcedKeys: announced });
  assert.equal(arr, 'You have arrived at your destination.');
  assert.equal(getVoiceAnnouncement({ arrived: true, announcedKeys: announced }), null);
});

test('off-route detection ignores brief GPS spikes and noisy fixes', () => {
  // Noisy fix ignored
  const noisy = evaluateOffRoute({ distanceFromRouteMeters: 300, accuracyMeters: 120, consecutiveOffRoute: 0 });
  assert.equal(noisy.isOffRoute, false);
  assert.equal(noisy.ignoredNoisyFix, true);

  // Single off-route spike does NOT declare deviation
  const s1 = evaluateOffRoute({ distanceFromRouteMeters: 180, accuracyMeters: 15, consecutiveOffRoute: 0 });
  assert.equal(s1.isOffRoute, false);
  assert.equal(s1.consecutiveOffRoute, 1);

  const s2 = evaluateOffRoute({ distanceFromRouteMeters: 180, accuracyMeters: 15, consecutiveOffRoute: s1.consecutiveOffRoute });
  assert.equal(s2.isOffRoute, false);

  // 3rd consecutive genuine deviation declares off-route
  const s3 = evaluateOffRoute({ distanceFromRouteMeters: 180, accuracyMeters: 15, consecutiveOffRoute: s2.consecutiveOffRoute });
  assert.equal(s3.isOffRoute, true);
});

test('destination arrival requires both proximity and route progress', () => {
  assert.equal(isDestinationArrived({ distanceToDestMeters: 20, accuracyMeters: 15, progressRatio: 0.4 }), false);
  assert.equal(isDestinationArrived({ distanceToDestMeters: 200, accuracyMeters: 15, progressRatio: 0.95 }), false);
  assert.equal(isDestinationArrived({ distanceToDestMeters: 30, accuracyMeters: 15, progressRatio: 0.96 }), true);

  const near = findNearestPolylineVertex(16.5130, 80.6544, routeCoords, 0);
  assert.equal(near.index, 5);
});
