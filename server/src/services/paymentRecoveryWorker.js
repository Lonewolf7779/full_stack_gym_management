const os = require('os');
const Payment = require('../models/Payment');
const RecoveryLock = require('../models/RecoveryLock');
const {
  getValidatedGatewayCredentials,
  fetchRazorpayOrderPayments,
  fetchRazorpayGatewayPayment,
  sanitizeGatewayError,
} = require('../services/razorpayGateway');
const {
  validateAuthoritativeGatewayPayment,
  confirmAndFulfillGatewayPayment,
  ensurePaymentFulfilled,
} = require('../controllers/paymentController');

const DEFAULTS = {
  intervalMs: 60 * 1000, // poll interval
  batchSize: 25, // bounded batch size
  maxAgeMs: 5 * 60 * 1000, // only recover orders older than this
  gatewayTimeoutMs: 5000, // gateway request timeout
  lockTtlMs: 3 * 60 * 1000, // distributed lock TTL
  heartbeatIntervalMs: 30 * 1000, // lock heartbeat interval
  maxRetries: 3, // retry backoff count
  backoffBaseMs: 1000, // base retry backoff
};

const log = (message, meta = {}) => {
  // Sanitized operational logging: never log gateway secrets or raw payloads.
  const safe = { ...meta };
  if (safe.orderId) safe.orderId = String(safe.orderId).slice(0, 40);
  if (safe.paymentId) safe.paymentId = String(safe.paymentId).slice(0, 40);
  console.log(`[paymentRecoveryWorker] ${message}`, JSON.stringify(safe));
};

class PaymentRecoveryWorker {
  constructor(options = {}) {
    this.intervalMs = options.intervalMs ?? DEFAULTS.intervalMs;
    this.batchSize = options.batchSize ?? DEFAULTS.batchSize;
    this.maxAgeMs = options.maxAgeMs ?? DEFAULTS.maxAgeMs;
    this.gatewayTimeoutMs = options.gatewayTimeoutMs ?? DEFAULTS.gatewayTimeoutMs;
    this.lockTtlMs = options.lockTtlMs ?? DEFAULTS.lockTtlMs;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULTS.heartbeatIntervalMs;
    this.maxRetries = options.maxRetries ?? DEFAULTS.maxRetries;
    this.backoffBaseMs = options.backoffBaseMs ?? DEFAULTS.backoffBaseMs;

    this.instanceId = `${os.hostname()}:${process.pid}:${Math.random().toString(36).slice(2, 8)}`;
    this.timer = null;
    this.heartbeatTimer = null;
    this.stopped = true;
    this.stopRequested = false;
    this.lockId = null;
    this.running = false;
  }

  isRunning() {
    return !this.stopped;
  }

  async validateConfig() {
    // Delegate to central credential validator so placeholders and missing secrets fail predictably
    getValidatedGatewayCredentials();
  }

  async acquireLock() {
    const now = new Date();
    const lockedUntil = new Date(now.getTime() + this.lockTtlMs);
    try {
      const lock = await RecoveryLock.findOneAndUpdate(
        {
          name: 'payment-recovery',
          $or: [{ lockedUntil: { $lte: now } }, { lockedBy: this.instanceId }],
        },
        {
          $set: {
            lockedBy: this.instanceId,
            lockedUntil,
            heartbeatAt: now,
          },
        },
        { upsert: true, new: true }
      );
      if (!lock) return false;
      this.lockId = lock._id;
      return true;
    } catch (err) {
      // E11000 occurs when another active worker owns the unexpired singleton lock document
      if (err && err.code === 11000) {
        this.lockId = null;
        return false;
      }
      throw err;
    }
  }

  async refreshLock() {
    if (!this.lockId) return false;
    const now = new Date();
    const lockedUntil = new Date(now.getTime() + this.lockTtlMs);
    const updated = await RecoveryLock.findOneAndUpdate(
      { _id: this.lockId, lockedBy: this.instanceId, lockedUntil: { $gt: now } },
      { $set: { lockedUntil, heartbeatAt: now } },
      { new: true }
    );
    if (!updated) {
      this.lockId = null;
      return false;
    }
    return true;
  }

  async verifyOrAcquireLock() {
    if (this.lockId) {
      const refreshed = await this.refreshLock();
      if (refreshed) return true;
    }
    return this.acquireLock();
  }

  async releaseLock() {
    const currentLockId = this.lockId;
    this.lockId = null;
    if (!currentLockId) return;
    await RecoveryLock.findOneAndUpdate(
      { _id: currentLockId, lockedBy: this.instanceId },
      { $set: { lockedUntil: new Date(0), heartbeatAt: new Date() } }
    );
  }

  async sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async backoff(attempt) {
    const delay = Math.min(this.backoffBaseMs * Math.pow(2, attempt), 30000);
    await this.sleep(delay);
  }

  async recoverPayment(payment) {
    // Fast-path: already verified as paid on gateway, only membership fulfillment was interrupted/expired
    if (
      payment.status === 'paid' &&
      payment.fulfillmentStatus !== 'fulfilled' &&
      payment.metadata?.gatewayVerified === true
    ) {
      try {
        await ensurePaymentFulfilled(payment);
        return { fulfilled: true, paymentId: payment.razorpayPaymentId || null };
      } catch (err) {
        log('direct fulfillment recovery failed', {
          orderId: payment.razorpayOrderId,
          reason: err.message,
        });
        return { error: err.message };
      }
    }

    const orderId = payment.razorpayOrderId;
    if (!orderId) return { skipped: true, reason: 'no gateway order id' };

    // Fetch all payment attempts recorded against the authoritative order (with retry backoff on transient errors)
    let orderPayments = null;
    let lastOrderErr = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        orderPayments = await fetchRazorpayOrderPayments(orderId);
        lastOrderErr = null;
        break;
      } catch (err) {
        lastOrderErr = err;
        if (err.statusCode === 400 || err.statusCode === 404) break;
        if (attempt < this.maxRetries) await this.backoff(attempt);
      }
    }

    if (lastOrderErr) {
      const safe = sanitizeGatewayError(lastOrderErr);
      log('order payments lookup failed', { orderId, code: safe.code });
      return { error: safe.message };
    }

    if (!Array.isArray(orderPayments) || orderPayments.length === 0) {
      return { skipped: true, reason: 'no gateway payment attempts' };
    }

    // Find a captured, non-refunded attempt.
    const captured = orderPayments.find(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        String(item.status || '').toLowerCase() === 'captured' &&
        item.captured !== false &&
        Number(item.amount_refunded || 0) === 0
    );
    if (!captured) {
      return { skipped: true, reason: 'no captured gateway payment' };
    }

    // Independently fetch the full gateway payment record for authoritative validation.
    let gatewayPayment = null;
    let lastErr = null;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        gatewayPayment = await fetchRazorpayGatewayPayment(captured.id);
        break;
      } catch (err) {
        lastErr = err;
        if (err.statusCode === 400 || err.statusCode === 404) break;
        if (attempt < this.maxRetries) await this.backoff(attempt);
      }
    }
    if (!gatewayPayment) {
      const safe = sanitizeGatewayError(lastErr);
      log('gateway payment fetch failed', { orderId, paymentId: captured.id, code: safe.code });
      return { error: safe.message };
    }

    // Authoritative validation: amount, currency, order, capture status, no refunds.
    try {
      validateAuthoritativeGatewayPayment({
        gatewayPayment,
        localPayment: payment,
        expectedOrderId: orderId,
        expectedPaymentId: captured.id,
      });
    } catch (err) {
      log('gateway validation rejected', { orderId, paymentId: captured.id, reason: err.message });
      return { rejected: true, reason: err.message };
    }

    // Confirm + fulfill idempotently (reuses existing idempotent fulfillment logic).
    try {
      await confirmAndFulfillGatewayPayment({
        localPayment: payment,
        gatewayPayment,
        sourceNote: 'Recovered by payment recovery worker',
      });
      return { fulfilled: true, paymentId: captured.id };
    } catch (err) {
      log('fulfillment failed', { orderId, paymentId: captured.id, reason: err.message });
      return { error: err.message };
    }
  }

  async runCycle(options = {}) {
    const requireLock = Boolean(options.requireLock);
    if (this.running) return { skipped: true, reason: 'already_running' };
    this.running = true;

    const started = new Date();
    const cutoff = new Date(started.getTime() - this.maxAgeMs);
    let processed = 0;
    let fulfilled = 0;
    const errors = [];

    try {
      if (requireLock) {
        const ownsLock = await this.verifyOrAcquireLock();
        if (!ownsLock) {
          log('cycle skipped; distributed lock owned by another active worker');
          return { skipped: true, reason: 'lock_not_held' };
        }
      }

      const unresolved = await Payment.find({
        status: { $in: ['pending', 'cancelled', 'paid'] },
        fulfillmentStatus: { $ne: 'fulfilled' },
        createdAt: { $lte: cutoff },
      })
        .sort({ createdAt: 1 })
        .limit(this.batchSize)
        .lean();

      for (const payment of unresolved) {
        if (this.stopRequested) {
          break;
        }
        processed++;
        const result = await this.recoverPayment(payment);
        if (result.fulfilled) fulfilled++;
        else if (result.error) errors.push({ id: String(payment._id), error: result.error });
      }

      log('cycle complete', {
        processed,
        fulfilled,
        errors: errors.length,
        durationMs: new Date() - started,
      });
      return { processed, fulfilled, errors };
    } finally {
      this.running = false;
    }
  }

  scheduleNext() {
    if (this.timer) clearTimeout(this.timer);
    if (this.stopped) return;
    this.timer = setTimeout(async () => {
      try {
        await this.runCycle({ requireLock: true });
      } catch (err) {
        log('cycle error', { reason: err.message });
      } finally {
        this.scheduleNext();
      }
    }, this.intervalMs);
    this.timer.unref?.();
  }

  startHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(async () => {
      if (this.stopped) return;
      try {
        await this.refreshLock();
      } catch (e) {
        // Non-fatal; next scheduled cycle will re-verify lock ownership
      }
    }, this.heartbeatIntervalMs);
    this.heartbeatTimer.unref?.();
  }

  stopHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }

  async start() {
    if (!this.stopped) return this;
    await this.validateConfig();
    this.stopped = false;
    this.stopRequested = false;

    const acquired = await this.acquireLock();
    this.startHeartbeat();

    if (acquired) {
      try {
        await this.runCycle({ requireLock: true });
      } catch (err) {
        log('initial cycle error', { reason: err.message });
      }
    } else {
      log('lock currently held by peer; standing by to take over if peer lock expires', {
        instanceId: this.instanceId,
      });
    }

    this.scheduleNext();
    log('started', { instanceId: this.instanceId, intervalMs: this.intervalMs, leader: acquired });
    return this;
  }

  async stop() {
    this.stopRequested = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.stopHeartbeat();

    // Wait briefly if an in-flight cycle step is finishing before releasing the distributed lock
    const waitDeadline = Date.now() + 3000;
    while (this.running && Date.now() < waitDeadline) {
      await this.sleep(25);
    }

    if (this.lockId) {
      await this.releaseLock();
    }

    if (!this.stopped) {
      this.stopped = true;
      log('stopped', { instanceId: this.instanceId });
    }
  }
}

const worker = new PaymentRecoveryWorker();

module.exports = { PaymentRecoveryWorker, worker, DEFAULTS };
