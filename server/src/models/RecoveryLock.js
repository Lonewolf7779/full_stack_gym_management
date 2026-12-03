const mongoose = require('mongoose');

/**
 * Singleton advisory lock used by the payment recovery worker to guarantee that
 * only one recovery worker execution is active at a time, including across
 * multiple server instances. Acquired via atomic findOneAndUpdate on the
 * lockedUntil timestamp; released by clearing lockedUntil (or by expiry).
 *
 * NOTE: Deliberately uses a standard non-TTL index on `lockedUntil` rather than
 * a TTL `expireAfterSeconds: 0` index so MongoDB's background TTL monitor never
 * deletes the singleton lock document mid-heartbeat or mid-release.
 */
const recoveryLockSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, default: 'payment-recovery' },
    lockedBy: { type: String, required: true }, // hostname:pid:instanceId
    lockedUntil: { type: Date, required: true },
    heartbeatAt: { type: Date, default: null },
  },
  { timestamps: true }
);

recoveryLockSchema.index({ lockedUntil: 1 });

module.exports = mongoose.model('RecoveryLock', recoveryLockSchema);
