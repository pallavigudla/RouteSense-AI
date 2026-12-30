import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  signAccessToken,
  verifyAccessToken,
  hashResetToken,
} from '../src/middleware/auth.js';
import {
  createUser,
  findRawUserByEmail,
  findUserById,
  addRouteHistory,
  listRouteHistory,
  createPaymentRequest,
  approvePaymentRequest,
  rejectPaymentRequest,
  ensureDemoUser,
  computeRealRevenueSummary,
  setUserSubscription,
  addSavedRoute,
  listSavedRoutes,
  isUserPremiumActive,
  savePasswordResetToken,
  consumePasswordResetToken,
} from '../src/services/subscriptionStore.js';
import { saveDeliveryTrip, listTripsForUser } from '../src/services/deliveryStore.js';

test('bcrypt password hashing never stores plaintext and verifies accurately', async () => {
  const hash = await hashPassword('StrongPass!2026');
  assert.notEqual(hash, 'StrongPass!2026');
  assert.ok(hash.startsWith('$2'));
  assert.equal(await verifyPassword('StrongPass!2026', hash), true);
  assert.equal(await verifyPassword('WrongPass', hash), false);
});

test('JWT access tokens sign and reject tampering', () => {
  const tok = signAccessToken('usr_abc', { isDemo: false, rememberMe: false });
  assert.equal(verifyAccessToken(tok).sub, 'usr_abc');
  assert.equal(verifyAccessToken(`${tok}x`), null);
});

test('duplicate email registration is rejected and new accounts default to Free', async () => {
  const email = `dup-${Date.now()}@example.com`;
  const h = await hashPassword('Pass1234');
  const u1 = await createUser({
    fullName: 'First User',
    email,
    passwordHash: h,
    accountPurpose: 'Delivery and Logistics', // MUST NOT grant Premium!
  });
  assert.equal(u1.subscriptionPlan, 'free');
  assert.equal(isUserPremiumActive(u1), false);

  await assert.rejects(
    () =>
      createUser({
        fullName: 'Second User',
        email: email.toUpperCase(),
        passwordHash: h,
      }),
    /already exists/
  );
});

test('User A cannot access User B route history or delivery trips', async () => {
  const h = await hashPassword('Pass1234');
  const userA = await createUser({
    fullName: 'User A',
    email: `a-${Date.now()}@example.com`,
    passwordHash: h,
  });
  const userB = await createUser({
    fullName: 'User B',
    email: `b-${Date.now()}@example.com`,
    passwordHash: h,
  });

  await addRouteHistory({
    userId: userB.userId,
    origin: 'Vijayawada',
    destination: 'Guntur',
    selectedRoute: 'Via NH16',
    travelTime: 40,
    arrivalProbability: 95,
  });
  await saveDeliveryTrip({
    userId: userB.userId,
    tripLabel: 'B Private Trip',
    plan: {
      startingLocation: { displayName: 'Depot B', shortName: 'Depot B', lat: 16.51, lon: 80.61 },
      departureTime: new Date().toISOString(),
      returnToWarehouse: false,
      optimizedStopSequence: ['B-1'],
      totalDistance: 20,
      predictedTotalTime: 35,
      routeGeometry: null,
      trafficSummary: '',
      weatherSummary: '',
      alerts: [],
      suggestedSequence: [],
      stops: [],
    },
  });

  assert.equal((await listRouteHistory(userA.userId)).length, 0);
  assert.equal((await listRouteHistory(userB.userId)).length, 1);
  assert.equal((await listTripsForUser(userA.userId)).length, 0);
  assert.equal((await listTripsForUser(userB.userId)).length, 1);
});

test('payment approval activates ONLY the target account; rejection keeps Free', async () => {
  const h = await hashPassword('Pass1234');
  const target = await createUser({
    fullName: 'Target',
    email: `target-${Date.now()}@example.com`,
    passwordHash: h,
  });
  const bystander = await createUser({
    fullName: 'Bystander',
    email: `bystander-${Date.now()}@example.com`,
    passwordHash: h,
  });

  const pending = await createPaymentRequest({
    userId: target.userId,
    customerName: target.fullName,
    customerEmail: target.email,
    transactionReference: `UTR${Date.now()}AA`,
    isDemoPayment: false,
  });
  assert.equal(isUserPremiumActive(await findUserById(target.userId)), false);

  await approvePaymentRequest(pending.paymentId, 'Confirmed in bank');
  assert.equal(isUserPremiumActive(await findUserById(target.userId)), true);
  assert.equal(isUserPremiumActive(await findUserById(bystander.userId)), false);

  const rej = await createPaymentRequest({
    userId: bystander.userId,
    customerName: bystander.fullName,
    customerEmail: bystander.email,
    transactionReference: `UTR${Date.now()}BB`,
    isDemoPayment: false,
  });
  await rejectPaymentRequest(rej.paymentId, 'Invalid UTR');
  assert.equal(isUserPremiumActive(await findUserById(bystander.userId)), false);
});

test('expired subscriptions lose Premium access while keeping saved routes', async () => {
  const h = await hashPassword('Pass1234');
  const u = await createUser({
    fullName: 'Expired User',
    email: `exp-${Date.now()}@example.com`,
    passwordHash: h,
  });
  await addSavedRoute({
    userId: u.userId,
    routeName: 'Home to Office',
    origin: { displayName: 'Vijayawada', shortName: 'Vijayawada', lat: 16.51, lon: 80.62 },
    destination: { displayName: 'Guntur', shortName: 'Guntur', lat: 16.31, lon: 80.44 },
    deadline: '09:00',
  });
  await setUserSubscription({
    userId: u.userId,
    plan: 'premium',
    status: 'active',
    startDate: new Date(Date.now() - 40 * 86400 * 1000),
    expiryDate: new Date(Date.now() - 5000),
  });
  const checked = await findUserById(u.userId);
  assert.equal(checked.subscriptionPlan, 'free');
  assert.equal(checked.subscriptionStatus, 'expired');
  assert.equal((await listSavedRoutes(u.userId)).length, 1);
});

test('demo user is active Premium, hides internal demo flag from public view, and is excluded from real revenue', async () => {
  const demo = await ensureDemoUser();
  assert.equal(demo.isDemoUser, undefined, 'Internal demo flag must not leak to normal UI');
  assert.equal(isUserPremiumActive(demo), true);
  const summary = await computeRealRevenueSummary();
  assert.equal(summary.demoRecordsExcluded >= 1, true);
});

test('single-use password reset token works once and fails reuse', async () => {
  const email = `reset-${Date.now()}@example.com`;
  const h1 = await hashPassword('OldPass1');
  await createUser({ fullName: 'Reset User', email, passwordHash: h1 });
  const rawTok = 'single-use-reset-token-123';
  const tokHash = hashResetToken(rawTok);
  await savePasswordResetToken(email, tokHash, new Date(Date.now() + 60000));

  const h2 = await hashPassword('NewPass2');
  const updated = await consumePasswordResetToken(tokHash, h2);
  assert.ok(updated);
  const rawAfter = await findRawUserByEmail(email);
  assert.equal(await verifyPassword('NewPass2', rawAfter.passwordHash), true);
  // Reuse must fail
  assert.equal(await consumePasswordResetToken(tokHash, h1), null);
});
