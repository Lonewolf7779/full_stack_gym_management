require('dotenv').config();
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/gym_phase8_test';
process.env.PORT = '5000';

const http = require('http');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { setMockGatewayAdapter } = require('./src/services/razorpayGateway');
const app = require('./src/app');
const User = require('./src/models/User');
const Member = require('./src/models/Member');
const MembershipPlan = require('./src/models/MembershipPlan');

async function request(options, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve({ status: res.statusCode, headers: res.headers, data: parsed });
        } catch (e) {
          resolve({ status: res.statusCode, headers: res.headers, raw: data });
        }
      });
    });
    req.on('error', reject);
    if (body) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

let passedCount = 0;
let totalCount = 0;

function assert(condition, message) {
  totalCount++;
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  } else {
    passedCount++;
    console.log(`✅ PASS (${passedCount}): ${message}`);
  }
}

async function runTests() {
  console.log('\n==================================================');
  console.log('💳 RUNNING PHASE 8: PAYMENTS & BILLING HARDENED TEST SUITE');
  console.log('==================================================\n');

  const timestamp = Date.now();
  const RAZORPAY_SECRET = process.env.RAZORPAY_KEY_SECRET;
  const RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!RAZORPAY_SECRET || !RAZORPAY_WEBHOOK_SECRET) {
    throw new Error('Test runner requires isolated RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET in env.');
  }

  // --- Test isolation setup (test-only; cannot run in production) ---
  // Starts the real Express app on loopback:5000 with the mocked Razorpay gateway.
  // All gateway order/payment identifiers used below are registered explicitly.
  const MOCK_PAYMENTS = new Map();
  const registerMockPayment = (id, orderId, amountPaise, currency = 'INR', method = 'card', captured = true) => {
    MOCK_PAYMENTS.set(id, {
      id, order_id: orderId, amount: amountPaise, currency, status: captured ? 'captured' : 'authorized',
      captured, method, amount_refunded: 0, card: method === 'card' ? { type: 'credit', network: 'Visa' } : {},
    });
  };

  const mockGatewayAdapter = {
    fetchMethods: async () => ({
      card: true, credit_card: true, debit_card: true, upi: true, upi_intent: true, qr: true,
      netbanking: { SBIN: 'State Bank of India' }, wallet: { mobikwik: true },
    }),
    orders: {
      create: async ({ amount, currency, receipt, notes }) => {
        const id = `order_phase8_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
        const order = { id, amount, currency, receipt, notes, status: 'created' };
        return order;
      },
      fetchPayments: async () => ({ items: [] }),
    },
    payments: {
      fetch: async (paymentId) => {
        if (!MOCK_PAYMENTS.has(paymentId)) {
          const err = new Error('The id provided does not exist');
          err.statusCode = 400;
          err.error = { code: 'BAD_REQUEST_ERROR' };
          throw err;
        }
        return MOCK_PAYMENTS.get(paymentId);
      },
    },
  };
  setMockGatewayAdapter(mockGatewayAdapter);

  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.db.dropDatabase();
  await Promise.all([User.syncIndexes(), Member.syncIndexes(), MembershipPlan.syncIndexes()]);

  const adminUser = await User.create({ name: 'Phase8 Admin', email: 'admin@ironforge.test', password: 'Admin@123', role: 'admin', status: 'active' });
  const trainerUser = await User.create({ name: 'Phase8 Trainer', email: 'trainer@ironforge.test', password: 'Trainer@123', role: 'trainer', status: 'active' });
  const memberUser = await User.create({ name: 'Phase8 Member', email: 'member@ironforge.test', password: 'Member@123', role: 'member', status: 'active' });
  await Member.create({ user: memberUser._id, phone: '9876543210', status: 'active' });
  const memberUserB = await User.create({ name: 'Phase8 Member B', email: 'member2@ironforge.test', password: 'Member@123', role: 'member', status: 'active' });
  await Member.create({ user: memberUserB._id, phone: '9876543211', status: 'active' });
  const plan = await MembershipPlan.create({ name: 'Phase8 Plan', description: 'Test', price: 499, duration: 1, features: ['Floor'], status: 'active' });

  const phase8Server = await new Promise((resolve) => {
    const s = app.listen(5000, '127.0.0.1', () => resolve(s));
  });

  const login = async (email, password) => {
    const res = await request({ hostname: '127.0.0.1', port: 5000, path: '/api/auth/login', method: 'POST', headers: { 'Content-Type': 'application/json' } }, { email, password });
    const m = res.headers['set-cookie']?.[0]?.match(/token=([^;]+)/);
    return m ? `token=${m[1]}` : '';
  };
  const adminCookie = await login('admin@ironforge.test', 'Admin@123');
  const trainerCookie = await login('trainer@ironforge.test', 'Trainer@123');
  const memberCookie = await login('member@ironforge.test', 'Member@123');
  const freshMemberCookie = await login('member2@ironforge.test', 'Member@123');
  const plans = [plan];
  const testPlan = plan;

  // --- SECTION 1: PUBLIC & UNAUTHENTICATED GATING ---
  console.log('\n--- SECTION 1: Public Config & Unauthenticated Gating ---');

  // Public config endpoint should be accessible without auth
  const publicConfig = await request({ hostname: '127.0.0.1', port: 5000, path: '/api/payments/config', method: 'GET' });
  assert(publicConfig.status === 200, '1. Public payment config is accessible (HTTP 200)');
  assert(publicConfig.data.data.keyId !== undefined, '2. Public config returns keyId');
  assert(publicConfig.data.data.currency === 'INR', '3. Public config returns currency INR');
  assert(publicConfig.data.data.keySecret === undefined, '4. Public config NEVER exposes keySecret');
  assert(publicConfig.data.data.webhookSecret === undefined, '5. Public config NEVER exposes webhookSecret');

  // Unauthenticated requests to protected endpoints -> 401
  const unauthMy = await request({ hostname: '127.0.0.1', port: 5000, path: '/api/payments/my-payments', method: 'GET' });
  assert(unauthMy.status === 401, '6. Unauthenticated my-payments blocked with 401');

  const unauthOrder = await request({ hostname: '127.0.0.1', port: 5000, path: '/api/payments/create-order', method: 'POST' });
  assert(unauthOrder.status === 401, '7. Unauthenticated create-order blocked with 401');

  const unauthVerify = await request({ hostname: '127.0.0.1', port: 5000, path: '/api/payments/verify', method: 'POST' });
  assert(unauthVerify.status === 401, '8. Unauthenticated verify blocked with 401');

  const unauthManual = await request({ hostname: '127.0.0.1', port: 5000, path: '/api/payments/manual', method: 'POST' });
  assert(unauthManual.status === 401, '9. Unauthenticated manual payment blocked with 401');

  const unauthAll = await request({ hostname: '127.0.0.1', port: 5000, path: '/api/payments', method: 'GET' });
  assert(unauthAll.status === 401, '10. Unauthenticated admin payment list blocked with 401');

  const unauthStats = await request({ hostname: '127.0.0.1', port: 5000, path: '/api/payments/stats', method: 'GET' });
  assert(unauthStats.status === 401, '11. Unauthenticated payment stats blocked with 401');

  // --- SECTION 2: AUTHENTICATION OF TEST ACCOUNTS ---
  console.log('\n--- SECTION 2: Authentication of Test Roles ---');
  
  // Admin Login
  const adminLogin = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/auth/login', method: 'POST', headers: { 'Content-Type': 'application/json' } },
    { email: 'admin@ironforge.test', password: 'Admin@123' }
  );
  assert(adminLogin.status === 200, '12. Admin login succeeded');

  // Trainer Login
  const trainerLogin = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/auth/login', method: 'POST', headers: { 'Content-Type': 'application/json' } },
    { email: 'trainer@ironforge.test', password: 'Trainer@123' }
  );
  assert(trainerLogin.status === 200, '13. Trainer login succeeded');

  // Member Login (Rahul Patel)
  const memberLogin = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/auth/login', method: 'POST', headers: { 'Content-Type': 'application/json' } },
    { email: 'member@ironforge.test', password: 'Member@123' }
  );
  assert(memberLogin.status === 200, '14. Member login succeeded');

  // Register Fresh Member for isolated payment lifecycle
  const freshEmail = `test.pay.athlete.${timestamp}@ironforge.test`;
  const freshMemberReg = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/auth/register', method: 'POST', headers: { 'Content-Type': 'application/json' } },
    { name: 'Fresh Payment Athlete', email: freshEmail, password: 'Member@123' }
  );
  assert(freshMemberReg.status === 201, '15. Fresh member registered');

  // Retrieve plans list (seeded in isolation setup)
  const plansRes = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/membership-plans', method: 'GET', headers: { Cookie: adminCookie } }
  );
  assert(plansRes.status === 200, '16. Retrieved membership plans');
  assert(plansRes.data.data.plans.length >= 1, '17. At least one membership plan exists');

  // --- SECTION 3: RBAC ISOLATION ---
  console.log('\n--- SECTION 3: Role-Based Access Control (RBAC) Restrictions ---');

  // Trainer blocked from payment endpoints
  const trainerTryAll = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments', method: 'GET', headers: { Cookie: trainerCookie } }
  );
  assert(trainerTryAll.status === 403, '18. Trainer denied gym-wide payments list (HTTP 403)');

  const trainerTryStats = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/stats', method: 'GET', headers: { Cookie: trainerCookie } }
  );
  assert(trainerTryStats.status === 403, '19. Trainer denied payment statistics (HTTP 403)');

  const trainerTryManual = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/manual', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: trainerCookie } },
    { memberId: '507f1f77bcf86cd799439011', planId: testPlan._id, amount: 1000, paymentMethod: 'cash' }
  );
  assert(trainerTryManual.status === 403, '20. Trainer denied recording manual payment (HTTP 403)');

  const trainerTryCreateOrder = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: trainerCookie } },
    { planId: testPlan._id }
  );
  assert(trainerTryCreateOrder.status === 403, '21. Trainer denied create-order endpoint (HTTP 403)');

  // Member blocked from admin endpoints
  const memberTryAll = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments', method: 'GET', headers: { Cookie: memberCookie } }
  );
  assert(memberTryAll.status === 403, '22. Member denied gym-wide payments list (HTTP 403)');

  const memberTryStats = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/stats', method: 'GET', headers: { Cookie: memberCookie } }
  );
  assert(memberTryStats.status === 403, '23. Member denied payment statistics (HTTP 403)');

  const memberTryManual = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/manual', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: memberCookie } },
    { memberId: '507f1f77bcf86cd799439011', planId: testPlan._id, amount: 1000, paymentMethod: 'cash' }
  );
  assert(memberTryManual.status === 403, '24. Member denied recording manual payment (HTTP 403)');

  // --- SECTION 4: SERVER-SIDE PRICE AUTHORITY & RAZORPAY ORDERS ---
  console.log('\n--- SECTION 4: Server-Side Price Authority & Razorpay Orders ---');

  // Attempt to tamper with price: send amount: 1 or amount: 999999
  const orderRes = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: freshMemberCookie } },
    { planId: testPlan._id, amount: 1, purpose: 'membership' } // Client tries to pay ₹1
  );
  assert(orderRes.status === 201, '25. Razorpay order created successfully (HTTP 201)');
  assert(orderRes.data.data.orderId !== undefined, '26. Response contains orderId');
  assert(orderRes.data.data.amount === testPlan.price, '27. Server enforced authoritative plan price, ignoring tampered client amount');
  assert(orderRes.data.data.currency === 'INR', '28. Order currency is INR');
  assert(orderRes.data.data.receiptNumber !== undefined, '29. Order assigned unique receipt number');
  
  const createdOrderId = orderRes.data.data.orderId;
  const createdPaymentDocId = orderRes.data.data.paymentId;

  // Non-existent plan ID order creation -> 404
  const invalidPlanOrder = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: freshMemberCookie } },
    { planId: '507f1f77bcf86cd799439011' }
  );
  assert(invalidPlanOrder.status === 404, '30. Non-existent plan rejected with HTTP 404');

  // Invalid plan ObjectId format -> 400
  const malformedPlanOrder = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: freshMemberCookie } },
    { planId: 'invalid-id-format' }
  );
  assert(malformedPlanOrder.status === 400, '31. Malformed plan ObjectId rejected with HTTP 400');

  // --- SECTION 5: HMAC-SHA256 SIGNATURE VERIFICATION ---
  console.log('\n--- SECTION 5: HMAC-SHA256 Signature Verification & Membership Fulfillment ---');

  const fakePaymentId = `pay_test_${timestamp}`;

  // 1. Submit TAMPERED signature -> 400 Bad Request
  const badVerify = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/verify', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: freshMemberCookie } },
    {
      razorpay_order_id: createdOrderId,
      razorpay_payment_id: fakePaymentId,
      razorpay_signature: 'fake_tampered_signature_hex_string_12345'
    }
  );
  assert(badVerify.status === 400, '32. Tampered signature rejected with HTTP 400');
  assert(badVerify.data.success === false, '33. Verification failure response');

  // 2. Submit Missing Parameter -> 400 Bad Request
  const missingParamVerify = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/verify', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: freshMemberCookie } },
    {
      razorpay_order_id: createdOrderId,
      razorpay_signature: 'sig_only'
    }
  );
  assert(missingParamVerify.status === 400, '34. Verification with missing paymentId rejected with HTTP 400');

  // 3. Submit AUTHENTIC HMAC-SHA256 signature
  const validSignature = crypto
    .createHmac('sha256', RAZORPAY_SECRET)
    .update(`${createdOrderId}|${fakePaymentId}`)
    .digest('hex');

  // Register the captured gateway payment authoritatively before verification
  registerMockPayment(fakePaymentId, createdOrderId, 49900, 'INR', 'card', true);

  const goodVerify = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/verify', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: freshMemberCookie } },
    {
      razorpay_order_id: createdOrderId,
      razorpay_payment_id: fakePaymentId,
      razorpay_signature: validSignature
    }
  );
  assert(goodVerify.status === 200, '35. Authentic HMAC-SHA256 signature accepted with HTTP 200');
  assert(goodVerify.data.data.payment.status === 'paid', '36. Payment status transitioned to "paid"');
  assert(goodVerify.data.data.payment.paidAt !== null, '37. paidAt timestamp recorded');
  assert(goodVerify.data.data.payment.fulfillmentStatus === 'fulfilled', '37b. Payment fulfillmentStatus transitioned to "fulfilled"');
  assert(goodVerify.data.data.payment.metadata?.gatewayVerified === true, '37c. Payment metadata.gatewayVerified is authoritatively true');
  assert(goodVerify.data.data.payment.paymentMethod !== 'razorpay', '37d. Payment method derived from gateway entity rather than generic placeholder');

  // 4. Verify Member Membership was automatically fulfilled
  const checkMemberProfile = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/members/me/profile', method: 'GET', headers: { Cookie: freshMemberCookie } }
  );
  assert(checkMemberProfile.status === 200, '38. Member profile retrieved');
  const updatedMember = checkMemberProfile.data.data.member;
  assert(updatedMember.status === 'active', '39. Member status updated to "active"');
  assert(updatedMember.membershipPlan?._id?.toString() === testPlan._id.toString() || updatedMember.membershipPlan?.toString() === testPlan._id.toString(), '40. Member membershipPlan set to purchased plan');
  assert(updatedMember.membershipStartDate !== null, '41. Member membershipStartDate initialized');
  assert(updatedMember.membershipEndDate !== null, '42. Member membershipEndDate calculated properly');

  // 5. Verify Idempotent repeat verification on already paid order -> 200 OK without duplicate fulfillment
  const repeatVerify = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/verify', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: freshMemberCookie } },
    {
      razorpay_order_id: createdOrderId,
      razorpay_payment_id: fakePaymentId,
      razorpay_signature: validSignature
    }
  );
  assert(repeatVerify.status === 200, '43. Duplicate verification call handled idempotently with HTTP 200');
  assert(repeatVerify.data.data.alreadyProcessed === true, '44. Response confirms payment was already processed');

  // 6. Adversarial Attack: Attempting to credit an already used payment ID to a NEW order -> 400
  const secondOrderRes = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: freshMemberCookie } },
    { planId: testPlan._id }
  );
  const secondOrderId = secondOrderRes.data.data.orderId;
  const reusedSig = crypto
    .createHmac('sha256', RAZORPAY_SECRET)
    .update(`${secondOrderId}|${fakePaymentId}`)
    .digest('hex');

  const reusedPaymentIdTry = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/verify', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: freshMemberCookie } },
    {
      razorpay_order_id: secondOrderId,
      razorpay_payment_id: fakePaymentId, // Reusing previous payment ID
      razorpay_signature: reusedSig
    }
  );
  assert(reusedPaymentIdTry.status === 400, '45. Reusing previous payment ID on new order rejected with HTTP 400');

  // --- SECTION 6: WEBHOOK SIGNATURE & IDEMPOTENCY ---
  console.log('\n--- SECTION 6: Raw-Body Webhooks & Event Idempotency ---');

  // Create another pending order for webhook fulfillment test
  const webhookOrderRes = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/create-order', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: freshMemberCookie } },
    { planId: testPlan._id, purpose: 'renewal' }
  );
  assert(webhookOrderRes.status === 201, '46. Secondary order created for webhook test');
  const webhookOrderId = webhookOrderRes.data.data.orderId;
  const webhookPaymentId = `pay_wh_${timestamp}`;

  // Register the captured gateway payment authoritatively before webhook delivery
  registerMockPayment(webhookPaymentId, webhookOrderId, testPlan.price * 100, 'INR', 'upi', true);

  const webhookPayload = JSON.stringify({
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: webhookPaymentId,
          order_id: webhookOrderId,
          amount: testPlan.price * 100,
          currency: 'INR',
          status: 'captured',
          method: 'upi'
        }
      }
    }
  });

  const eventId = `evt_test_${timestamp}`;

  // 1. Webhook with invalid signature -> 400
  const badWebhook = await request(
    {
      hostname: '127.0.0.1',
      port: 5000,
      path: '/api/payments/webhook',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': 'bad_webhook_sig_hex_string',
        'x-razorpay-event-id': eventId
      }
    },
    webhookPayload
  );
  assert(badWebhook.status === 400, '47. Invalid webhook signature rejected with HTTP 400');

  // 2. Webhook with missing signature -> 400
  const missingSigWebhook = await request(
    {
      hostname: '127.0.0.1',
      port: 5000,
      path: '/api/payments/webhook',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    },
    webhookPayload
  );
  assert(missingSigWebhook.status === 400, '48. Webhook without signature header rejected with HTTP 400');

  // 3. Webhook with valid signature
  const validWebhookSig = crypto
    .createHmac('sha256', RAZORPAY_WEBHOOK_SECRET)
    .update(webhookPayload)
    .digest('hex');

  const goodWebhook = await request(
    {
      hostname: '127.0.0.1',
      port: 5000,
      path: '/api/payments/webhook',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': validWebhookSig,
        'x-razorpay-event-id': eventId
      }
    },
    webhookPayload
  );
  assert(goodWebhook.status === 200, '49. Valid webhook accepted with HTTP 200');
  assert(goodWebhook.data.data.received === true, '50. Webhook response confirms receipt');

  // 4. Webhook idempotency: send same event again -> 200 with idempotent message
  const dupWebhook = await request(
    {
      hostname: '127.0.0.1',
      port: 5000,
      path: '/api/payments/webhook',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': validWebhookSig,
        'x-razorpay-event-id': eventId
      }
    },
    webhookPayload
  );
  assert(dupWebhook.status === 200, '51. Duplicate webhook event handled idempotently with HTTP 200');
  assert(dupWebhook.data.message.includes('idempotent'), '52. Response message indicates idempotent handling');

  // --- SECTION 7: ADMIN MANUAL PAYMENTS (CASH, UPI, CARD) & VALIDATION ---
  console.log('\n--- SECTION 7: Admin Manual Offline Payments & Amount Validation ---');

  // Find a distinct target member
  const membersList = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/members', method: 'GET', headers: { Cookie: adminCookie } }
  );
  assert(membersList.status === 200, '53. Admin retrieved members list');
  const targetMember = membersList.data.data.members.find(m => m.user?.email === 'member@ironforge.test') || 
                       membersList.data.data.members.find(m => m.user?.email !== freshEmail);
  assert(targetMember !== undefined, '54. Found distinct target member for manual payment');

  // Adversarial Amount Tests:
  // 1. Amount = 0 -> 400
  const zeroAmountPay = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/manual', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: adminCookie } },
    { memberId: targetMember._id, planId: testPlan._id, amount: 0, paymentMethod: 'cash' }
  );
  assert(zeroAmountPay.status === 400, '55. Manual payment with amount = 0 rejected with HTTP 400');

  // 2. Amount = -1 -> 400
  const negativeAmountPay = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/manual', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: adminCookie } },
    { memberId: targetMember._id, planId: testPlan._id, amount: -500, paymentMethod: 'cash' }
  );
  assert(negativeAmountPay.status === 400, '56. Manual payment with negative amount rejected with HTTP 400');

  // 3. Amount = "abc" (non-numeric) -> 400
  const nonNumericAmountPay = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/manual', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: adminCookie } },
    { memberId: targetMember._id, planId: testPlan._id, amount: "abc", paymentMethod: 'cash' }
  );
  assert(nonNumericAmountPay.status === 400, '57. Manual payment with non-numeric amount rejected with HTTP 400');

  // 4. Invalid paymentMethod -> 400
  const invalidMethodPay = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/manual', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: adminCookie } },
    { memberId: targetMember._id, planId: testPlan._id, amount: 1000, paymentMethod: 'bitcoin' }
  );
  assert(invalidMethodPay.status === 400, '58. Manual payment with invalid paymentMethod rejected with HTTP 400');

  // 5. Missing memberId -> 400
  const badManual = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/manual', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: adminCookie } },
    { planId: testPlan._id, amount: 500, paymentMethod: 'cash' }
  );
  assert(badManual.status === 400, '59. Manual payment without memberId rejected with HTTP 400');

  // Valid Cash Payment
  const manualCash = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/manual', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: adminCookie } },
    {
      memberId: targetMember._id,
      planId: testPlan._id,
      amount: testPlan.price,
      paymentMethod: 'cash',
      notes: 'Test cash receipt at front desk'
    }
  );
  assert(manualCash.status === 201, '60. Admin recorded manual Cash payment (HTTP 201)');
  assert(manualCash.data.data.payment.status === 'paid', '61. Manual payment is immediately status "paid"');
  assert(manualCash.data.data.payment.paymentMethod === 'cash', '62. Payment method stored as "cash"');
  assert(manualCash.data.data.payment.fulfillmentStatus === 'fulfilled', '62b. Manual plan payment fulfillmentStatus is "fulfilled"');
  assert(manualCash.data.data.payment.metadata?.gatewayVerified === false && manualCash.data.data.payment.metadata?.verificationSource === 'admin_manual', '62c. Manual offline payment provenance recorded without false gatewayVerified flag');
  assert(manualCash.data.data.payment.receiptNumber.startsWith('REC-'), '63. Receipt number format is REC-XXXXXX');

  const manualPaymentId = manualCash.data.data.payment._id;

  // Valid UPI Payment
  const manualUpi = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/manual', method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: adminCookie } },
    {
      memberId: targetMember._id,
      planId: testPlan._id,
      amount: testPlan.price,
      paymentMethod: 'upi',
      notes: 'Test UPI QR scan transaction'
    }
  );
  assert(manualUpi.status === 201, '64. Admin recorded manual UPI payment (HTTP 201)');
  assert(manualUpi.data.data.payment.paymentMethod === 'upi', '65. Payment method stored as "upi"');

  // --- SECTION 8: MEMBER PAYMENT ISOLATION & AUDITING ---
  console.log('\n--- SECTION 8: Member History & Cross-Account Isolation ---');

  // Member retrieves personal payment history
  const myPaymentsRes = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/my-payments', method: 'GET', headers: { Cookie: freshMemberCookie } }
  );
  assert(myPaymentsRes.status === 200, '66. Member fetched personal payment history');
  assert(myPaymentsRes.data.data.payments.length >= 1, '67. History contains member payments');

  // Member fetches their own single payment
  const mySinglePayment = await request(
    { hostname: '127.0.0.1', port: 5000, path: `/api/payments/${createdPaymentDocId}`, method: 'GET', headers: { Cookie: freshMemberCookie } }
  );
  assert(mySinglePayment.status === 200, '68. Member retrieved own payment detail');

  // Member attempts to fetch another member's payment -> 403 Forbidden
  const otherMemberTryAccess = await request(
    { hostname: '127.0.0.1', port: 5000, path: `/api/payments/${manualPaymentId}`, method: 'GET', headers: { Cookie: freshMemberCookie } }
  );
  assert(otherMemberTryAccess.status === 403, '69. Member blocked from accessing another athlete payment receipt (HTTP 403)');

  // Trainer attempts to access single payment receipt -> 403 Forbidden
  const trainerTryReceipt = await request(
    { hostname: '127.0.0.1', port: 5000, path: `/api/payments/${manualPaymentId}`, method: 'GET', headers: { Cookie: trainerCookie } }
  );
  assert(trainerTryReceipt.status === 403, '70. Trainer blocked from accessing payment receipt (HTTP 403)');

  // --- SECTION 9: ADMIN STATS, FILTERS, NOTES & REFERENCE INTEGRITY ---
  console.log('\n--- SECTION 9: Admin Analytics, Filters, Notes & Reference Protection ---');

  // Admin stats
  const adminStats = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments/stats', method: 'GET', headers: { Cookie: adminCookie } }
  );
  assert(adminStats.status === 200, '71. Admin retrieved payment stats');
  assert(adminStats.data.data.stats.totalRevenue > 0, '72. Stats totalRevenue is greater than 0');
  assert(adminStats.data.data.stats.paidTransactions >= 1, '73. Stats paidTransactions is greater than or equal to 1');

  // Admin filter by status
  const filterPaid = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments?status=paid', method: 'GET', headers: { Cookie: adminCookie } }
  );
  assert(filterPaid.status === 200, '74. Admin filtered payments by status=paid');
  assert(filterPaid.data.data.payments.every(p => p.status === 'paid'), '75. All filtered payments have status "paid"');

  // Admin filter by paymentMethod
  const filterCash = await request(
    { hostname: '127.0.0.1', port: 5000, path: '/api/payments?paymentMethod=cash', method: 'GET', headers: { Cookie: adminCookie } }
  );
  assert(filterCash.status === 200, '76. Admin filtered payments by paymentMethod=cash');
  assert(filterCash.data.data.payments.every(p => p.paymentMethod === 'cash'), '77. All filtered payments have method "cash"');

  // Admin update payment notes
  const updateNotes = await request(
    { hostname: '127.0.0.1', port: 5000, path: `/api/payments/${manualPaymentId}/notes`, method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: adminCookie } },
    { notes: 'Updated notes via audit process' }
  );
  assert(updateNotes.status === 200, '78. Admin updated payment notes');
  assert(updateNotes.data.data.payment.notes === 'Updated notes via audit process', '79. Notes updated in payment document');

  // Member trying to update notes -> 403
  const memberTryUpdateNotes = await request(
    { hostname: '127.0.0.1', port: 5000, path: `/api/payments/${manualPaymentId}/notes`, method: 'PATCH', headers: { 'Content-Type': 'application/json', Cookie: freshMemberCookie } },
    { notes: 'Hacker note' }
  );
  assert(memberTryUpdateNotes.status === 403, '80. Member denied updating payment notes (HTTP 403)');

  // Reference Integrity: Attempting to delete a member who has payments must fail with 409 Conflict
  const tryDeleteMember = await request(
    { hostname: '127.0.0.1', port: 5000, path: `/api/members/${targetMember._id}`, method: 'DELETE', headers: { Cookie: adminCookie } }
  );
  assert(tryDeleteMember.status === 409, '81. Deleting member with payment history rejected with HTTP 409 Conflict');
  assert(tryDeleteMember.data.message.includes('payment records'), '82. Conflict message clearly references payment records');

  console.log('\n==================================================');
  console.log(`🎉 ALL ${passedCount}/${totalCount} PHASE 8 HARDENED TESTS PASSED SUCCESSFULLY!`);
  console.log('==================================================\n');
  try { await phase8Server.close(); } catch (e) {}
  try { await mongoose.connection.close(); } catch (e) {}
}

runTests().catch((err) => {
  console.error('\n❌ Test Suite Aborted with Error:', err);
  process.exit(1);
});