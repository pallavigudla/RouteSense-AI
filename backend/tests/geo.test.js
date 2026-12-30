import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isWithinIndia,
  validateRouteInsideIndia,
  validateRouteDistanceSanity,
  haversineKm,
} from '../src/services/geo.js';

test('accepts major Indian and Andhra Pradesh cities inside India', () => {
  const indianCities = [
    ['Vijayawada', 16.5062, 80.648],
    ['Guntur', 16.3067, 80.4365],
    ['Bhimavaram', 16.5449, 81.5212],
    ['Kakinada', 16.9891, 82.2475],
    ['Rajahmundry', 17.0005, 81.804],
    ['Visakhapatnam', 17.6868, 83.2185],
    ['Hyderabad', 17.385, 78.4867],
    ['Bengaluru', 12.9716, 77.5946],
    ['Chennai', 13.0827, 80.2707],
    ['Mumbai', 19.076, 72.8777],
    ['New Delhi', 28.6139, 77.209],
    ['Kolkata', 22.5726, 88.3639],
    ['Amritsar', 31.634, 74.8723],
    ['Jaisalmer', 26.9157, 70.9083],
    ['Srinagar', 34.0837, 74.7973],
    ['Guwahati', 26.1445, 91.7362],
    ['Port Blair', 11.6234, 92.7265],
  ];
  for (const [name, lat, lon] of indianCities) {
    assert.equal(isWithinIndia(lat, lon), true, `Expected ${name} (${lat}, ${lon}) to be inside India`);
  }
});

test('rejects Pakistan M-5 corridor and other foreign cities', () => {
  const foreignCities = [
    ['Multan (Pakistan M-5)', 30.1575, 71.5249],
    ['Sukkur (Pakistan M-5)', 27.7052, 68.8574],
    ['Lahore (Pakistan)', 31.5204, 74.3587],
    ['Karachi (Pakistan)', 24.8607, 67.0011],
    ['Islamabad (Pakistan)', 33.6844, 73.0479],
    ['Dhaka (Bangladesh)', 23.8103, 90.4125],
    ['Colombo (Sri Lanka)', 6.9271, 79.8612],
    ['Kathmandu (Nepal)', 27.7172, 85.324],
    ['Thimphu (Bhutan)', 27.4728, 89.639],
  ];
  for (const [name, lat, lon] of foreignCities) {
    assert.equal(isWithinIndia(lat, lon), false, `Expected ${name} (${lat}, ${lon}) to be outside India`);
  }
});

test('validateRouteInsideIndia rejects route crossing into Pakistan', () => {
  const badRoute = {
    type: 'LineString',
    coordinates: [
      [80.648, 16.5062], // Vijayawada
      [75.8577, 22.7196], // Indore
      [71.5249, 30.1575], // Multan, Pakistan (M-5!)
      [80.4365, 16.3067], // Guntur
    ],
  };
  const check = validateRouteInsideIndia(badRoute);
  assert.equal(check.valid, false);
});

test('validateRouteDistanceSanity rejects abnormal 3545 km detour for Vijayawada to Guntur', () => {
  const origin = { lat: 16.5062, lon: 80.648 };
  const dest = { lat: 16.3067, lon: 80.4365 };
  assert.ok(haversineKm(origin.lat, origin.lon, dest.lat, dest.lon) < 35);
  assert.equal(validateRouteDistanceSanity(3545, origin, dest).valid, false);
  assert.equal(validateRouteDistanceSanity(34.3, origin, dest).valid, true);
});

test('supports short local routes, AP-TG regional routes, and long interstate routes', () => {
  // College to hostel (~0.8 km)
  assert.equal(
    validateRouteDistanceSanity(1.1, { lat: 16.5657, lon: 81.5218 }, { lat: 16.572, lon: 81.525 }).valid,
    true
  );
  // Village to village (Bhimavaram -> Kovvada ~4 km)
  assert.equal(
    validateRouteDistanceSanity(5.2, { lat: 16.5449, lon: 81.5212 }, { lat: 16.574, lon: 81.545 }).valid,
    true
  );
  // AP -> Telangana interstate (Hyderabad -> Vijayawada ~270 km)
  assert.equal(
    validateRouteDistanceSanity(270, { lat: 17.385, lon: 78.4867 }, { lat: 16.5062, lon: 80.648 }).valid,
    true
  );
  // Long interstate (Mumbai -> New Delhi ~1420 km)
  assert.equal(
    validateRouteDistanceSanity(1420, { lat: 19.076, lon: 72.8777 }, { lat: 28.6139, lon: 77.209 }).valid,
    true
  );
});
