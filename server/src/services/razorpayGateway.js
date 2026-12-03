const https = require('https');
const Razorpay = require('razorpay');

const INVALID_PLACEHOLDERS = new Set([
  'rzp_test_yourkeyidhere',
  'yourkeysecrethere',
  'yourwebhooksecrethere',
  'rzp_test_ironforgegym2026test',
  'ironforgerazorpaysecret2026key',
  'ironforgewebhooksecret2026secure',
  'placeholder',
  'changeme',
]);

const METHODS_CACHE_TTL_MS = 60 * 1000;
const METHODS_TIMEOUT_MS = 3500;

let mockGatewayAdapter = null;
let cachedMethodsEntry = {
  keyId: null,
  expiresAt: 0,
  payload: null,
};

/**
 * Test-only hook for injecting mocked Razorpay SDK responses in automated test suites.
 * Strictly forbidden outside NODE_ENV === 'test'.
 */
const setMockGatewayAdapter = (adapter) => {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Mock gateway adapter can only be registered when NODE_ENV is "test".');
  }
  mockGatewayAdapter = adapter;
  cachedMethodsEntry = { keyId: null, expiresAt: 0, payload: null };
};

const clearMockGatewayAdapter = () => {
  mockGatewayAdapter = null;
  cachedMethodsEntry = { keyId: null, expiresAt: 0, payload: null };
};

const isPlaceholderOrEmpty = (value) => {
  if (typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (INVALID_PLACEHOLDERS.has(trimmed.toLowerCase())) return true;
  if (trimmed.toLowerCase().includes('placeholder')) return true;
  return false;
};

/**
 * Validate and return Razorpay API credentials without ever logging or exposing secrets.
 * Fails closed when absent or invalid.
 */
const getValidatedGatewayCredentials = () => {
  const keyId = typeof process.env.RAZORPAY_KEY_ID === 'string' ? process.env.RAZORPAY_KEY_ID.trim() : '';
  const keySecret = typeof process.env.RAZORPAY_KEY_SECRET === 'string' ? process.env.RAZORPAY_KEY_SECRET.trim() : '';

  if (
    isPlaceholderOrEmpty(keyId) ||
    !/^rzp_(test|live)_[A-Za-z0-9]{6,64}$/.test(keyId) ||
    isPlaceholderOrEmpty(keySecret) ||
    keySecret.length < 8
  ) {
    const configErr = new Error('Payment gateway is not configured.');
    configErr.code = 'GATEWAY_CONFIG_INVALID';
    configErr.statusCode = 503;
    throw configErr;
  }

  return { keyId, keySecret };
};

/**
 * Validate and return public Razorpay Key ID (still requires complete gateway credential pair to fail closed).
 */
const getValidatedPublicKeyId = () => {
  const { keyId } = getValidatedGatewayCredentials();
  return keyId;
};

/**
 * Validate and return Razorpay Webhook Secret. Fails closed when absent or invalid.
 */
const getValidatedWebhookSecret = () => {
  const webhookSecret =
    typeof process.env.RAZORPAY_WEBHOOK_SECRET === 'string'
      ? process.env.RAZORPAY_WEBHOOK_SECRET.trim()
      : '';

  if (isPlaceholderOrEmpty(webhookSecret) || webhookSecret.length < 8) {
    const configErr = new Error('Payment webhook verification is not configured.');
    configErr.code = 'WEBHOOK_CONFIG_INVALID';
    configErr.statusCode = 503;
    throw configErr;
  }

  return webhookSecret;
};

/**
 * Sanitize gateway SDK errors so credentials, headers, or internal stack details are never leaked.
 */
const sanitizeGatewayError = (err, fallbackMessage = 'Payment gateway communication error.') => {
  const safeStatusCode =
    typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : null;
  const safeReason =
    typeof err?.error?.code === 'string'
      ? err.error.code
      : typeof err?.code === 'string'
      ? err.code
      : 'GATEWAY_ERROR';

  const sanitized = new Error(fallbackMessage);
  sanitized.code = safeReason;
  sanitized.gatewayStatusCode = safeStatusCode;
  return sanitized;
};

/**
 * Obtain active gateway client (isolated mock in NODE_ENV=test when registered, otherwise official Razorpay SDK).
 */
const getGatewayClient = () => {
  const { keyId, keySecret } = getValidatedGatewayCredentials();

  if (process.env.NODE_ENV === 'test' && mockGatewayAdapter) {
    return mockGatewayAdapter;
  }

  return new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });
};

/**
 * Create an authoritative order on Razorpay Orders API. Never synthesizes fallback orders.
 */
const createRazorpayGatewayOrder = async ({ amountInPaise, currency = 'INR', receipt, notes = {} }) => {
  if (!Number.isInteger(amountInPaise) || amountInPaise <= 0) {
    const err = new Error('Order amount in paise must be a positive integer.');
    err.statusCode = 400;
    throw err;
  }

  const client = getGatewayClient();

  let order;
  try {
    order = await client.orders.create({
      amount: amountInPaise,
      currency,
      receipt: String(receipt || '').substring(0, 40),
      notes,
    });
  } catch (err) {
    const safeErr = sanitizeGatewayError(err, 'Unable to create order with payment gateway.');
    safeErr.statusCode = 502;
    throw safeErr;
  }

  if (
    !order ||
    typeof order.id !== 'string' ||
    !order.id.trim() ||
    Number(order.amount) !== amountInPaise ||
    String(order.currency || '').toUpperCase() !== String(currency).toUpperCase()
  ) {
    const invalidOrderErr = new Error('Payment gateway returned an invalid order response.');
    invalidOrderErr.code = 'INVALID_GATEWAY_ORDER';
    invalidOrderErr.statusCode = 502;
    throw invalidOrderErr;
  }

  return {
    id: order.id.trim(),
    amount: Number(order.amount),
    currency: String(order.currency).toUpperCase(),
    receipt: order.receipt || receipt,
    status: order.status || 'created',
  };
};

/**
 * Independently retrieve a payment entity from Razorpay Payments API.
 */
const fetchRazorpayGatewayPayment = async (paymentId) => {
  if (typeof paymentId !== 'string' || !paymentId.trim()) {
    const err = new Error('Valid Razorpay payment ID is required.');
    err.statusCode = 400;
    throw err;
  }

  const client = getGatewayClient();

  try {
    const payment = await client.payments.fetch(paymentId.trim(), { 'expand[]': 'card' });
    if (!payment || typeof payment.id !== 'string') {
      const invalidErr = new Error('Invalid payment record returned by gateway.');
      invalidErr.statusCode = 502;
      throw invalidErr;
    }
    return payment;
  } catch (err) {
    if (err.statusCode === 400 || err.gatewayStatusCode === 400 || err.statusCode === 404) {
      const notFoundErr = sanitizeGatewayError(err, 'Unable to verify payment ID with gateway.');
      notFoundErr.statusCode = 400;
      throw notFoundErr;
    }
    const safeErr = sanitizeGatewayError(err, 'Unable to retrieve payment details from gateway.');
    safeErr.statusCode = 502;
    throw safeErr;
  }
};

/**
 * Retrieve all payment attempts recorded against an authoritative Razorpay Order ID.
 * Used for secure server-side reconciliation when checkout closes before client callback or webhook is delayed.
 */
const fetchRazorpayOrderPayments = async (orderId) => {
  if (typeof orderId !== 'string' || !orderId.trim()) {
    const err = new Error('Valid Razorpay order ID is required.');
    err.statusCode = 400;
    throw err;
  }

  const client = getGatewayClient();

  if (!client.orders || typeof client.orders.fetchPayments !== 'function') {
    return [];
  }

  try {
    const response = await client.orders.fetchPayments(orderId.trim());
    if (Array.isArray(response?.items)) {
      return response.items;
    }
    if (Array.isArray(response)) {
      return response;
    }
    return [];
  } catch (err) {
    if (err.statusCode === 400 || err.gatewayStatusCode === 400 || err.statusCode === 404) {
      const notFoundErr = sanitizeGatewayError(err, 'Order not found on payment gateway.');
      notFoundErr.statusCode = 404;
      throw notFoundErr;
    }
    const safeErr = sanitizeGatewayError(err, 'Unable to query order payment status from gateway.');
    safeErr.statusCode = 502;
    throw safeErr;
  }
};

/**
 * Normalize raw Razorpay `/v1/methods` capability response into sanitized UI availability flags.
 */
const normalizeMethodsPayload = (raw, verifiedByGateway = true) => {
  if (!raw || typeof raw !== 'object') {
    return {
      verifiedByGateway: false,
      methods: {
        credit_card: false,
        debit_card: false,
        upi: false,
        netbanking: false,
        wallet: false,
      },
      details: {
        upiIntent: false,
        upiQr: false,
        enabledBanksCount: null,
        enabledWallets: [],
        gatewayUnavailable: true,
      },
    };
  }

  const hasGenericCard = Boolean(raw.card);
  const creditCardEnabled = raw.credit_card !== undefined ? Boolean(raw.credit_card) : hasGenericCard;
  const debitCardEnabled = raw.debit_card !== undefined ? Boolean(raw.debit_card) : hasGenericCard;
  const upiEnabled = Boolean(raw.upi || raw.upi_intent || raw.qr);
  const upiIntentEnabled = raw.upi_intent !== undefined ? Boolean(raw.upi_intent) : Boolean(raw.upi);
  const upiQrEnabled = raw.qr !== undefined ? Boolean(raw.qr || raw.upi) : Boolean(raw.upi);

  let enabledBanksCount = 0;
  let netbankingEnabled = false;
  if (raw.netbanking && typeof raw.netbanking === 'object' && !Array.isArray(raw.netbanking)) {
    enabledBanksCount = Object.keys(raw.netbanking).filter((code) => Boolean(raw.netbanking[code])).length;
    netbankingEnabled = enabledBanksCount > 0;
  } else if (typeof raw.netbanking === 'boolean') {
    netbankingEnabled = raw.netbanking;
    enabledBanksCount = raw.netbanking ? 1 : 0;
  }

  let enabledWallets = [];
  let walletEnabled = false;
  if (raw.wallet && typeof raw.wallet === 'object' && !Array.isArray(raw.wallet)) {
    enabledWallets = Object.keys(raw.wallet).filter((w) => Boolean(raw.wallet[w]));
    walletEnabled = enabledWallets.length > 0;
  } else if (Array.isArray(raw.wallet)) {
    enabledWallets = raw.wallet.filter((w) => typeof w === 'string' && w.trim());
    walletEnabled = enabledWallets.length > 0;
  } else if (typeof raw.wallet === 'boolean') {
    walletEnabled = raw.wallet;
  }

  return {
    verifiedByGateway,
    methods: {
      credit_card: creditCardEnabled,
      debit_card: debitCardEnabled,
      upi: upiEnabled,
      netbanking: netbankingEnabled,
      wallet: walletEnabled,
    },
    details: {
      upiIntent: upiIntentEnabled,
      upiQr: upiQrEnabled,
      enabledBanksCount,
      enabledWallets,
    },
  };
};

/**
 * Fetch public merchant-enabled checkout instruments from Razorpay `/v1/methods?key_id=<publicKey>`
 * without ever transmitting or exposing secrets. Uses mock adapter in NODE_ENV === 'test'.
 */
const fetchPublicMethodsFromRazorpay = (keyId) =>
  new Promise((resolve, reject) => {
    const url = `https://api.razorpay.com/v1/methods?key_id=${encodeURIComponent(keyId)}`;
    const req = https.get(
      url,
      {
        headers: {
          Accept: 'application/json',
        },
        timeout: METHODS_TIMEOUT_MS,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          if (body.length < 256 * 1024) {
            body += chunk;
          }
        });
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(body));
            } catch (parseErr) {
              reject(new Error('Malformed methods metadata from gateway.'));
            }
          } else {
            reject(new Error(`Gateway methods endpoint returned HTTP ${res.statusCode}`));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Gateway methods lookup timed out.'));
    });
    req.on('error', reject);
  });

const fetchMerchantPaymentCapabilities = async () => {
  const keyId = getValidatedPublicKeyId();
  const mode = keyId.startsWith('rzp_live_') ? 'live' : 'test';

  if (process.env.NODE_ENV === 'test') {
    if (mockGatewayAdapter && typeof mockGatewayAdapter.fetchMethods === 'function') {
      const mockedRaw = await mockGatewayAdapter.fetchMethods(keyId);
      return {
        mode,
        ...normalizeMethodsPayload(mockedRaw, true),
      };
    }
    return {
      mode,
      verifiedByGateway: true,
      methods: {
        credit_card: true,
        debit_card: true,
        upi: true,
        netbanking: true,
        wallet: true,
      },
      details: {
        upiIntent: true,
        upiQr: true,
        enabledBanksCount: 45,
        enabledWallets: ['mobikwik', 'airtelmoney', 'freecharge', 'jiomoney'],
      },
    };
  }

  const now = Date.now();
  if (
    cachedMethodsEntry.keyId === keyId &&
    cachedMethodsEntry.payload &&
    cachedMethodsEntry.expiresAt > now
  ) {
    return cachedMethodsEntry.payload;
  }

  try {
    const rawMethods = await fetchPublicMethodsFromRazorpay(keyId);
    const normalized = {
      mode,
      ...normalizeMethodsPayload(rawMethods, true),
    };
    cachedMethodsEntry = {
      keyId,
      expiresAt: now + METHODS_CACHE_TTL_MS,
      payload: normalized,
    };
    return normalized;
  } catch (err) {
    // Graceful non-blocking degradation: allow Standard Checkout to load its own methods while signaling unverified status
    return {
      mode,
      ...normalizeMethodsPayload(null, false),
    };
  }
};

module.exports = {
  getValidatedGatewayCredentials,
  getValidatedPublicKeyId,
  getValidatedWebhookSecret,
  createRazorpayGatewayOrder,
  fetchRazorpayGatewayPayment,
  fetchRazorpayOrderPayments,
  fetchMerchantPaymentCapabilities,
  normalizeMethodsPayload,
  sanitizeGatewayError,
  setMockGatewayAdapter,
  clearMockGatewayAdapter,
};
