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

let mockGatewayAdapter = null;

/**
 * Test-only hook for injecting mocked Razorpay SDK responses in automated test suites.
 * Strictly forbidden outside NODE_ENV === 'test'.
 */
const setMockGatewayAdapter = (adapter) => {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Mock gateway adapter can only be registered when NODE_ENV is "test".');
  }
  mockGatewayAdapter = adapter;
};

const clearMockGatewayAdapter = () => {
  mockGatewayAdapter = null;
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

module.exports = {
  getValidatedGatewayCredentials,
  getValidatedPublicKeyId,
  getValidatedWebhookSecret,
  createRazorpayGatewayOrder,
  fetchRazorpayGatewayPayment,
  sanitizeGatewayError,
  setMockGatewayAdapter,
  clearMockGatewayAdapter,
};
