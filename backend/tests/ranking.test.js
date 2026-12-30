import test from 'node:test';
import assert from 'node:assert/strict';
import { rankRoutes } from '../src/services/ranking.js';

const sampleRoutes = [
  {
    routeId: 'r-fast',
    predictedTravelTimeMin: 40,
    distanceKm: 39.5,
    onTimeProbability: 62.0,
    deadlineBufferMin: 5.0,
    hasRoadClosure: false,
  },
  {
    routeId: 'r-short',
    predictedTravelTimeMin: 51,
    distanceKm: 32.1,
    onTimeProbability: 54.0,
    deadlineBufferMin: -6.0,
    hasRoadClosure: false,
  },
  {
    routeId: 'r-reliable',
    predictedTravelTimeMin: 44,
    distanceKm: 42.0,
    onTimeProbability: 91.5,
    deadlineBufferMin: 1.0,
    hasRoadClosure: false,
  },
];

test('fastest ranks by predictedTravelTimeMin ascending and NEVER replaces user choice', () => {
  const res = rankRoutes(sampleRoutes, 'fastest');
  assert.equal(res.preference, 'fastest');
  assert.equal(res.bestRouteId, 'r-fast');
  assert.deepEqual(
    res.routes.map((r) => r.routeId),
    ['r-fast', 'r-reliable', 'r-short']
  );
  assert.ok(res.deadlineRiskWarning, 'Expected deadline risk warning when a much more reliable route exists');
  assert.equal(res.deadlineRiskWarning.recommendedRouteId, 'r-reliable');
});

test('shortest ranks by distanceKm ascending', () => {
  const res = rankRoutes(sampleRoutes, 'shortest');
  assert.equal(res.bestRouteId, 'r-short');
  assert.deepEqual(
    res.routes.map((r) => r.routeId),
    ['r-short', 'r-fast', 'r-reliable']
  );
  assert.ok(res.deadlineRiskWarning);
});

test('reliable ranks by onTimeProbability descending', () => {
  const res = rankRoutes(sampleRoutes, 'reliable');
  assert.equal(res.bestRouteId, 'r-reliable');
  assert.deepEqual(
    res.routes.map((r) => r.routeId),
    ['r-reliable', 'r-fast', 'r-short']
  );
  assert.equal(res.deadlineRiskWarning, null);
});

test('rejects invalid preference', () => {
  assert.throws(() => rankRoutes(sampleRoutes, 'scenic'), /valid route preference/);
});
