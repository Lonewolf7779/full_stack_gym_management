/**
 * DIRECTIVE 001 — COMPREHENSIVE RAZORPAY PAYMENT SECURITY & CONCURRENCY TEST SUITE
 * Uses isolated mocked Razorpay gateway responses exclusively (NODE_ENV=test).
 * Never accesses real credentials or initiates live financial transactions.
 */

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'directive001_isolated_test_jwt_secret_key_2026';
process.env.CLIENT_URL = 'http://localhost:5173';

const TEST_KEY_ID = 'rzp_test_IsolatedMockKey99';
const TEST_KEY_SECRET = 'IsolatedMockSecret_998877665544';
const TEST_WEBHOOK_SECRET = 'IsolatedMockWebhookSecret_99887766';

process.env.RAZORPAY_KEY_ID = TEST_KEY_ID;
process.env.RAZORPAY_KEY_SECRET = TEST_KEY_SECRET;
process.env.RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;

const http = require('http');
const crypto = require('crypto');
const mongoose = require('mongoose');
const connectDB = require('./src/config/db');
const app = require('./src/app');
const Payment = require('./src/models/Payment');
const Member = require('./src/models/Member');
const MembershipPlan = require('./src/models/MembershipPlan');
const WebhookEvent = require('./src/models/WebhookEvent');
const {
  setMockGatewayAdapter,
  clearMockGatewayAdapter,
} = require('./src/services/razorpayGateway');
const {
  setFulfillmentTestHook,
  checkMongoTransactionSupport,
} = require('./src/controllers/paymentController');

const PORT = 5055;

let passedCount = 0;
let totalCount = 0;

function assert(condition, message) {
  totalCount++;
  if (!condition) {
    console.error(`❌ FAIL (${totalCount}): ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  passedCount++;
  console.log(`✅ PASS (${passedCount}): ${message}`);
}

function signCheckout(orderId, paymentId, secret = TEST_KEY_SECRET) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

function signWebhook(rawPayloadStr, secret = TEST_WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(Buffer.from(rawPayloadStr, 'utf8')).digest('hex');
}

function extractCookie(headers) {
  const setCookie = headers['set-cookie'];
  if (!setCookie || !setCookie.length) return '';
  const match = setCookie[0].match(/token=([^;]+)/);
  return match ? `token=${match[1]}` : '';
}

function httpRequest(options, body = null) {
  return new Promise((resolve, reject) => {
    const payload =
      body === null || body === undefined
        ? null
        : typeof body === 'string' || Buffer.isBuffer(body)
        ? body
        : JSON.stringify(body);

    const headers = { ...(options.headers || {}) };
    if (payload !== null && !headers['Content-Length'] && !headers['content-length']) {
      headers['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: PORT,
        ...options,
        headers,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, headers: res.headers, data: JSON.parse(raw), raw });
          } catch (e) {
            resolve({ status: res.statusCode, headers: res.headers, data: null, raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) {
      req.write(payload);
    }
    req.end();
  });
}

async function runDirective001Suite() {
  console.log('\n====================================================================');
  console.log('🛡️  DIRECTIVE 001 — RAZORPAY PAYMENT SECURITY VERIFICATION SUITE');
  console.log('====================================================================\n');

  await connectDB();
  // Ensure latest partial unique indexes are synced cleanly
  await Payment.syncIndexes();
  await WebhookEvent.syncIndexes();

  const txSupported = await checkMongoTransactionSupport();
  console.log(`[Topology] MongoDB Transaction Support Detected: ${txSupported}`);

  // Stateful mock gateway store
  const mockOrders = new Map();
  const mockPayments = new Map();
  let forceOrderError = null;
  let customOrderResponseTransform = null;
  let orderSeq = 1;

  const installStandardMockAdapter = () => {
    setMockGatewayAdapter({
      orders: {
        create: async ({ amount, currency, receipt, notes }) => {
          if (forceOrderError) {
            throw forceOrderError;
          }
          const orderObj = {
            id: `order_mock_${Date.now()}_${orderSeq++}`,
            entity: 'order',
            amount,
            amount_paid: 0,
            amount_due: amount,
            currency,
            receipt,
            status: 'created',
            notes,
          };
          const finalOrder = customOrderResponseTransform
            ? customOrderResponseTransform(orderObj)
            : orderObj;
          mockOrders.set(finalOrder.id, finalOrder);
          return finalOrder;
        },
      },
      payments: {
        fetch: async (paymentId) => {
          if (!mockPayments.has(paymentId)) {
            const notFound = new Error('The id provided does not exist');
            notFound.statusCode = 400;
            notFound.error = { code: 'BAD_REQUEST_ERROR', description: 'The id provided does not exist' };
            throw notFound;
          }
          return mockPayments.get(paymentId);
        },
      },
    });
  };

  installStandardMockAdapter();

  const server = await new Promise((resolve) => {
    const s = app.listen(PORT, '127.0.0.1', () => resolve(s));
  });

  try {
    const ts = Date.now();

    // Authenticate Admin, Trainer, and two isolated test Members
    const adminLogin = await httpRequest(
      { path: '/api/auth/login', method: 'POST', headers: { 'Content-Type': 'application/json' } },
      { email: 'admin@ironforge.test', password: 'Admin@123' }
    );
    assert(adminLogin.status === 200, 'Setup: Admin login succeeded');
    const adminCookie = extractCookie(adminLogin.headers);

    const trainerLogin = await httpRequest(
      { path: '/api/auth/login', method: 'POST', headers: { 'Content-Type': 'application/json' } },
      { email: 'trainer@ironforge.test', password: 'Trainer@123' }
    );
    assert(trainerLogin.status === 200, 'Setup: Trainer login succeeded');
    const trainerCookie = extractCookie(trainerLogin.headers);

    const regMemberA = await httpRequest(
      { path: '/api/auth/register', method: 'POST', headers: { 'Content-Type': 'application/json' } },
      { name: 'Directive Athlete A', email: `d001.a.${ts}@ironforge.test`, password: 'Member@123' }
    );
    assert(regMemberA.status === 201, 'Setup: Member A registered');
    const cookieA = extractCookie(regMemberA.headers);

    const regMemberB = await httpRequest(
      { path: '/api/auth/register', method: 'POST', headers: { 'Content-Type': 'application/json' } },
      { name: 'Directive Athlete B', email: `d001.b.${ts}@ironforge.test`, password: 'Member@123' }
    );
    assert(regMemberB.status === 201, 'Setup: Member B registered');
    const cookieB = extractCookie(regMemberB.headers);

    // Create an authoritative active 3-month plan priced at ₹499
    let testPlan = await MembershipPlan.findOne({ status: 'active' });
    if (!testPlan) {
      testPlan = await MembershipPlan.create({
        name: `Directive Plan ${ts}`,
        description: 'Security verification plan',
        duration: 3,
        price: 499,
        features: ['Gym Floor'],
        status: 'active',
      });
    }
    const planPricePaise = Math.round(Number(testPlan.price) * 100);

    // -------------------------------------------------------------------------
    // 1. CRITICAL-001: MISSING & PLACEHOLDER GATEWAY CREDENTIALS (FAIL CLOSED)
    // -------------------------------------------------------------------------
    console.log('\n--- 1. CRITICAL-001: Missing & Placeholder Credentials Fail-Closed ---');

    process.env.RAZORPAY_KEY_ID = '';
    const noKeyConfig = await httpRequest({ path: '/api/payments/config', method: 'GET' });
    assert(noKeyConfig.status === 503, '1.1 Missing RAZORPAY_KEY_ID fails closed on /config (HTTP 503)');
    assert(!JSON.stringify(noKeyConfig.data).includes(TEST_KEY_SECRET), '1.2 Error response never leaks secrets');

    const noKeyOrder = await httpRequest(
      { path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { planId: testPlan._id }
    );
    assert(noKeyOrder.status === 503, '1.3 Missing RAZORPAY_KEY_ID fails closed on /create-order (HTTP 503)');

    // Test legacy hardcoded placeholder values must ALSO fail closed
    process.env.RAZORPAY_KEY_ID = 'rzp_test_IronForgeGym2026Test';
    process.env.RAZORPAY_KEY_SECRET = 'IronForgeRazorpaySecret2026Key';
    const legacyFallbackOrder = await httpRequest(
      { path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { planId: testPlan._id }
    );
    assert(legacyFallbackOrder.status === 503, '1.4 Legacy hardcoded fallback credentials rejected fail-closed (HTTP 503)');

    process.env.RAZORPAY_KEY_ID = 'rzp_test_yourKeyIdHere';
    process.env.RAZORPAY_KEY_SECRET = 'yourKeySecretHere';
    const examplePlaceholderCfg = await httpRequest({ path: '/api/payments/config', method: 'GET' });
    assert(examplePlaceholderCfg.status === 503, '1.5 .env.example placeholder credentials rejected fail-closed (HTTP 503)');

    // Restore valid mock keys, test missing webhook secret
    process.env.RAZORPAY_KEY_ID = TEST_KEY_ID;
    process.env.RAZORPAY_KEY_SECRET = TEST_KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = '';

    const rawWh = JSON.stringify({ event: 'payment.captured', payload: {} });
    const whMissingSecret = await httpRequest(
      {
        path: '/api/payments/webhook',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signWebhook(rawWh, 'IronForgeWebhookSecret2026Secure'),
        },
      },
      rawWh
    );
    assert(whMissingSecret.status === 503, '1.6 Missing RAZORPAY_WEBHOOK_SECRET fails closed & rejects legacy secret (HTTP 503)');
    process.env.RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;

    // Verify setMockGatewayAdapter cannot be called in production
    process.env.NODE_ENV = 'production';
    let prodMockBlocked = false;
    try {
      setMockGatewayAdapter({});
    } catch (e) {
      prodMockBlocked = true;
    }
    process.env.NODE_ENV = 'test';
    installStandardMockAdapter();
    assert(prodMockBlocked === true, '1.7 Mock gateway adapter registration is strictly blocked when NODE_ENV=production');

    // -------------------------------------------------------------------------
    // 2. HIGH-001: RAZORPAY ORDER CREATION FAILURE (NO SYNTHETIC ORDERS)
    // -------------------------------------------------------------------------
    console.log('\n--- 2. HIGH-001: Gateway Order Failure Handling (No Synthetic Orders) ---');

    const countBeforeFail = await Payment.countDocuments();
    forceOrderError = Object.assign(new Error('Gateway authentication failed: secret ' + TEST_KEY_SECRET), {
      statusCode: 401,
      error: { code: 'BAD_REQUEST_ERROR' },
    });

    const failedOrderRes = await httpRequest(
      { path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { planId: testPlan._id }
    );
    forceOrderError = null;
    const countAfterFail = await Payment.countDocuments();

    assert(failedOrderRes.status === 502, '2.1 Gateway order failure returns controlled HTTP 502 (never synthetic order)');
    assert(!JSON.stringify(failedOrderRes.data).includes(TEST_KEY_SECRET), '2.2 Sanitized 502 response strips any secret string from error');
    assert(countAfterFail === countBeforeFail, '2.3 Zero Payment records created when Razorpay order creation fails');

    // Gateway returning mismatched amount on order creation
    customOrderResponseTransform = (o) => ({ ...o, amount: o.amount - 100 });
    const badGatewayOrderAmt = await httpRequest(
      { path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { planId: testPlan._id }
    );
    customOrderResponseTransform = null;
    assert(badGatewayOrderAmt.status === 502, '2.4 Gateway returning mismatched order amount is rejected with HTTP 502');

    // -------------------------------------------------------------------------
    // 3. CRITICAL-002: UNVERIFIED UPI/QR CONFIRMATION DISABLED
    // -------------------------------------------------------------------------
    console.log('\n--- 3. CRITICAL-002: Unverified UPI/QR Confirmation Blocked ---');

    const validOrderRes = await httpRequest(
      { path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { planId: testPlan._id, amount: 1, preferredMethod: 'upi' }
    );
    assert(validOrderRes.status === 201, '3.1 Authoritative order created via mocked gateway (HTTP 201)');
    const orderA1 = validOrderRes.data.data.orderId;
    const paymentDocIdA1 = validOrderRes.data.data.paymentId;

    const initialDocA1 = await Payment.findById(paymentDocIdA1);
    assert(initialDocA1.paymentMethod === 'razorpay', '3.2 Server ignored client preferredMethod="upi" during order creation');
    assert(initialDocA1.amount === Number(testPlan.price), '3.3 Server enforced DB plan price, ignoring tampered client amount=1');

    const tryDirectUpiConfirm = await httpRequest(
      { path: '/api/payments/confirm-upi-qr', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { orderId: orderA1, upiId: 'success@razorpay', utrNumber: 'UTR999888777666' }
    );
    assert(tryDirectUpiConfirm.status === 410, '3.4 Unverified /confirm-upi-qr rejected fail-closed with HTTP 410 Gone');

    const afterUpiAttemptDoc = await Payment.findById(paymentDocIdA1);
    const memberAAfterUpiAttempt = await Member.findById(initialDocA1.member);
    assert(afterUpiAttemptDoc.status === 'pending', '3.5 Payment remains pending after unverified UPI confirmation attempt');
    assert(memberAAfterUpiAttempt.membershipPlan === null, '3.6 Member membership remains null after unverified UPI attempt');

    // -------------------------------------------------------------------------
    // 4. HIGH-002: SIGNATURE, FORGED CONFIRMATION, AMOUNT, CURRENCY, ORDER & STATUS CHECKS
    // -------------------------------------------------------------------------
    console.log('\n--- 4. HIGH-002: Authoritative Gateway Payment Verification ---');

    // 4.1 Unauthorized cross-account verification attempt by Member B
    const fakePayId1 = `pay_forged_${ts}`;
    const validSigForFake = signCheckout(orderA1, fakePayId1);
    const crossMemberVerify = await httpRequest(
      { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieB } },
      { razorpay_order_id: orderA1, razorpay_payment_id: fakePayId1, razorpay_signature: validSigForFake }
    );
    assert(crossMemberVerify.status === 403, '4.1 Member B blocked from verifying Member A order (HTTP 403)');

    // 4.2 Malformed non-hex and wrong-length signatures (must not crash or corrupt status)
    const malformedSigRes = await httpRequest(
      { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { razorpay_order_id: orderA1, razorpay_payment_id: fakePayId1, razorpay_signature: 'not-valid-hex!!' }
    );
    assert(malformedSigRes.status === 400, '4.2 Malformed non-hex signature rejected safely (HTTP 400)');
    assert((await Payment.findById(paymentDocIdA1)).status === 'pending', '4.3 Invalid signature did NOT corrupt pending Payment to failed');

    // 4.3 Valid HMAC signature, but payment does NOT exist on Razorpay API
    const nonexistentGatewayPay = await httpRequest(
      { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { razorpay_order_id: orderA1, razorpay_payment_id: fakePayId1, razorpay_signature: validSigForFake }
    );
    assert(nonexistentGatewayPay.status === 400, '4.4 Valid signature with nonexistent gateway payment ID rejected (HTTP 400)');

    // 4.4 Incorrect payment amount on gateway (e.g. ₹1.00 = 100 paise instead of planPricePaise)
    const wrongAmtPayId = `pay_wrongamt_${ts}`;
    mockPayments.set(wrongAmtPayId, {
      id: wrongAmtPayId,
      order_id: orderA1,
      amount: 100,
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'upi',
    });
    const wrongAmtRes = await httpRequest(
      { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { razorpay_order_id: orderA1, razorpay_payment_id: wrongAmtPayId, razorpay_signature: signCheckout(orderA1, wrongAmtPayId) }
    );
    assert(wrongAmtRes.status === 400, '4.5 Gateway payment with incorrect amount in paise rejected (HTTP 400)');

    // 4.5 Incorrect currency on gateway ('USD' instead of 'INR')
    const wrongCurPayId = `pay_wrongcur_${ts}`;
    mockPayments.set(wrongCurPayId, {
      id: wrongCurPayId,
      order_id: orderA1,
      amount: planPricePaise,
      currency: 'USD',
      status: 'captured',
      captured: true,
      method: 'card',
    });
    const wrongCurRes = await httpRequest(
      { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { razorpay_order_id: orderA1, razorpay_payment_id: wrongCurPayId, razorpay_signature: signCheckout(orderA1, wrongCurPayId) }
    );
    assert(wrongCurRes.status === 400, '4.6 Gateway payment with incorrect currency rejected (HTTP 400)');

    // 4.6 Incorrect order_id on gateway payment
    const wrongOrdPayId = `pay_wrongord_${ts}`;
    mockPayments.set(wrongOrdPayId, {
      id: wrongOrdPayId,
      order_id: 'order_completely_different_999',
      amount: planPricePaise,
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'card',
    });
    const wrongOrdRes = await httpRequest(
      { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { razorpay_order_id: orderA1, razorpay_payment_id: wrongOrdPayId, razorpay_signature: signCheckout(orderA1, wrongOrdPayId) }
    );
    assert(wrongOrdRes.status === 400, '4.7 Gateway payment bound to different order_id rejected (HTTP 400)');

    // 4.7 Uncaptured payment ('authorized', 'created', 'failed') & refunded payment
    for (const badStatus of ['created', 'authorized', 'failed']) {
      const uncapId = `pay_${badStatus}_${ts}`;
      mockPayments.set(uncapId, {
        id: uncapId,
        order_id: orderA1,
        amount: planPricePaise,
        currency: 'INR',
        status: badStatus,
        captured: false,
        method: 'card',
      });
      const uncapRes = await httpRequest(
        { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
        { razorpay_order_id: orderA1, razorpay_payment_id: uncapId, razorpay_signature: signCheckout(orderA1, uncapId) }
      );
      assert(uncapRes.status === 400, `4.8 Uncaptured gateway status "${badStatus}" rejected (HTTP 400)`);
    }

    const refundedId = `pay_refunded_${ts}`;
    mockPayments.set(refundedId, {
      id: refundedId,
      order_id: orderA1,
      amount: planPricePaise,
      amount_refunded: planPricePaise,
      refund_status: 'full',
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'card',
    });
    const refundedRes = await httpRequest(
      { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { razorpay_order_id: orderA1, razorpay_payment_id: refundedId, razorpay_signature: signCheckout(orderA1, refundedId) }
    );
    assert(refundedRes.status === 400, '4.9 Refunded gateway payment rejected (HTTP 400)');

    // Confirm Member A still has NO membership after all 8 attack vectors!
    const memberAStillClean = await Member.findById(initialDocA1.member);
    assert(memberAStillClean.membershipPlan === null, '4.10 Member A still has no active plan after all forged/mismatched attempts');

    // 4.8 Genuine captured Credit Card payment + verify server derives method from gateway (ignoring client claim)
    const realCreditCardPayId = `pay_cc_ok_${ts}`;
    mockPayments.set(realCreditCardPayId, {
      id: realCreditCardPayId,
      order_id: orderA1,
      amount: planPricePaise,
      amount_refunded: 0,
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'card',
      card: { type: 'credit', network: 'Visa' },
      created_at: Math.floor(Date.now() / 1000),
    });

    const genuineVerifyRes = await httpRequest(
      { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      {
        razorpay_order_id: orderA1,
        razorpay_payment_id: realCreditCardPayId,
        razorpay_signature: signCheckout(orderA1, realCreditCardPayId),
        selected_method: 'cash', // Client attempts to spoof paymentMethod
      }
    );
    assert(genuineVerifyRes.status === 200, '4.11 Genuine captured payment verified via HMAC + gateway fetch (HTTP 200)');
    assert(genuineVerifyRes.data.data.payment.paymentMethod === 'credit_card', '4.12 Server derived authoritative "credit_card" from gateway, ignoring client "cash" claim');
    assert(genuineVerifyRes.data.data.payment.fulfillmentStatus === 'fulfilled', '4.13 Payment fulfillmentStatus marked "fulfilled"');

    // 4.9 Invalid signature or payment.failed webhook arriving AFTER payment is already paid must NOT downgrade!
    const postPaidBadSig = await httpRequest(
      { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { razorpay_order_id: orderA1, razorpay_payment_id: realCreditCardPayId, razorpay_signature: '0'.repeat(64) }
    );
    assert(postPaidBadSig.status === 400, '4.14 Bad signature on already-paid order rejected (HTTP 400)');
    assert((await Payment.findById(paymentDocIdA1)).status === 'paid', '4.15 Bad signature did NOT downgrade paid payment');

    const lateFailedWhPayload = JSON.stringify({
      event: 'payment.failed',
      payload: { payment: { entity: { id: `pay_latefail_${ts}`, order_id: orderA1, error_description: 'Late timeout' } } },
    });
    const lateFailedWhRes = await httpRequest(
      {
        path: '/api/payments/webhook',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': signWebhook(lateFailedWhPayload),
          'x-razorpay-event-id': `evt_latefail_${ts}`,
        },
      },
      lateFailedWhPayload
    );
    assert(lateFailedWhRes.status === 200, '4.16 Late payment.failed webhook processed without error (HTTP 200)');
    assert((await Payment.findById(paymentDocIdA1)).status === 'paid', '4.17 Late payment.failed webhook did NOT downgrade already-paid payment');

    // -------------------------------------------------------------------------
    // 5. HIGH-003: DUPLICATE PAYMENT IDS & DATABASE UNIQUE CONSTRAINTS
    // -------------------------------------------------------------------------
    console.log('\n--- 5. HIGH-003: Duplicate Payment IDs & Partial Unique Indexes ---');

    const orderA2Res = await httpRequest(
      { path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { planId: testPlan._id }
    );
    const orderA2 = orderA2Res.data.data.orderId;

    // Try crediting realCreditCardPayId onto orderA2
    const dupPayVerify = await httpRequest(
      { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { razorpay_order_id: orderA2, razorpay_payment_id: realCreditCardPayId, razorpay_signature: signCheckout(orderA2, realCreditCardPayId) }
    );
    assert(dupPayVerify.status === 400, '5.1 Reusing captured payment ID on second order rejected (HTTP 400)');

    // Try settling already-paid orderA1 with a SECOND distinct payment ID -> 409 Conflict
    const secondCardPayId = `pay_cc_second_${ts}`;
    mockPayments.set(secondCardPayId, {
      id: secondCardPayId,
      order_id: orderA1,
      amount: planPricePaise,
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'card',
    });
    const settleTwiceDiffId = await httpRequest(
      { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieA } },
      { razorpay_order_id: orderA1, razorpay_payment_id: secondCardPayId, razorpay_signature: signCheckout(orderA1, secondCardPayId) }
    );
    assert(settleTwiceDiffId.status === 409, '5.2 Settling already-paid order with a second distinct payment ID rejected (HTTP 409)');

    // Direct DB uniqueness enforcement check on razorpayOrderId & razorpayPaymentId
    let dupOrderDbBlocked = false;
    try {
      await Payment.create({
        member: initialDocA1.member,
        amount: 100,
        razorpayOrderId: orderA1,
        receiptNumber: `REC-DUPORD-${ts}`,
      });
    } catch (e) {
      dupOrderDbBlocked = e.code === 11000;
    }
    assert(dupOrderDbBlocked === true, '5.3 MongoDB partial unique index blocks duplicate razorpayOrderId (E11000)');

    let dupPayDbBlocked = false;
    try {
      await Payment.create({
        member: initialDocA1.member,
        amount: 100,
        razorpayPaymentId: realCreditCardPayId,
        receiptNumber: `REC-DUPPAY-${ts}`,
      });
    } catch (e) {
      dupPayDbBlocked = e.code === 11000;
    }
    assert(dupPayDbBlocked === true, '5.4 MongoDB partial unique index blocks duplicate razorpayPaymentId (E11000)');

    // -------------------------------------------------------------------------
    // 6. HIGH-003: CONCURRENT CHECKOUT CALLBACK & WEBHOOK RACE CONDITION
    // -------------------------------------------------------------------------
    console.log('\n--- 6. HIGH-003: Concurrent Verify Callback + Webhook Race Condition ---');

    const raceOrderRes = await httpRequest(
      { path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieB } },
      { planId: testPlan._id }
    );
    assert(raceOrderRes.status === 201, '6.1 Created fresh order for Member B concurrency race test');
    const raceOrderId = raceOrderRes.data.data.orderId;
    const racePaymentDocId = raceOrderRes.data.data.paymentId;
    const raceGatewayPayId = `pay_upi_race_${ts}`;

    mockPayments.set(raceGatewayPayId, {
      id: raceGatewayPayId,
      order_id: raceOrderId,
      amount: planPricePaise,
      amount_refunded: 0,
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'upi',
      vpa: 'athlete@okaxis',
      created_at: Math.floor(Date.now() / 1000),
    });

    const raceCheckoutSig = signCheckout(raceOrderId, raceGatewayPayId);
    const raceWhBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: raceGatewayPayId,
            order_id: raceOrderId,
            amount: planPricePaise,
            currency: 'INR',
            status: 'captured',
            method: 'upi',
          },
        },
      },
    });
    const raceWhSig = signWebhook(raceWhBody);

    // Fire 6 simultaneous requests: 3 checkout callbacks + 3 webhook deliveries
    const raceResults = await Promise.all([
      httpRequest(
        { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieB } },
        { razorpay_order_id: raceOrderId, razorpay_payment_id: raceGatewayPayId, razorpay_signature: raceCheckoutSig }
      ),
      httpRequest(
        {
          path: '/api/payments/webhook',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-razorpay-signature': raceWhSig,
            'x-razorpay-event-id': `evt_race_1_${ts}`,
          },
        },
        raceWhBody
      ),
      httpRequest(
        { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieB } },
        { razorpay_order_id: raceOrderId, razorpay_payment_id: raceGatewayPayId, razorpay_signature: raceCheckoutSig }
      ),
      httpRequest(
        {
          path: '/api/payments/webhook',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-razorpay-signature': raceWhSig,
            'x-razorpay-event-id': `evt_race_1_${ts}`, // Duplicate event ID
          },
        },
        raceWhBody
      ),
      httpRequest(
        {
          path: '/api/payments/webhook',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-razorpay-signature': raceWhSig,
            'x-razorpay-event-id': `evt_race_2_${ts}`, // Distinct order.paid / retry event ID for same payment
          },
        },
        raceWhBody
      ),
      httpRequest(
        { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieB } },
        { razorpay_order_id: raceOrderId, razorpay_payment_id: raceGatewayPayId, razorpay_signature: raceCheckoutSig }
      ),
    ]);

    assert(
      raceResults.every((r) => r.status === 200),
      `6.2 All 6 concurrent verify/webhook requests succeeded cleanly without 500s (statuses: ${raceResults.map((r) => r.status).join(',')})`
    );

    const racePayDoc = await Payment.findById(racePaymentDocId);
    const memberBDoc = await Member.findById(racePayDoc.member).select('+appliedPaymentIds');

    assert(racePayDoc.status === 'paid', '6.3 Race payment status is paid');
    assert(racePayDoc.paymentMethod === 'upi', '6.4 Authoritative paymentMethod recorded as "upi"');
    assert(racePayDoc.fulfillmentStatus === 'fulfilled', '6.5 Race payment fulfillmentStatus is "fulfilled"');
    assert(memberBDoc.appliedPaymentIds.length === 1, `6.6 Member B appliedPaymentIds has length 1 (actual: ${memberBDoc.appliedPaymentIds.length})`);

    // Verify end date equals startDate + exactly 1 * plan.duration months (not 2x or 6x!)
    const expectedEndB = new Date(memberBDoc.membershipStartDate);
    expectedEndB.setMonth(expectedEndB.getMonth() + Number(testPlan.duration));
    const driftMs = Math.abs(new Date(memberBDoc.membershipEndDate).getTime() - expectedEndB.getTime());
    assert(driftMs < 5000, `6.7 Member B membershipEndDate extended ONCE (${testPlan.duration} mo), zero double-extension (drift ${driftMs}ms)`);

    // -------------------------------------------------------------------------
    // 7. HIGH-003 & HIGH-004: FULFILLMENT FAILURE & WEBHOOK RECOVERY ON RETRY
    // -------------------------------------------------------------------------
    console.log('\n--- 7. HIGH-003 & HIGH-004: Partial Failure & Safe Retry Recovery ---');

    const recovOrderRes = await httpRequest(
      { path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieB } },
      { planId: testPlan._id }
    );
    const recovOrderId = recovOrderRes.data.data.orderId;
    const recovPayDocId = recovOrderRes.data.data.paymentId;
    const recovGwPayId = `pay_nb_recov_${ts}`;

    mockPayments.set(recovGwPayId, {
      id: recovGwPayId,
      order_id: recovOrderId,
      amount: planPricePaise,
      amount_refunded: 0,
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'netbanking',
      bank: 'HDFC',
      created_at: Math.floor(Date.now() / 1000),
    });

    const recovWhEventId = `evt_recov_${ts}`;
    const recovWhBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: recovGwPayId,
            order_id: recovOrderId,
            amount: planPricePaise,
            currency: 'INR',
            status: 'captured',
            method: 'netbanking',
          },
        },
      },
    });
    const recovWhSig = signWebhook(recovWhBody);

    // Inject transient database/fulfillment failure on 1st attempt
    setFulfillmentTestHook(async () => {
      throw new Error('Simulated transient MongoDB write interruption');
    });

    const firstWhTry = await httpRequest(
      {
        path: '/api/payments/webhook',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': recovWhSig,
          'x-razorpay-event-id': recovWhEventId,
        },
      },
      recovWhBody
    );
    setFulfillmentTestHook(null);

    assert(firstWhTry.status === 500, '7.1 Fulfillment failure is NOT silently discarded (returns HTTP 500 for retry)');
    const whEvtAfterFail = await WebhookEvent.findOne({ eventId: recovWhEventId });
    const payAfterFail = await Payment.findById(recovPayDocId);
    assert(whEvtAfterFail.status === 'failed', '7.2 WebhookEvent NOT marked "processed" before durable fulfillment completes');
    assert(payAfterFail.fulfillmentStatus === 'failed', '7.3 Payment fulfillmentStatus recorded as "failed"');

    // Retry the exact same webhook delivery (same event ID) -> must recover and fulfill once!
    const retryWhTry = await httpRequest(
      {
        path: '/api/payments/webhook',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': recovWhSig,
          'x-razorpay-event-id': recovWhEventId,
        },
      },
      recovWhBody
    );
    assert(retryWhTry.status === 200, '7.4 Retried webhook with same eventId recovered and succeeded (HTTP 200)');

    const whEvtAfterRecover = await WebhookEvent.findOne({ eventId: recovWhEventId });
    const payAfterRecover = await Payment.findById(recovPayDocId);
    const memberBAfterRecover = await Member.findById(payAfterRecover.member).select('+appliedPaymentIds');

    assert(whEvtAfterRecover.status === 'processed', '7.5 WebhookEvent marked "processed" after recovery');
    assert(payAfterRecover.fulfillmentStatus === 'fulfilled', '7.6 Payment fulfillmentStatus marked "fulfilled" after recovery');
    assert(payAfterRecover.paymentMethod === 'netbanking', '7.7 Authoritative paymentMethod recorded as "netbanking"');
    assert(memberBAfterRecover.appliedPaymentIds.length === 2, '7.8 Member B now has exactly 2 distinct payments applied');

    const endBeforeCrashSim = new Date(memberBAfterRecover.membershipEndDate).getTime();

    // Simulate crash AFTER Member update succeeded but BEFORE Payment.fulfillmentStatus was saved as 'fulfilled'
    await Payment.findByIdAndUpdate(recovPayDocId, { $set: { fulfillmentStatus: 'failed' } });
    const crashRecoveryVerify = await httpRequest(
      { path: '/api/payments/verify-payment', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieB } },
      { razorpay_order_id: recovOrderId, razorpay_payment_id: recovGwPayId, razorpay_signature: signCheckout(recovOrderId, recovGwPayId) }
    );
    assert(crashRecoveryVerify.status === 200, '7.9 Post-crash verify-payment retry succeeded (HTTP 200)');
    const memberBAfterCrashSim = await Member.findById(payAfterRecover.member);
    assert(
      new Date(memberBAfterCrashSim.membershipEndDate).getTime() === endBeforeCrashSim,
      '7.10 Crash recovery did NOT double-extend membershipEndDate when Payment was already in appliedPaymentIds'
    );
    assert((await Payment.findById(recovPayDocId)).fulfillmentStatus === 'fulfilled', '7.11 Payment restored to fulfilled');

    // -------------------------------------------------------------------------
    // 8. HIGH-005: PRODUCTION CORS ALLOWLIST & CROSS-SITE CSRF PROTECTION
    // -------------------------------------------------------------------------
    console.log('\n--- 8. HIGH-005: Production CORS Allowlist & CSRF Protection ---');

    process.env.NODE_ENV = 'production';
    process.env.CLIENT_URL = 'https://black-plant-0f2497f00.6.azurestaticapps.net';

    // 8.1 Unauthorized external origin blocked with 403 and no CORS allow headers
    const evilOriginReq = await httpRequest({
      path: '/api/auth/me',
      method: 'GET',
      headers: {
        Origin: 'https://evil-attacker.example.com',
        Cookie: cookieA,
      },
    });
    assert(evilOriginReq.status === 403, '8.1 Unauthorized Origin rejected in production (HTTP 403)');
    assert(evilOriginReq.headers['access-control-allow-origin'] === undefined, '8.2 No Access-Control-Allow-Origin header emitted for unauthorized origin');

    // 8.2 Localhost origin blocked when NODE_ENV=production
    const localhostInProdReq = await httpRequest({
      path: '/api/payments/config',
      method: 'GET',
      headers: { Origin: 'http://localhost:5173' },
    });
    assert(localhostInProdReq.status === 403, '8.3 Localhost origin rejected when NODE_ENV=production (HTTP 403)');

    // 8.3 Authorized production frontend origin allowed with credentials
    const prodAllowedReq = await httpRequest({
      path: '/api/payments/config',
      method: 'GET',
      headers: { Origin: 'https://black-plant-0f2497f00.6.azurestaticapps.net' },
    });
    assert(prodAllowedReq.status === 200, '8.4 Allowlisted Azure Static Web Apps origin permitted in production (HTTP 200)');
    assert(
      prodAllowedReq.headers['access-control-allow-origin'] === 'https://black-plant-0f2497f00.6.azurestaticapps.net',
      '8.5 Exact Access-Control-Allow-Origin echoed for allowlisted production frontend'
    );
    assert(prodAllowedReq.headers['access-control-allow-credentials'] === 'true', '8.6 Access-Control-Allow-Credentials enabled for allowlisted origin');

    // 8.4 Cross-site HTML form POST (CSRF vector with SameSite=None cookie) blocked
    const csrfFormAttack = await httpRequest(
      {
        path: '/api/payments/create-order',
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Sec-Fetch-Site': 'cross-site',
          Cookie: cookieA,
        },
      },
      `planId=${testPlan._id}`
    );
    assert(csrfFormAttack.status === 403, '8.7 Cookie-authenticated cross-site form POST blocked by CSRF guard (HTTP 403)');

    process.env.NODE_ENV = 'test';
    process.env.CLIENT_URL = 'http://localhost:5173';

    // -------------------------------------------------------------------------
    // 9. EXISTING LEGITIMATE ADMIN & MEMBER PAYMENT WORKFLOWS
    // -------------------------------------------------------------------------
    console.log('\n--- 9. Legitimate Admin Manual Payments, Trainers Isolation & Member History ---');

    const trainerBlockedCreate = await httpRequest(
      { path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: trainerCookie } },
      { planId: testPlan._id }
    );
    assert(trainerBlockedCreate.status === 403, '9.1 Trainer blocked from creating payment orders (HTTP 403)');

    // Admin records two consecutive manual Cash payments (proving partial unique index permits multiple null gateway IDs)
    const manual1 = await httpRequest(
      { path: '/api/payments/manual', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: adminCookie } },
      { memberId: initialDocA1.member, planId: testPlan._id, amount: testPlan.price, paymentMethod: 'cash', notes: 'Cash #1' }
    );
    const manual2 = await httpRequest(
      { path: '/api/payments/manual', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: adminCookie } },
      { memberId: initialDocA1.member, planId: testPlan._id, amount: testPlan.price, paymentMethod: 'cash', notes: 'Cash #2' }
    );
    assert(manual1.status === 201 && manual2.status === 201, '9.2 Multiple manual Cash payments succeed without partial index collision (HTTP 201)');

    const myHistory = await httpRequest({
      path: '/api/payments/my-payments',
      method: 'GET',
      headers: { Cookie: cookieA },
    });
    assert(myHistory.status === 200 && myHistory.data.data.payments.length >= 3, '9.3 Member A retrieves accurate personal payment history');
    assert(
      myHistory.data.data.payments.every((p) => p.razorpaySignature === undefined),
      '9.4 Payment receipts never expose razorpaySignature'
    );

    const adminStats = await httpRequest({
      path: '/api/payments/stats',
      method: 'GET',
      headers: { Cookie: adminCookie },
    });
    assert(adminStats.status === 200 && adminStats.data.data.stats.totalRevenue > 0, '9.5 Admin financial revenue statistics accurate');

    console.log('\n====================================================================');
    console.log(`🎉 DIRECTIVE 001 SECURITY SUITE PASSED: ${passedCount} / ${totalCount} ASSERTIONS (100%)`);
    console.log('====================================================================\n');
  } finally {
    clearMockGatewayAdapter();
    setFulfillmentTestHook(null);
    await new Promise((r) => server.close(r));
    await mongoose.connection.close();
  }
}

runDirective001Suite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\n❌ DIRECTIVE 001 SUITE FAILED:', err);
    process.exit(1);
  });
