import crypto from 'node:crypto';
import { isDBConnected } from '../config/db.js';
import { User } from '../models/User.js';
import { Subscription } from '../models/Subscription.js';
import { RouteHistory } from '../models/RouteHistory.js';
import { PaymentRequest } from '../models/PaymentRequest.js';
import { SavedRoute } from '../models/SavedRoute.js';
import { TravelHistory } from '../models/TravelHistory.js';

export const DEMO_USER_ID = 'demo-pallavi-seeded';
export const DEMO_EMAIL = 'pallavigudla1313@gmail.com';
export const PREMIUM_PRICE_INR = 99;
export const PREMIUM_VALIDITY_DAYS = 30;

export const PLAN_CATALOG = [
  {
    id: 'free',
    name: 'Free',
    priceInr: 0,
    period: '/month',
    audience: 'For everyday commuters',
    tagline: 'Simple, ad-free navigation with no mandatory login.',
    features: [
      'Current location & destination autocomplete',
      'Fastest, Shortest & Most Reliable routes',
      'Live traffic & weather updates',
      'Accident & road closure alerts',
      'AI travel-time prediction & arrival probability',
      'Full-screen live navigation',
    ],
  },
  {
    id: 'premium',
    name: 'Premium',
    priceInr: PREMIUM_PRICE_INR,
    period: '/month',
    audience: 'For delivery companies and logistics operators',
    tagline: 'Manage multiple deliveries and reduce the risk of missed delivery deadlines.',
    features: [
      'All Free plan features included',
      'Multi-stop Delivery Routes planner (up to 12 stops)',
      'Priority-based (High / Medium / Low) deadline optimization',
      'Cumulative correlated travel-time & arrival reliability',
      'Live multi-stop delivery tracking & Mark as Delivered',
      'Smart delay alerts with operator-confirmed rerouting',
      'Delivery analytics (observed vs predicted rates)',
      'Downloadable CSV delivery reports',
    ],
  },
];

// Process-local fallback store used ONLY when MongoDB Atlas is unreachable
const mem = {
  users: new Map(), // userId -> user
  usersByEmail: new Map(), // email -> userId
  paymentRequests: new Map(), // paymentId -> req
  utrSet: new Set(), // normalized uppercase UTRs
  savedRoutes: [],
  routeHistory: [],
  travelHistory: [],
};

const makeId = (prefix) => `${prefix}_${crypto.randomBytes(8).toString('hex')}`;

export function isUserPremiumActive(user) {
  if (!user) return false;
  if (user.subscriptionPlan !== 'premium') return false;
  if (user.subscriptionStatus !== 'active') return false;
  if (!user.subscriptionExpiry) return false;
  return new Date(user.subscriptionExpiry).getTime() > Date.now();
}

function sanitizeUser(u) {
  if (!u) return null;
  const activePremium = isUserPremiumActive(u);
  const fullName = u.fullName || u.name || 'User';
  return {
    userId: u.userId,
    _id: u._id ? String(u._id) : u.userId,
    fullName,
    name: fullName,
    email: u.email,
    accountPurpose: u.accountPurpose || 'Personal Travel',
    companyName: u.companyName || '',
    subscriptionPlan: activePremium ? 'premium' : 'free',
    subscriptionStatus: activePremium ? 'active' : u.subscriptionStatus === 'expired' ? 'expired' : u.subscriptionStatus || 'none',
    subscriptionStart: u.subscriptionStart || null,
    subscriptionExpiry: u.subscriptionExpiry || null,
    role: u.role || (u.accountPurpose === 'Delivery and Logistics' ? 'Delivery Operator' : 'Commuter'),
    lastLogin: u.lastLogin || null,
    createdAt: u.createdAt || null,
  };
}

/**
 * Enforce server-side subscription expiry while preserving user's saved data.
 */
async function enforceExpiry(user) {
  if (!user) return null;
  if (
    user.subscriptionPlan === 'premium' &&
    user.subscriptionStatus === 'active' &&
    user.subscriptionExpiry &&
    new Date(user.subscriptionExpiry).getTime() <= Date.now()
  ) {
    user.subscriptionPlan = 'free';
    user.subscriptionStatus = 'expired';
    if (isDBConnected()) {
      await User.findOneAndUpdate(
        { userId: user.userId },
        { $set: { subscriptionPlan: 'free', subscriptionStatus: 'expired' } }
      ).catch(() => {});
    } else {
      mem.users.set(user.userId, user);
    }
  }
  return user;
}

export async function seedPallaviFromEnv(passwordHash) {
  if (!passwordHash) return null;
  const start = new Date();
  const expiry = new Date(start.getTime() + PREMIUM_VALIDITY_DAYS * 24 * 60 * 60 * 1000);

  if (isDBConnected()) {
    const existing = await User.findOneAndUpdate(
      { email: DEMO_EMAIL },
      {
        $setOnInsert: { userId: DEMO_USER_ID, email: DEMO_EMAIL },
        $set: {
          fullName: 'Pallavi',
          name: 'Pallavi',
          passwordHash,
          accountPurpose: 'Delivery and Logistics',
          role: 'Delivery Operator',
          subscriptionPlan: 'premium',
          subscriptionStatus: 'active',
          subscriptionStart: start,
          subscriptionExpiry: expiry,
          isDemoUser: true,
        },
      },
      { upsert: true, new: true }
    ).lean();
    return sanitizeUser(existing);
  }

  const record = {
    userId: DEMO_USER_ID,
    fullName: 'Pallavi',
    name: 'Pallavi',
    email: DEMO_EMAIL,
    passwordHash,
    accountPurpose: 'Delivery and Logistics',
    companyName: '',
    subscriptionPlan: 'premium',
    subscriptionStatus: 'active',
    subscriptionStart: start,
    subscriptionExpiry: expiry,
    role: 'Delivery Operator',
    lastLogin: null,
    passwordResetTokenHash: null,
    passwordResetExpires: null,
    isDemoUser: true,
    createdAt: start,
  };
  mem.users.set(DEMO_USER_ID, record);
  mem.usersByEmail.set(DEMO_EMAIL, DEMO_USER_ID);
  if (!mem.paymentRequests.has('demo_pay_pallavi_seeded')) {
    mem.paymentRequests.set('demo_pay_pallavi_seeded', {
      paymentId: 'demo_pay_pallavi_seeded',
      userId: DEMO_USER_ID,
      customerName: 'Pallavi',
      customerEmail: DEMO_EMAIL,
      amount: PREMIUM_PRICE_INR,
      transactionReference: 'DEMO-PALLAVI-SEEDED',
      screenshotReference: '',
      status: 'Approved',
      submittedAt: start,
      verifiedAt: start,
      verificationNotes: 'Internal bookkeeping record — excluded from real revenue.',
      isDemoPayment: true,
    });
  }
  return sanitizeUser(record);
}

export async function ensureDemoUser() {
  const start = new Date();
  const expiry = new Date(start.getTime() + PREMIUM_VALIDITY_DAYS * 24 * 60 * 60 * 1000);
  const demoPasswordSalt = 'demo_salt_non_login';
  const demoPasswordHash = crypto.randomBytes(32).toString('hex');

  if (isDBConnected()) {
    let existing = await User.findOne({ userId: DEMO_USER_ID }).lean();
    if (!existing) {
      existing = await User.create({
        userId: DEMO_USER_ID,
        name: 'Pallavi',
        email: DEMO_EMAIL,
        passwordHash: demoPasswordHash,
        passwordSalt: demoPasswordSalt,
        subscriptionPlan: 'premium',
        subscriptionStatus: 'active',
        subscriptionStart: start,
        subscriptionExpiry: expiry,
        role: 'Delivery Operator',
        isDemoUser: true,
      });
      existing = existing.toObject();
    } else if (!isUserPremiumActive(existing)) {
      existing = await User.findOneAndUpdate(
        { userId: DEMO_USER_ID },
        {
          $set: {
            subscriptionPlan: 'premium',
            subscriptionStatus: 'active',
            subscriptionStart: start,
            subscriptionExpiry: expiry,
            role: 'Delivery Operator',
            isDemoUser: true,
          },
        },
        { new: true }
      ).lean();
    }

    // Seed clearly flagged demo payment request (excluded from real revenue!)
    const demoPayId = 'demo_pay_pallavi';
    const hasDemoPay = await PaymentRequest.findOne({ paymentId: demoPayId }).lean();
    if (!hasDemoPay) {
      await PaymentRequest.create({
        paymentId: demoPayId,
        userId: DEMO_USER_ID,
        customerName: 'Pallavi',
        customerEmail: DEMO_EMAIL,
        amount: PREMIUM_PRICE_INR,
        transactionReference: 'DEMO-PALLAVI-APPROVED',
        screenshotReference: '',
        status: 'Approved',
        submittedAt: start,
        verifiedAt: start,
        verificationNotes: 'Prototype demo approval — excluded from real revenue.',
        isDemoPayment: true,
      }).catch(() => {});
    }

    return sanitizeUser(existing);
  }

  // In-memory demo user (kept isolated from real accounts)
  let existing = mem.users.get(DEMO_USER_ID);
  if (!existing || !isUserPremiumActive(existing)) {
    existing = {
      userId: DEMO_USER_ID,
      name: 'Pallavi',
      email: DEMO_EMAIL,
      passwordHash: demoPasswordHash,
      passwordSalt: demoPasswordSalt,
      subscriptionPlan: 'premium',
      subscriptionStatus: 'active',
      subscriptionStart: start,
      subscriptionExpiry: expiry,
      role: 'Delivery Operator',
      isDemoUser: true,
    };
    mem.users.set(DEMO_USER_ID, existing);
    mem.usersByEmail.set(DEMO_EMAIL, DEMO_USER_ID);
  }

  if (!mem.paymentRequests.has('demo_pay_pallavi')) {
    mem.paymentRequests.set('demo_pay_pallavi', {
      paymentId: 'demo_pay_pallavi',
      userId: DEMO_USER_ID,
      customerName: 'Pallavi',
      customerEmail: DEMO_EMAIL,
      amount: PREMIUM_PRICE_INR,
      transactionReference: 'DEMO-PALLAVI-APPROVED',
      screenshotReference: '',
      status: 'Approved',
      submittedAt: start,
      verifiedAt: start,
      verificationNotes: 'Prototype demo approval — excluded from real revenue.',
      isDemoPayment: true,
    });
  }

  return sanitizeUser(existing);
}

export async function createUser({
  name,
  fullName,
  email,
  passwordHash,
  accountPurpose = 'Personal Travel',
  companyName = '',
}) {
  const normEmail = email.toLowerCase().trim();
  const displayName = (fullName || name || '').trim();
  const userId = makeId('usr');
  const validPurpose =
    accountPurpose === 'Delivery and Logistics' ? 'Delivery and Logistics' : 'Personal Travel';
  const record = {
    userId,
    fullName: displayName,
    name: displayName,
    email: normEmail,
    passwordHash,
    accountPurpose: validPurpose,
    companyName: String(companyName || '').trim(),
    subscriptionPlan: 'free', // Always default to Free plan regardless of accountPurpose!
    subscriptionStatus: 'none',
    subscriptionStart: null,
    subscriptionExpiry: null,
    role: validPurpose === 'Delivery and Logistics' ? 'Delivery Operator' : 'Commuter',
    lastLogin: new Date(),
    passwordResetTokenHash: null,
    passwordResetExpires: null,
    isDemoUser: false,
    createdAt: new Date(),
  };

  if (isDBConnected()) {
    const doc = await User.create(record);
    await Subscription.findOneAndUpdate(
      { userId },
      { $set: { planType: 'free', status: 'none', startDate: null, expiryDate: null, isDemoSubscription: false } },
      { upsert: true }
    ).catch(() => {});
    return sanitizeUser(doc.toObject());
  }

  if (mem.usersByEmail.has(normEmail)) {
    const err = new Error('An account with this email already exists.');
    err.statusCode = 409;
    throw err;
  }
  mem.users.set(userId, record);
  mem.usersByEmail.set(normEmail, userId);
  return sanitizeUser(record);
}

export async function updateUserProfile(userId, { fullName, accountPurpose, companyName }) {
  const patch = {};
  if (fullName && String(fullName).trim().length >= 2) {
    patch.fullName = String(fullName).trim();
    patch.name = patch.fullName;
  }
  if (accountPurpose === 'Personal Travel' || accountPurpose === 'Delivery and Logistics') {
    patch.accountPurpose = accountPurpose;
  }
  if (companyName !== undefined) {
    patch.companyName = String(companyName || '').trim().slice(0, 120);
  }
  // Never permit changing subscriptionPlan, subscriptionStatus, or isDemoUser here!
  if (isDBConnected()) {
    const doc = await User.findOneAndUpdate({ userId }, { $set: patch }, { new: true }).lean();
    return sanitizeUser(doc);
  }
  const existing = mem.users.get(userId);
  if (!existing) return null;
  const updated = { ...existing, ...patch };
  mem.users.set(userId, updated);
  return sanitizeUser(updated);
}

export async function recordUserLogin(userId) {
  const now = new Date();
  if (isDBConnected()) {
    await User.findOneAndUpdate({ userId }, { $set: { lastLogin: now } }).catch(() => {});
    return;
  }
  const existing = mem.users.get(userId);
  if (existing) existing.lastLogin = now;
}

export async function savePasswordResetToken(email, tokenHash, expiresAt) {
  const normEmail = email.toLowerCase().trim();
  if (isDBConnected()) {
    const doc = await User.findOneAndUpdate(
      { email: normEmail, isDemoUser: false },
      { $set: { passwordResetTokenHash: tokenHash, passwordResetExpires: expiresAt } },
      { new: true }
    ).lean();
    return Boolean(doc);
  }
  const id = mem.usersByEmail.get(normEmail);
  const existing = id ? mem.users.get(id) : null;
  if (!existing || existing.isDemoUser) return false;
  existing.passwordResetTokenHash = tokenHash;
  existing.passwordResetExpires = expiresAt;
  return true;
}

export async function consumePasswordResetToken(tokenHash, newPasswordHash) {
  const now = new Date();
  if (isDBConnected()) {
    const doc = await User.findOneAndUpdate(
      {
        passwordResetTokenHash: tokenHash,
        passwordResetExpires: { $gt: now },
        isDemoUser: false,
      },
      {
        $set: {
          passwordHash: newPasswordHash,
          passwordResetTokenHash: null,
          passwordResetExpires: null,
        },
      },
      { new: true }
    ).lean();
    return doc ? sanitizeUser(doc) : null;
  }
  const found = [...mem.users.values()].find(
    (u) =>
      !u.isDemoUser &&
      u.passwordResetTokenHash === tokenHash &&
      u.passwordResetExpires &&
      new Date(u.passwordResetExpires).getTime() > now.getTime()
  );
  if (!found) return null;
  found.passwordHash = newPasswordHash;
  found.passwordResetTokenHash = null;
  found.passwordResetExpires = null;
  return sanitizeUser(found);
}

export async function addRouteHistory(record) {
  if (isDBConnected()) {
    const doc = await RouteHistory.create(record);
    return { ...doc.toObject(), id: String(doc._id) };
  }
  const saved = { ...record, id: makeId('rh'), createdAt: new Date() };
  mem.routeHistory.push(saved);
  return saved;
}

export async function listRouteHistory(userId, limit = 100) {
  if (isDBConnected()) {
    const docs = await RouteHistory.find({ userId }).sort({ createdAt: -1 }).limit(limit).lean();
    return docs.map((d) => ({ ...d, id: String(d._id) }));
  }
  return mem.routeHistory
    .filter((r) => r.userId === userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, limit);
}

export async function findRawUserByEmail(email) {
  const normEmail = email.toLowerCase().trim();
  if (isDBConnected()) {
    const doc = await User.findOne({ email: normEmail }).lean();
    return doc ? enforceExpiry(doc) : null;
  }
  const id = mem.usersByEmail.get(normEmail);
  return id ? enforceExpiry(mem.users.get(id)) : null;
}

export async function findUserById(userId) {
  let doc = null;
  if (isDBConnected()) {
    doc = await User.findOne({ userId }).lean();
  } else {
    doc = mem.users.get(userId) || null;
  }
  if (!doc) return null;
  await enforceExpiry(doc);
  return sanitizeUser(doc);
}

export async function setUserSubscription({
  userId,
  plan,
  status,
  startDate = null,
  expiryDate = null,
}) {
  const patch = {
    subscriptionPlan: plan,
    subscriptionStatus: status,
    subscriptionStart: startDate,
    subscriptionExpiry: expiryDate,
  };

  if (isDBConnected()) {
    const doc = await User.findOneAndUpdate(
      { userId },
      { $set: patch },
      { new: true }
    ).lean();
    await Subscription.findOneAndUpdate(
      { userId },
      {
        $set: {
          planType: plan,
          status,
          startDate,
          expiryDate,
          isDemoSubscription: Boolean(doc?.isDemoUser),
        },
      },
      { upsert: true }
    ).catch(() => {});
    return sanitizeUser(doc);
  }
  const existing = mem.users.get(userId);
  if (!existing) return null;
  const updated = { ...existing, ...patch };
  mem.users.set(userId, updated);
  return sanitizeUser(updated);
}

export async function createPaymentRequest({
  userId,
  customerName,
  customerEmail,
  transactionReference,
  screenshotReference = '',
  isDemoPayment = false,
}) {
  const utr = String(transactionReference || '').trim().toUpperCase();
  if (!utr || utr.length < 6) {
    const err = new Error('Please enter a valid UPI transaction reference / UTR number (at least 6 characters).');
    err.statusCode = 400;
    throw err;
  }

  const paymentId = makeId('pay');
  const record = {
    paymentId,
    userId,
    customerName: String(customerName || '').trim(),
    customerEmail: String(customerEmail || '').trim().toLowerCase(),
    amount: PREMIUM_PRICE_INR,
    transactionReference: utr,
    screenshotReference,
    status: 'Pending',
    submittedAt: new Date(),
    verifiedAt: null,
    verificationNotes: '',
    isDemoPayment: Boolean(isDemoPayment),
  };

  if (isDBConnected()) {
    const existingUtr = await PaymentRequest.findOne({ transactionReference: utr }).lean();
    if (existingUtr) {
      const err = new Error('This transaction reference / UTR has already been submitted.');
      err.statusCode = 409;
      throw err;
    }
    const doc = await PaymentRequest.create(record);
    return doc.toObject();
  }

  if (mem.utrSet.has(utr)) {
    const err = new Error('This transaction reference / UTR has already been submitted.');
    err.statusCode = 409;
    throw err;
  }
  mem.utrSet.add(utr);
  mem.paymentRequests.set(paymentId, record);
  return record;
}

export async function listPaymentRequestsForUser(userId) {
  if (isDBConnected()) {
    return PaymentRequest.find({ userId }).sort({ submittedAt: -1 }).lean();
  }
  return [...mem.paymentRequests.values()]
    .filter((p) => p.userId === userId)
    .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
}

export async function listAllPaymentRequests() {
  if (isDBConnected()) {
    return PaymentRequest.find({}).sort({ submittedAt: -1 }).lean();
  }
  return [...mem.paymentRequests.values()].sort(
    (a, b) => new Date(b.submittedAt) - new Date(a.submittedAt)
  );
}

/**
 * Developer-only manual approval (used by CLI script and tests).
 * Prevents duplicate UTR approvals and activates Premium for 30 days.
 */
export async function approvePaymentRequest(paymentId, notes = '') {
  let reqDoc = null;
  if (isDBConnected()) {
    reqDoc = await PaymentRequest.findOne({ paymentId }).lean();
  } else {
    reqDoc = mem.paymentRequests.get(paymentId) || null;
  }

  if (!reqDoc) {
    const err = new Error(`Payment request "${paymentId}" not found.`);
    err.statusCode = 404;
    throw err;
  }
  if (reqDoc.status === 'Approved') {
    const err = new Error('This payment request is already approved.');
    err.statusCode = 409;
    throw err;
  }

  // Ensure no other approved request uses the same UTR
  if (isDBConnected()) {
    const dup = await PaymentRequest.findOne({
      transactionReference: reqDoc.transactionReference,
      status: 'Approved',
      paymentId: { $ne: paymentId },
    }).lean();
    if (dup) {
      const err = new Error('Duplicate transaction reference: already approved on another request.');
      err.statusCode = 409;
      throw err;
    }
  } else {
    const dup = [...mem.paymentRequests.values()].find(
      (p) =>
        p.transactionReference === reqDoc.transactionReference &&
        p.status === 'Approved' &&
        p.paymentId !== paymentId
    );
    if (dup) {
      const err = new Error('Duplicate transaction reference: already approved on another request.');
      err.statusCode = 409;
      throw err;
    }
  }

  const now = new Date();
  const expiry = new Date(now.getTime() + PREMIUM_VALIDITY_DAYS * 24 * 60 * 60 * 1000);

  if (isDBConnected()) {
    reqDoc = await PaymentRequest.findOneAndUpdate(
      { paymentId },
      {
        $set: {
          status: 'Approved',
          verifiedAt: now,
          verificationNotes: notes,
        },
      },
      { new: true }
    ).lean();
  } else {
    reqDoc = {
      ...reqDoc,
      status: 'Approved',
      verifiedAt: now,
      verificationNotes: notes,
    };
    mem.paymentRequests.set(paymentId, reqDoc);
  }

  const updatedUser = await setUserSubscription({
    userId: reqDoc.userId,
    plan: 'premium',
    status: 'active',
    startDate: now,
    expiryDate: expiry,
  });

  return { paymentRequest: reqDoc, user: updatedUser };
}

export async function rejectPaymentRequest(paymentId, notes = '') {
  let reqDoc = null;
  if (isDBConnected()) {
    reqDoc = await PaymentRequest.findOneAndUpdate(
      { paymentId },
      {
        $set: {
          status: 'Rejected',
          verifiedAt: new Date(),
          verificationNotes: notes,
        },
      },
      { new: true }
    ).lean();
  } else {
    const existing = mem.paymentRequests.get(paymentId);
    if (existing) {
      reqDoc = {
        ...existing,
        status: 'Rejected',
        verifiedAt: new Date(),
        verificationNotes: notes,
      };
      mem.paymentRequests.set(paymentId, reqDoc);
    }
  }

  if (!reqDoc) {
    const err = new Error(`Payment request "${paymentId}" not found.`);
    err.statusCode = 404;
    throw err;
  }

  // Keep user on Free if they have no other active Premium expiry
  const user = await findUserById(reqDoc.userId);
  return { paymentRequest: reqDoc, user };
}

export async function listSavedRoutes(userId) {
  if (isDBConnected()) {
    const docs = await SavedRoute.find({ userId }).sort({ createdAt: -1 }).lean();
    return docs.map((d) => ({ ...d, id: String(d._id) }));
  }
  return mem.savedRoutes
    .filter((r) => r.userId === userId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

export async function addSavedRoute(record) {
  if (isDBConnected()) {
    const doc = await SavedRoute.create(record);
    return { ...doc.toObject(), id: String(doc._id) };
  }
  const saved = { ...record, id: makeId('sr'), createdAt: new Date() };
  mem.savedRoutes.push(saved);
  return saved;
}

export async function deleteSavedRoute(userId, routeId) {
  if (isDBConnected()) {
    const res = await SavedRoute.findOneAndDelete({ _id: routeId, userId });
    return Boolean(res);
  }
  const idx = mem.savedRoutes.findIndex((r) => r.id === routeId && r.userId === userId);
  if (idx === -1) return false;
  mem.savedRoutes.splice(idx, 1);
  return true;
}

export async function listTravelHistory(userId, limit = 100) {
  if (isDBConnected()) {
    const docs = await TravelHistory.find({ userId })
      .sort({ journeyDate: -1 })
      .limit(limit)
      .lean();
    return docs.map((d) => ({ ...d, id: String(d._id) }));
  }
  return mem.travelHistory
    .filter((h) => h.userId === userId)
    .sort((a, b) => new Date(b.journeyDate) - new Date(a.journeyDate))
    .slice(0, limit);
}

export async function addTravelHistory(record) {
  if (isDBConnected()) {
    const doc = await TravelHistory.create(record);
    return { ...doc.toObject(), id: String(doc._id) };
  }
  const saved = { ...record, id: makeId('th'), journeyDate: record.journeyDate || new Date() };
  mem.travelHistory.push(saved);
  return saved;
}

export async function computeRealRevenueSummary() {
  const all = await listAllPaymentRequests();
  // Strictly exclude demo payments from actual revenue!
  const realApproved = all.filter((p) => p.status === 'Approved' && !p.isDemoPayment);
  const demoCount = all.filter((p) => p.isDemoPayment).length;
  return {
    realApprovedCount: realApproved.length,
    realRevenueInr: realApproved.reduce((s, p) => s + Number(p.amount || 0), 0),
    pendingCount: all.filter((p) => p.status === 'Pending' && !p.isDemoPayment).length,
    demoRecordsExcluded: demoCount,
  };
}
