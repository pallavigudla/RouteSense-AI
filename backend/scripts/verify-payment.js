#!/usr/bin/env node
/**
 * Developer-only CLI tool for manually verifying RouteSense AI UPI QR payments.
 *
 * Usage:
 *   node scripts/verify-payment.js list
 *   node scripts/verify-payment.js approve <paymentId> "Verified in receiving UPI account"
 *   node scripts/verify-payment.js reject <paymentId> "Amount mismatch / not received"
 *
 * Operator checklist BEFORE approving:
 * 1. Independently verify actual credit of INR 99 in your receiving payment account.
 * 2. Match the UTR / transaction reference exactly.
 * 3. Confirm no duplicate UTR was approved earlier.
 */

import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import {
  approvePaymentRequest,
  computeRealRevenueSummary,
  listAllPaymentRequests,
  rejectPaymentRequest,
} from '../src/services/subscriptionStore.js';

const [, , action, paymentId, ...noteParts] = process.argv;
const notes = noteParts.join(' ').trim();

async function main() {
  const connected = await connectDB();
  if (!connected) {
    console.error('MongoDB Atlas must be connected (set MONGODB_URI in backend/.env and whitelist IP) to verify payments.');
    process.exit(1);
  }

  if (action === 'list') {
    const requests = await listAllPaymentRequests();
    const summary = await computeRealRevenueSummary();
    console.log('\n=== Payment Requests ===');
    if (!requests.length) {
      console.log('No payment requests found.');
    } else {
      console.table(
        requests.map((r) => ({
          paymentId: r.paymentId,
          customer: r.customerName,
          email: r.customerEmail,
          amount: `INR ${r.amount}`,
          UTR: r.transactionReference,
          status: r.status,
          demo: r.isDemoPayment ? 'YES (excluded)' : 'NO',
          submittedAt: new Date(r.submittedAt).toISOString(),
        }))
      );
    }
    console.log(
      `\nReal Approved Revenue: INR ${summary.realRevenueInr} (${summary.realApprovedCount} real payments; ${summary.demoRecordsExcluded} demo records excluded; ${summary.pendingCount} pending).\n`
    );
  } else if (action === 'approve' && paymentId) {
    const { paymentRequest, user } = await approvePaymentRequest(
      paymentId,
      notes || 'Manually verified by operator'
    );
    console.log(`Approved payment ${paymentRequest.paymentId} (UTR: ${paymentRequest.transactionReference}).`);
    console.log(
      `Activated Premium for ${user.email} until ${new Date(user.subscriptionExpiry).toISOString()}.`
    );
  } else if (action === 'reject' && paymentId) {
    const { paymentRequest } = await rejectPaymentRequest(
      paymentId,
      notes || 'Could not verify payment'
    );
    console.log(`Rejected payment ${paymentRequest.paymentId}. User remains on Free plan.`);
  } else {
    console.log('Usage:');
    console.log('  node scripts/verify-payment.js list');
    console.log('  node scripts/verify-payment.js approve <paymentId> "<notes>"');
    console.log('  node scripts/verify-payment.js reject <paymentId> "<reason>"');
  }

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('Error:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
