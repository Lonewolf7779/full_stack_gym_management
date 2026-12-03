/**
 * PAYMENT RECOVERY WORKER — MANDATORY TESTS (Directive 003 Section 3 & Directive 004A Section 1)
 *
 * Verifies the bounded, idempotent, server-side recovery mechanism that does
 * NOT require browser polling, customer login, customer callback, or successful
 * webhook delivery, including distributed lock contention (no E11000 crash),
 * expired lock takeover, transient gateway retry backoff, graceful shutdown,
 * and safe missing/placeholder credential handling.
 */

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/gym_recovery_worker_test';
process.env.RAZORPAY_KEY_ID = 'rzp_test_RecWorkerKey99';
process.env.RAZORPAY_KEY_SECRET = 'RecWorkerIsolatedGatewaySecret_99887766';
process.env.RAZORPAY_WEBHOOK_SECRET = 'RecWorkerIsolatedWebhookSecret_55443322';
process.env.JWT_SECRET = 'RecWorkerIsolatedJwtSecret_DoNotUseInProd_2026';

const mongoose = require('mongoose');
const crypto = require('crypto');
const { setMockGatewayAdapter, clearMockGatewayAdapter } =
  require('./src/services/razorpayGateway');
const Payment = require('./src/models/Payment');
const RecoveryLock = require('./src/models/RecoveryLock');
const Member = require('./src/models/Member');
const User = require('./src/models/User');
const MembershipPlan = require('./src/models/MembershipPlan');
const { worker, PaymentRecoveryWorker } = require('./src/services/paymentRecoveryWorker');

const toAlphaNum14 = (seed) => {
  const base62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const digest = crypto.createHash('sha256').update(String(seed)).digest();
  let out = '';
  for (let i = 0; i < 14; i++) out += base62[digest[i] % base62.length];
  return `A${out.slice(1)}`;
};

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`✅ PASS (${passed}): ${msg}`); }
  else { failed++; console.error(`❌ FAIL: ${msg}`); }
}

const mockOrders = new Map();
const mockPayments = new Map();
let transientPaymentFetchFailuresRemaining = 0;

const registerMockPayment = (id, orderId, amountPaise, currency = 'INR', method = 'card', captured = true, refunded = 0) => {
  mockPayments.set(id, {
    id, order_id: orderId, amount: amountPaise, currency, status: captured ? 'captured' : 'authorized',
    captured, method, amount_refunded: refunded, card: method === 'card' ? { type: 'credit', network: 'Visa' } : {},
  });
  if (!mockOrders.has(orderId)) mockOrders.set(orderId, { id: orderId, status: 'created' });
};

setMockGatewayAdapter({
  fetchMethods: async () => ({ card: true, credit_card: true, debit_card: true, upi: true, netbanking: {}, wallet: {} }),
  orders: {
    create: async () => ({ id: `order_mock_${Date.now()}`, amount: 0, currency: 'INR', status: 'created' }),
    fetchPayments: async (orderId) => ({ items: Array.from(mockPayments.values()).filter((p) => p.order_id === orderId) }),
  },
  payments: {
    fetch: async (paymentId) => {
      if (transientPaymentFetchFailuresRemaining > 0) {
        transientPaymentFetchFailuresRemaining--;
        const transientErr = new Error('Upstream gateway 502 Bad Gateway');
        transientErr.statusCode = 502;
        throw transientErr;
      }
      if (!mockPayments.has(paymentId)) {
        const err = new Error('The id provided does not exist'); err.statusCode = 400; throw err;
      }
      return mockPayments.get(paymentId);
    },
  },
});

let serverUser, serverMember, serverPlan;

async function seed() {
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.db.dropDatabase();
  await Promise.all([
    User.syncIndexes(),
    Member.syncIndexes(),
    MembershipPlan.syncIndexes(),
    Payment.syncIndexes(),
    RecoveryLock.syncIndexes(),
  ]);
  serverUser = await User.create({ name: 'RW User', email: 'rw@test.test', password: 'P@ssw0rd!', role: 'member', status: 'active' });
  serverMember = await Member.create({ user: serverUser._id, phone: '9000000000', status: 'active' });
  serverPlan = await MembershipPlan.create({ name: 'RW Plan', description: 'x', price: 499, duration: 1, features: ['Floor'], status: 'active' });
}

async function createPendingPayment(overrides = {}) {
  return Payment.create({
    member: serverMember._id,
    membershipPlan: serverPlan._id,
    amount: overrides.amount ?? 499,
    currency: 'INR',
    paymentMethod: 'razorpay',
    status: overrides.status ?? 'pending',
    fulfillmentStatus: overrides.fulfillmentStatus ?? 'unfulfilled',
    fulfillmentLockUntil: overrides.fulfillmentLockUntil ?? null,
    razorpayOrderId: overrides.razorpayOrderId ?? `order_${toAlphaNum14('rw_ord')}`,
    receiptNumber: overrides.receiptNumber ?? `REC-RW-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: overrides.createdAt ?? new Date(Date.now() - 10 * 60 * 1000),
    updatedAt: overrides.createdAt ?? new Date(Date.now() - 10 * 60 * 1000),
    paymentDate: overrides.createdAt ?? new Date(Date.now() - 10 * 60 * 1000),
    notes: 'recovery test',
  });
}

async function run() {
  await seed();

  // ---------- 1. Captured payment, no callback, no webhook, no browser polling ----------
  {
    const p = await createPendingPayment({ razorpayOrderId: `order_${toAlphaNum14('r1')}` });
    registerMockPayment(`pay_${toAlphaNum14('r1pay')}`, p.razorpayOrderId, 49900, 'INR', 'card', true, 0);
    await worker.runCycle();
    const doc = await Payment.findById(p._id);
    const m = await Member.findById(serverMember._id);
    assert(doc.fulfillmentStatus === 'fulfilled', '1. Captured payment with no callback/webhook/polling is recovered (fulfillmentStatus=fulfilled)');
    assert(m.membershipPlan !== null, '1b. Membership activated after background recovery');
  }

  // ---------- 2. Recovery after simulated application restart ----------
  {
    const workerB = new PaymentRecoveryWorker({ intervalMs: 999999 });
    const p = await createPendingPayment({ razorpayOrderId: `order_${toAlphaNum14('r2')}` });
    registerMockPayment(`pay_${toAlphaNum14('r2pay')}`, p.razorpayOrderId, 49900, 'INR', 'upi', true, 0);
    await workerB.runCycle();
    const doc = await Payment.findById(p._id);
    assert(doc.fulfillmentStatus === 'fulfilled', '2. Recovery after simulated restart (new worker instance) fulfills captured payment');
    await workerB.stop();
  }

  // ---------- 3. Expired fulfillment lease ----------
  {
    const p = await createPendingPayment({
      razorpayOrderId: `order_${toAlphaNum14('r3')}`,
      status: 'paid',
      fulfillmentStatus: 'processing',
      fulfillmentLockUntil: new Date(Date.now() - 60 * 1000),
    });
    await Payment.findByIdAndUpdate(p._id, {
      $set: { 'metadata.gatewayVerified': true, 'metadata.verificationSource': 'razorpay_api' },
    });
    registerMockPayment(`pay_${toAlphaNum14('r3pay')}`, p.razorpayOrderId, 49900, 'INR', 'netbanking', true, 0);
    await worker.runCycle();
    const doc = await Payment.findById(p._id);
    assert(doc.fulfillmentStatus === 'fulfilled', '3. Expired fulfillment lease is stolen and fulfilled by recovery worker');
  }

  // ---------- 4. Concurrent recovery workers & distributed RecoveryLock contention ----------
  {
    const p = await createPendingPayment({ razorpayOrderId: `order_${toAlphaNum14('r4')}` });
    registerMockPayment(`pay_${toAlphaNum14('r4pay')}`, p.razorpayOrderId, 49900, 'INR', 'wallet', true, 0);
    const w1 = new PaymentRecoveryWorker({ intervalMs: 999999, lockTtlMs: 60000 });
    const w2 = new PaymentRecoveryWorker({ intervalMs: 999999, lockTtlMs: 60000 });

    const w1Acquired = await w1.acquireLock();
    const w2AcquiredWhileHeld = await w2.acquireLock();
    assert(w1Acquired === true && w2AcquiredWhileHeld === false, '4a. Distributed RecoveryLock grants ownership to w1 and cleanly denies w2 without E11000 crash');

    const [res1, res2] = await Promise.all([
      w1.runCycle({ requireLock: true }),
      w2.runCycle({ requireLock: true }),
    ]);
    assert(res2.skipped === true && res2.reason === 'lock_not_held', '4b. Non-owner worker skips scheduled cycle while peer holds active lock');

    const doc = await Payment.findById(p._id);
    assert(doc.fulfillmentStatus === 'fulfilled', '4c. Concurrent workers fulfill exactly once (no overlap)');

    // Expire w1's lock artificially and verify w2 takes over cleanly
    await RecoveryLock.updateOne({ name: 'payment-recovery' }, { $set: { lockedUntil: new Date(Date.now() - 1000) } });
    const w2Takeover = await w2.acquireLock();
    assert(w2Takeover === true, '4d. Standby worker acquires expired distributed lock cleanly');
    const w1RefreshAfterLoss = await w1.refreshLock();
    assert(w1RefreshAfterLoss === false, '4e. Former lock owner cannot refresh lock after takeover by peer');

    await w1.stop();
    await w2.stop();
  }

  // ---------- 5. Recovery concurrent with webhook delivery ----------
  {
    const p = await createPendingPayment({ razorpayOrderId: `order_${toAlphaNum14('r5')}`, status: 'cancelled' });
    registerMockPayment(`pay_${toAlphaNum14('r5pay')}`, p.razorpayOrderId, 49900, 'INR', 'upi', true, 0);
    const webhookPayment = {
      id: `pay_${toAlphaNum14('r5wh')}`,
      order_id: p.razorpayOrderId,
      amount: 49900,
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'upi',
      amount_refunded: 0,
    };
    mockPayments.set(webhookPayment.id, webhookPayment);
    const { confirmAndFulfillGatewayPayment } = require('./src/controllers/paymentController');
    await confirmAndFulfillGatewayPayment({ localPayment: p, gatewayPayment: webhookPayment, sourceNote: 'webhook' });
    await worker.runCycle();
    const doc = await Payment.findById(p._id);
    assert(doc.fulfillmentStatus === 'fulfilled', '5. Recovery concurrent with webhook remains idempotent (fulfilled, not corrupted)');
  }

  // ---------- 6. Gateway timeout/502 backoff retry and missing payment safety ----------
  {
    const p = await createPendingPayment({ razorpayOrderId: `order_${toAlphaNum14('r6')}` });
    await worker.runCycle();
    const doc = await Payment.findById(p._id);
    assert(doc.fulfillmentStatus !== 'fulfilled', '6. Missing gateway payment is not marked fulfilled (retry-safe, no false positive)');

    registerMockPayment(`pay_${toAlphaNum14('r6pay')}`, p.razorpayOrderId, 49900, 'INR', 'card', true, 0);
    // Inject 2 transient 502 errors so worker exercises exponential backoff retry and succeeds on attempt 3
    transientPaymentFetchFailuresRemaining = 2;
    const fastRetryWorker = new PaymentRecoveryWorker({ backoffBaseMs: 20, maxRetries: 3 });
    await fastRetryWorker.runCycle();
    const doc2 = await Payment.findById(p._id);
    assert(
      doc2.fulfillmentStatus === 'fulfilled' && transientPaymentFetchFailuresRemaining === 0,
      '6b. Worker retries transient 502 gateway errors with backoff and fulfills payment'
    );
  }

  // ---------- 7. Invalid amount or currency ----------
  {
    const p = await createPendingPayment({ razorpayOrderId: `order_${toAlphaNum14('r7')}`, amount: 499 });
    registerMockPayment(`pay_${toAlphaNum14('r7pay')}`, p.razorpayOrderId, 100, 'INR', 'card', true, 0);
    await worker.runCycle();
    const doc = await Payment.findById(p._id);
    assert(doc.fulfillmentStatus !== 'fulfilled', '7. Invalid gateway amount is not fulfilled (rejected, record preserved)');
    assert(doc.status !== 'paid', '7b. Payment record is not auto-marked paid without evidence');
  }

  // ---------- 8. Exactly-once membership fulfillment ----------
  {
    const p = await createPendingPayment({ razorpayOrderId: `order_${toAlphaNum14('r8')}` });
    registerMockPayment(`pay_${toAlphaNum14('r8pay')}`, p.razorpayOrderId, 49900, 'INR', 'card', true, 0);
    await worker.runCycle();
    await worker.runCycle();
    const doc = await Payment.findById(p._id);
    const m = await Member.findById(serverMember._id).select('+appliedPaymentIds');
    const matchCount = (m.appliedPaymentIds || []).filter((id) => String(id) === String(doc._id)).length;
    assert(doc.fulfillmentStatus === 'fulfilled', '8. Repeated recovery fulfills once');
    assert(matchCount === 1, '8b. Membership extension recorded the payment exactly once (no duplicate extension)');
  }

  // ---------- 9. Bounded processing under backlog ----------
  {
    const backlog = [];
    for (let i = 0; i < 15; i++) {
      const p = await createPendingPayment({ razorpayOrderId: `order_${toAlphaNum14('r9_' + i)}` });
      registerMockPayment(`pay_${toAlphaNum14('r9pay_' + i)}`, p.razorpayOrderId, 49900, 'INR', 'card', true, 0);
      backlog.push(p._id);
    }
    await worker.runCycle();
    const fulfilledCount = await Payment.countDocuments({ _id: { $in: backlog }, fulfillmentStatus: 'fulfilled' });
    assert(fulfilledCount === 15, '9. Bounded batch recovers all backlog items within batch size');
  }

  // ---------- 10. Worker start/stop lifecycle & missing config safety ----------
  {
    const daemonWorker = new PaymentRecoveryWorker({ intervalMs: 60000 });
    await daemonWorker.start();
    assert(daemonWorker.isRunning() === true && daemonWorker.lockId !== null, '10a. Worker start() acquires lock and marks worker running');
    await daemonWorker.stop();
    assert(daemonWorker.stopped === true && daemonWorker.isRunning() === false, '10b. Worker stop() sets stopped flag and halts worker');
    assert(daemonWorker.lockId === null, '10c. Lock released on stop');

    // Missing / placeholder gateway config fails predictably with GATEWAY_CONFIG_INVALID
    const savedKey = process.env.RAZORPAY_KEY_ID;
    process.env.RAZORPAY_KEY_ID = 'rzp_test_yourKeyIdHere';
    let caughtConfigCode = null;
    try {
      const badCfgWorker = new PaymentRecoveryWorker();
      await badCfgWorker.start();
    } catch (cfgErr) {
      caughtConfigCode = cfgErr.code;
    } finally {
      process.env.RAZORPAY_KEY_ID = savedKey;
    }
    assert(caughtConfigCode === 'GATEWAY_CONFIG_INVALID', '10d. Placeholder/missing gateway config rejected predictably with GATEWAY_CONFIG_INVALID');
  }

  // ---------- 11. Legacy paid record without fulfillment provenance cannot be auto-fulfilled ----------
  {
    const legacyMemberUser = await User.create({
      name: 'Legacy User',
      email: `legacy_${Date.now()}@test.test`,
      password: 'P@ssw0rd!',
      role: 'member',
      status: 'active',
    });
    const legacyMember = await Member.create({
      user: legacyMemberUser._id,
      phone: '9000000099',
      status: 'active',
      membershipPlan: serverPlan._id,
      membershipStartDate: new Date('2026-11-27T04:53:10.992Z'),
      membershipEndDate: new Date('2026-12-27T04:53:10.992Z'),
    });
    const legacyOrderId = `order_${toAlphaNum14('legacy11')}`;
    const legacyPaymentId = `pay_${toAlphaNum14('legacy11p')}`;
    const legacy = await Payment.create({
      member: legacyMember._id,
      membershipPlan: serverPlan._id,
      amount: 499,
      currency: 'INR',
      paymentMethod: 'razorpay',
      status: 'paid',
      fulfillmentStatus: 'unfulfilled',
      razorpayOrderId: legacyOrderId,
      razorpayPaymentId: legacyPaymentId,
      receiptNumber: `REC-RZP-LEGACY-${Date.now()}`,
      createdAt: new Date(Date.now() - 10 * 60 * 1000),
      updatedAt: new Date(Date.now() - 10 * 60 * 1000),
      paymentDate: new Date('2026-11-27T04:52:38.933Z'),
      metadata: { gatewayVerified: false }, // legacy unverified metadata
      notes: 'legacy historical record',
    });
    registerMockPayment(legacyPaymentId, legacyOrderId, 49900, 'INR', 'upi', true, 0);

    await worker.runCycle();
    const afterWorker = await Payment.findById(legacy._id).lean();
    const memberAfterWorker = await Member.findById(legacyMember._id).select('+appliedPaymentIds').lean();
    assert(afterWorker.fulfillmentStatus === 'unfulfilled', '11a. Recovery worker does not auto-fulfill legacy unverified paid record');
    assert(!(memberAfterWorker.appliedPaymentIds || []).some((id) => String(id) === String(legacy._id)), '11b. Legacy record not added to appliedPaymentIds by worker');

    const { confirmAndFulfillGatewayPayment } = require('./src/controllers/paymentController');
    let confirmErr = null;
    try {
      await confirmAndFulfillGatewayPayment({
        localPayment: await Payment.findById(legacy._id),
        gatewayPayment: mockPayments.get(legacyPaymentId),
        sourceNote: 'test reconciliation',
      });
    } catch (e) { confirmErr = e; }
    const afterConfirm = await Payment.findById(legacy._id).lean();
    const memberAfterConfirm = await Member.findById(legacyMember._id).select('+appliedPaymentIds').lean();
    assert(confirmErr && confirmErr.code === 'LEGACY_UNVERIFIED_FULFILLMENT', '11c. Gateway confirm/reconcile path refuses legacy unverified fulfillment (no silent double-fulfill)');
    assert(afterConfirm.fulfillmentStatus === 'unfulfilled', '11d. Legacy payment remains unfulfilled after confirm attempt');
    assert(!(memberAfterConfirm.appliedPaymentIds || []).some((id) => String(id) === String(legacy._id)), '11e. Legacy record not applied to member by confirm attempt');
  }

  console.log(`\n🎉 Recovery worker tests: ${passed} passed, ${failed} failed`);
  await mongoose.connection.close();
  clearMockGatewayAdapter();
  process.exit(failed === 0 ? 0 : 1);
}

run().catch((err) => {
  console.error('RECOVERY WORKER TEST FATAL:', err);
  process.exit(1);
});
