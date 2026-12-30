#!/usr/bin/env node
/**
 * Idempotent seed script for Pallavi's Premium demo account in MongoDB Atlas.
 *
 * Usage:
 *   Set DEMO_USER_PASSWORD in backend/.env (NEVER hardcoded in source code!)
 *   cd backend
 *   node scripts/seed-demo-user.js
 *
 * Running this script multiple times will NOT create duplicate accounts or
 * duplicate demo payment records. Demo subscriptions are flagged isDemoUser: true
 * and isDemoPayment: true and excluded from real revenue.
 */

import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { config } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Subscription } from '../src/models/Subscription.js';
import { PaymentRequest } from '../src/models/PaymentRequest.js';

const DEMO_EMAIL = 'pallavigudla1313@gmail.com';
const DEMO_USER_ID = 'demo-pallavi-seeded';

async function main() {
  if (!config.demoUserPassword || config.demoUserPassword.length < 6) {
    console.error(
      'ERROR: DEMO_USER_PASSWORD must be set in backend/.env (minimum 6 characters) before running this seed script.'
    );
    process.exit(1);
  }

  const connected = await connectDB();
  if (!connected) {
    console.error(
      'ERROR: Could not connect to MongoDB Atlas. Check MONGODB_URI and IP whitelist in backend/.env.'
    );
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(config.demoUserPassword, 10);
  const start = new Date();
  const expiry = new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000);

  const user = await User.findOneAndUpdate(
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

  await Subscription.findOneAndUpdate(
    { userId: user.userId },
    {
      $set: {
        planType: 'premium',
        status: 'active',
        startDate: start,
        expiryDate: expiry,
        isDemoSubscription: true,
      },
    },
    { upsert: true }
  );

  await PaymentRequest.findOneAndUpdate(
    { transactionReference: 'DEMO-PALLAVI-SEEDED' },
    {
      $setOnInsert: {
        paymentId: 'demo_pay_pallavi_seeded',
        userId: user.userId,
        customerName: 'Pallavi',
        customerEmail: DEMO_EMAIL,
        amount: 99,
        transactionReference: 'DEMO-PALLAVI-SEEDED',
        screenshotReference: '',
        status: 'Approved',
        submittedAt: start,
        verifiedAt: start,
        verificationNotes: 'Demo approved via seed script — excluded from real revenue.',
        isDemoPayment: true,
      },
    },
    { upsert: true }
  );

  console.log('Seeded Pallavi Premium Demo user idempotently:');
  console.log(`  userId : ${user.userId}`);
  console.log(`  email  : ${user.email}`);
  console.log(`  plan   : ${user.subscriptionPlan} (${user.subscriptionStatus})`);
  console.log(`  purpose: ${user.accountPurpose}`);
  console.log(`  expiry : ${expiry.toISOString()}`);
  console.log(`  demo   : ${user.isDemoUser} (excluded from real revenue)`);

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('Seed error:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
