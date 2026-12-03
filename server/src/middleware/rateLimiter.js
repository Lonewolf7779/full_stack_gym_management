const { errorResponse } = require('../utils/apiResponse');

const bucketsByNamespace = new Map();
const MAX_KEYS_PER_NAMESPACE = 10000;

/**
 * Safely extract and normalize client IP behind Azure App Service reverse proxy.
 * Azure App Service's ARR load balancer may append `:port` to IPv4 entries in X-Forwarded-For
 * (e.g., `203.0.113.10:54321`) while Express `trust proxy = 1` populates `req.ip`.
 */
const extractSafeClientIp = (req) => {
  let rawIp = req.ip || req.socket?.remoteAddress || 'unknown';
  if (typeof rawIp !== 'string' || !rawIp.trim()) {
    return 'unknown';
  }

  let cleaned = rawIp.trim();

  // Strip IPv4-mapped IPv6 prefix ::ffff:
  if (cleaned.startsWith('::ffff:')) {
    cleaned = cleaned.slice(7);
  }

  // Strip `:port` from IPv4 `a.b.c.d:port` (Common on Azure App Service Windows/Linux ARR)
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(cleaned)) {
    cleaned = cleaned.split(':')[0];
  }

  // Strip bracketed IPv6 `[addr]:port`
  const ipv6BracketMatch = cleaned.match(/^\[([^\]]+)\]:\d+$/);
  if (ipv6BracketMatch) {
    cleaned = ipv6BracketMatch[1];
  }

  return cleaned || 'unknown';
};

/**
 * Create a memory-bounded sliding-window rate limiter middleware.
 */
const createRateLimiter = ({
  namespace = 'default',
  windowMs = 60 * 1000,
  max = 30,
  maxResolver = null,
  message = 'Too many requests. Please wait before trying again.',
  keyByUser = false,
}) => {
  if (!bucketsByNamespace.has(namespace)) {
    bucketsByNamespace.set(namespace, new Map());
  }

  return (req, res, next) => {
    const store = bucketsByNamespace.get(namespace);
    const now = Date.now();
    const effectiveMax = typeof maxResolver === 'function' ? Number(maxResolver(req)) : Number(max);

    if (!Number.isFinite(effectiveMax) || effectiveMax <= 0) {
      return next();
    }

    const clientIp = extractSafeClientIp(req);
    const userId = keyByUser && req.user?._id ? String(req.user._id) : null;
    const key = userId ? `user:${userId}|ip:${clientIp}` : `ip:${clientIp}`;

    // Periodic Opportunistic Pruning to guarantee bounded memory
    if (store.size > MAX_KEYS_PER_NAMESPACE) {
      for (const [k, entry] of store.entries()) {
        if (entry.resetAt <= now) {
          store.delete(k);
        }
        if (store.size <= MAX_KEYS_PER_NAMESPACE * 0.8) {
          break;
        }
      }
    }

    let entry = store.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = {
        timestamps: [],
        resetAt: now + windowMs,
      };
      store.set(key, entry);
    }

    // Prune timestamps outside the sliding window
    const windowStart = now - windowMs;
    while (entry.timestamps.length > 0 && entry.timestamps[0] <= windowStart) {
      entry.timestamps.shift();
    }

    const remainingBefore = Math.max(0, effectiveMax - entry.timestamps.length);
    const resetSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader('RateLimit-Limit', String(effectiveMax));

    if (entry.timestamps.length >= effectiveMax) {
      const oldestInWindow = entry.timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
      res.setHeader('RateLimit-Remaining', '0');
      res.setHeader('RateLimit-Reset', String(retryAfterSec));
      res.setHeader('Retry-After', String(retryAfterSec));
      return errorResponse(res, message, null, 429);
    }

    entry.timestamps.push(now);
    entry.resetAt = entry.timestamps[0] + windowMs;

    res.setHeader('RateLimit-Remaining', String(Math.max(0, remainingBefore - 1)));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    return next();
  };
};

/**
 * Reset rate limiter buckets (used in isolated automated tests).
 */
const resetAllRateLimiters = (namespace = null) => {
  if (namespace) {
    const store = bucketsByNamespace.get(namespace);
    if (store) store.clear();
    return;
  }
  for (const store of bucketsByNamespace.values()) {
    store.clear();
  }
};

// Pre-configured domain rate limiters (configurable via env overrides if needed)
const authLoginRateLimiter = createRateLimiter({
  namespace: 'auth_login',
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxResolver: () => Number(process.env.RATE_LIMIT_AUTH_LOGIN_MAX) || 20,
  message: 'Too many login attempts from this address. Please wait before trying again.',
});

const authRegisterRateLimiter = createRateLimiter({
  namespace: 'auth_register',
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxResolver: () => Number(process.env.RATE_LIMIT_AUTH_REGISTER_MAX) || 15,
  message: 'Too many account registration attempts. Please try again later.',
});

const paymentCreateOrderRateLimiter = createRateLimiter({
  namespace: 'payment_create_order',
  windowMs: 10 * 60 * 1000, // 10 minutes
  maxResolver: () => Number(process.env.RATE_LIMIT_CREATE_ORDER_MAX) || 20,
  keyByUser: true,
  message: 'Too many payment order requests. Please complete or wait before starting another checkout.',
});

const paymentVerifyRateLimiter = createRateLimiter({
  namespace: 'payment_verify',
  windowMs: 10 * 60 * 1000, // 10 minutes
  maxResolver: () => Number(process.env.RATE_LIMIT_VERIFY_PAYMENT_MAX) || 30,
  keyByUser: true,
  message: 'Too many payment verification attempts. Please wait momentarily before retrying.',
});

const paymentStatusPollRateLimiter = createRateLimiter({
  namespace: 'payment_status_poll',
  windowMs: 5 * 60 * 1000, // 5 minutes
  maxResolver: () => Number(process.env.RATE_LIMIT_PAYMENT_STATUS_MAX) || 45,
  keyByUser: true,
  message: 'Payment status polling limit reached. Please wait a few seconds before checking again.',
});

module.exports = {
  extractSafeClientIp,
  createRateLimiter,
  resetAllRateLimiters,
  authLoginRateLimiter,
  authRegisterRateLimiter,
  paymentCreateOrderRateLimiter,
  paymentVerifyRateLimiter,
  paymentStatusPollRateLimiter,
};
