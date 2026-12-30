import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSequenceCumulative } from '../src/services/deliveryOptimizer.js';

test('cumulative correlated Monte Carlo propagates unloading time & earlier leg delays across stops', () => {
  const now = Date.now();
  const baseParams = {
    sequence: [1, 2],
    matrix: {
      distancesKm: [
        [0, 10, 20],
        [10, 0, 12],
        [20, 12, 0],
      ],
      durationsMin: [
        [0, 15, 30],
        [15, 0, 18],
        [30, 18, 0],
      ],
    },
    rfMatrix: [
      [0, 18, 35],
      [18, 0, 22],
      [35, 22, 0],
    ],
    stdMatrix: [
      [0, 2, 3],
      [2, 0, 2],
      [3, 2, 0],
    ],
    corridorContext: {
      trafficLive: true,
      congestionRatio: 0.35,
      incidentCount: 1,
      weatherSeverity: 0.25,
      accidentRisk: 0.2,
    },
    departureTimeMs: now,
    trials: 2000,
    seed: 123,
  };

  const quickUnload = evaluateSequenceCumulative({
    ...baseParams,
    stops: [
      {
        orderId: 'O1',
        destination: { displayName: 'Stop 1', shortName: 'Stop 1', lat: 16.43, lon: 80.57 },
        deadlineIso: new Date(now + 45 * 60000).toISOString(),
        deadlineTime: '11:00',
        priority: 'High',
        unloadingMin: 0,
      },
      {
        orderId: 'O2',
        destination: { displayName: 'Stop 2', shortName: 'Stop 2', lat: 16.31, lon: 80.44 },
        deadlineIso: new Date(now + 55 * 60000).toISOString(),
        deadlineTime: '11:15',
        priority: 'High',
        unloadingMin: 0,
      },
    ],
  });

  const longUnload = evaluateSequenceCumulative({
    ...baseParams,
    stops: [
      {
        orderId: 'O1',
        destination: { displayName: 'Stop 1', shortName: 'Stop 1', lat: 16.43, lon: 80.57 },
        deadlineIso: new Date(now + 45 * 60000).toISOString(),
        deadlineTime: '11:00',
        priority: 'High',
        unloadingMin: 25,
      },
      {
        orderId: 'O2',
        destination: { displayName: 'Stop 2', shortName: 'Stop 2', lat: 16.31, lon: 80.44 },
        deadlineIso: new Date(now + 55 * 60000).toISOString(),
        deadlineTime: '11:15',
        priority: 'High',
        unloadingMin: 0,
      },
    ],
  });

  // Stop 2 arrival time MUST increase strictly when Stop 1 takes 25 min to unload
  const s2Quick = new Date(quickUnload.stopResults[1].predictedArrival).getTime();
  const s2Long = new Date(longUnload.stopResults[1].predictedArrival).getTime();
  assert.ok(s2Long > s2Quick + 20 * 60000, 'Expected unloading delay at Stop 1 to push Stop 2 arrival');
  assert.ok(longUnload.stopResults[1].arrivalProbability < quickUnload.stopResults[1].arrivalProbability);
});
