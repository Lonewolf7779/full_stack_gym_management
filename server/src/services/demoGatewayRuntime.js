const crypto = require('crypto');
const Payment = require('../models/Payment');
const Member = require('../models/Member');
const { errorResponse, successResponse } = require('../utils/apiResponse');
const {
  setMockGatewayAdapter,
  getValidatedGatewayCredentials,
} = require('./razorpayGateway');

const LOOPBACK_DEMO_URI_REGEX =
  /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/[A-Za-z0-9_-]*(demo|test)[A-Za-z0-9_-]*(\?.*)?$/i;

const VALID_DEMO_INSTRUMENTS = new Set([
  'credit_card',
  'debit_card',
  'upi',
  'netbanking',
  'wallet',
]);

let demoOrders = new Map();
let demoPayments = new Map();
let demoSeq = 1;
let demoInitialized = false;

const makeBase62Id = (prefix, seed) => {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const digest = crypto.createHash('sha256').update(`${seed}:${Date.now()}:${demoSeq++}`).digest();
  let suffix = 'D';
  for (let i = 1; i < 14; i++) {
    suffix += alphabet[digest[i] % alphabet.length];
  }
  return `${prefix}_${suffix}`;
};

/**
 * Enforce strict multi-factor lockout preventing demonstration mode from ever activating
 * in production, against remote/Atlas databases, or with live Razorpay keys.
 */
const assertNoIllegalDemoEnv = () => {
  if (process.env.DEMO_PAYMENT_MODE !== 'true') {
    return false;
  }

  const nodeEnv = String(process.env.NODE_ENV || '').trim();
  const mongoUri = String(process.env.MONGODB_URI || '').trim();
  const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();

  if (nodeEnv !== 'test') {
    const err = new Error(
      'SECURITY_VIOLATION: DEMO_PAYMENT_MODE requires NODE_ENV=test and is strictly forbidden in production or non-isolated environments.'
    );
    err.code = 'DEMO_MODE_FORBIDDEN';
    err.statusCode = 403;
    throw err;
  }

  if (!LOOPBACK_DEMO_URI_REGEX.test(mongoUri)) {
    const err = new Error(
      'SECURITY_VIOLATION: DEMO_PAYMENT_MODE requires an isolated localhost/127.0.0.1 MongoDB URI with a demo/test database name.'
    );
    err.code = 'DEMO_MODE_FORBIDDEN';
    err.statusCode = 403;
    throw err;
  }

  if (keyId.startsWith('rzp_live_')) {
    const err = new Error(
      'SECURITY_VIOLATION: DEMO_PAYMENT_MODE cannot be combined with a live Razorpay key.'
    );
    err.code = 'DEMO_MODE_FORBIDDEN';
    err.statusCode = 403;
    throw err;
  }

  return true;
};

const isIsolatedLocalDemoMode = () => {
  try {
    return Boolean(demoInitialized && assertNoIllegalDemoEnv());
  } catch (e) {
    return false;
  }
};

/**
 * Register the in-memory mocked Razorpay gateway adapter for isolated local presentations.
 * Performs ZERO external network requests.
 */
const initializeIsolatedDemoGateway = () => {
  const allowed = assertNoIllegalDemoEnv();
  if (!allowed) {
    throw new Error('DEMO_PAYMENT_MODE=true is required to initialize the isolated demo gateway.');
  }

  demoOrders = new Map();
  demoPayments = new Map();

  setMockGatewayAdapter({
    fetchMethods: async () => ({
      card: true,
      credit_card: true,
      debit_card: true,
      upi: true,
      upi_intent: true,
      qr: true,
      netbanking: {
        SBIN: 'State Bank of India',
        HDFC: 'HDFC Bank',
        ICIC: 'ICICI Bank',
        AXIS: 'Axis Bank',
        BARB: 'Bank of Baroda',
      },
      wallet: {
        mobikwik: true,
        airtelmoney: true,
        freecharge: true,
        jiomoney: true,
      },
    }),
    orders: {
      create: async ({ amount, currency, receipt, notes }) => {
        const id = makeBase62Id('order', receipt || 'demo_order');
        const order = {
          id,
          amount,
          currency: currency || 'INR',
          receipt,
          notes,
          status: 'created',
        };
        demoOrders.set(id, order);
        return order;
      },
      fetchPayments: async (orderId) => {
        const items = Array.from(demoPayments.values()).filter((p) => p.order_id === orderId);
        return { items };
      },
    },
    payments: {
      fetch: async (paymentId) => {
        if (!demoPayments.has(paymentId)) {
          const err = new Error('The id provided does not exist');
          err.statusCode = 400;
          err.error = { code: 'BAD_REQUEST_ERROR' };
          throw err;
        }
        return demoPayments.get(paymentId);
      },
    },
  });

  demoInitialized = true;
  return true;
};

const resetIsolatedDemoState = () => {
  demoInitialized = false;
  demoOrders.clear();
  demoPayments.clear();
};

/**
 * Build realistic mocked gateway instrument metadata for the 5 supported options.
 */
const buildSimulatedGatewayInstrument = (instrument) => {
  switch (instrument) {
    case 'credit_card':
      return {
        method: 'card',
        card: { type: 'credit', network: 'Visa', last4: '4242', issuer: 'HDFC' },
      };
    case 'debit_card':
      return {
        method: 'card',
        card: { type: 'debit', network: 'RuPay', last4: '8821', issuer: 'SBIN' },
      };
    case 'netbanking':
      return {
        method: 'netbanking',
        bank: 'HDFC',
      };
    case 'wallet':
      return {
        method: 'wallet',
        wallet: 'mobikwik',
      };
    case 'upi':
    default:
      return {
        method: 'upi',
        vpa: 'demo.athlete@okaxis',
      };
  }
};

/**
 * @route   POST /api/payments/demo-authorize
 * @desc    Isolated local demonstration payment authorization (strictly 404 outside verified local demo mode)
 * @access  Protected (Member [own] / Admin) — ONLY active when isIsolatedLocalDemoMode() === true
 */
const authorizeIsolatedDemoOrder = async (req, res) => {
  // Fail closed with 404 in production and in all normal non-demo runs
  if (!isIsolatedLocalDemoMode()) {
    return errorResponse(res, 'Resource not found', null, 404);
  }

  try {
    const { orderId, instrument } = req.body || {};
    if (typeof orderId !== 'string' || !orderId.trim()) {
      return errorResponse(res, 'Valid orderId is required for demo authorization.', null, 400);
    }

    const selectedInstrument = String(instrument || 'upi').trim().toLowerCase();
    if (!VALID_DEMO_INSTRUMENTS.has(selectedInstrument)) {
      return errorResponse(res, `Unsupported demonstration instrument '${instrument}'.`, null, 400);
    }

    const trimmedOrderId = orderId.trim();
    const localPayment = await Payment.findOne({ razorpayOrderId: trimmedOrderId });
    if (!localPayment) {
      return errorResponse(res, 'Local payment order not found.', null, 404);
    }

    if (req.user.role === 'member') {
      const member = await Member.findOne({ user: req.user._id });
      if (!member || localPayment.member.toString() !== member._id.toString()) {
        return errorResponse(res, 'Unauthorized to authorize another athlete’s order.', null, 403);
      }
    }

    if (localPayment.status !== 'pending') {
      return errorResponse(
        res,
        `Order cannot be authorized in current status '${localPayment.status}'.`,
        null,
        409
      );
    }

    const { keySecret } = getValidatedGatewayCredentials();
    const paymentId = makeBase62Id('pay', trimmedOrderId);
    const amountInPaise = Math.round(Number(localPayment.amount) * 100);
    const instrumentFields = buildSimulatedGatewayInstrument(selectedInstrument);

    const mockGatewayEntity = {
      id: paymentId,
      order_id: trimmedOrderId,
      amount: amountInPaise,
      currency: String(localPayment.currency || 'INR').toUpperCase(),
      status: 'captured',
      captured: true,
      amount_refunded: 0,
      refund_status: null,
      created_at: Math.floor(Date.now() / 1000),
      ...instrumentFields,
    };

    demoPayments.set(paymentId, mockGatewayEntity);

    const signature = crypto
      .createHmac('sha256', keySecret)
      .update(`${trimmedOrderId}|${paymentId}`)
      .digest('hex');

    return successResponse(res, 'Demonstration gateway payment captured (local sandbox).', {
      demoMode: true,
      razorpay_order_id: trimmedOrderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
      instrument: selectedInstrument,
    });
  } catch (err) {
    return errorResponse(res, 'Error authorizing demonstration payment.', null, 500);
  }
};

module.exports = {
  assertNoIllegalDemoEnv,
  isIsolatedLocalDemoMode,
  initializeIsolatedDemoGateway,
  resetIsolatedDemoState,
  authorizeIsolatedDemoOrder,
};
