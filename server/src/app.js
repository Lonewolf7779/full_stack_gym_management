const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const routes = require('./routes');
const notFoundHandler = require('./middleware/notFoundHandler');
const errorHandler = require('./middleware/errorHandler');
const { errorResponse } = require('./utils/apiResponse');

const app = express();

// Trust single upstream reverse proxy hop (Azure App Service ARR load balancer)
// Prevents spoofing arbitrary X-Forwarded-For chains while accurately resolving client IP
const trustProxyHops = process.env.TRUST_PROXY_HOPS !== undefined
  ? Number(process.env.TRUST_PROXY_HOPS)
  : 1;
app.set('trust proxy', Number.isFinite(trustProxyHops) ? trustProxyHops : 1);
app.disable('x-powered-by');

const normalizeOrigin = (originStr) => {
  if (typeof originStr !== 'string') return '';
  return originStr.trim().replace(/\/+$/, '');
};

/**
 * Compute explicit allowed CORS origins dynamically per environment.
 * Production enforces an explicit allowlist; local localhost origins are permitted ONLY outside production.
 */
const getAllowedOrigins = () => {
  const isProduction = process.env.NODE_ENV === 'production';
  const configured = new Set();

  if (process.env.CLIENT_URL) {
    process.env.CLIENT_URL.split(',')
      .map(normalizeOrigin)
      .filter(Boolean)
      .forEach((o) => configured.add(o));
  }

  if (process.env.CORS_ALLOWED_ORIGINS) {
    process.env.CORS_ALLOWED_ORIGINS.split(',')
      .map(normalizeOrigin)
      .filter(Boolean)
      .forEach((o) => configured.add(o));
  }

  if (!isProduction) {
    configured.add('http://localhost:5173');
    configured.add('http://localhost:3000');
    configured.add('http://127.0.0.1:5173');
    configured.add('http://127.0.0.1:3000');
  }

  return configured;
};

// Global Middleware
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

app.use(
  express.json({
    limit: '1mb',
    verify: (req, res, buf) => {
      req.rawBody = Buffer.from(buf);
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use(cookieParser());

// Strict CORS configuration (fail closed for unauthorized origins)
app.use((req, res, next) => {
  const allowedOrigins = getAllowedOrigins();
  const requestOrigin = req.headers.origin ? normalizeOrigin(req.headers.origin) : '';

  // Razorpay webhooks are server-to-server signature-authenticated requests
  const isWebhookRoute = req.path === '/api/payments/webhook';

  if (requestOrigin && !isWebhookRoute && !allowedOrigins.has(requestOrigin)) {
    return errorResponse(res, 'Cross-origin request blocked by CORS policy.', null, 403);
  }

  return cors({
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }
      const normalized = normalizeOrigin(origin);
      if (allowedOrigins.has(normalized)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  })(req, res, next);
});

/**
 * Defense-in-depth CSRF guard for cookie-authenticated state-changing endpoints
 * (Protects SameSite=None cross-origin cookies in production against cross-site HTML form submissions)
 */
app.use('/api', (req, res, next) => {
  const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
  if (safeMethods.includes(req.method)) {
    return next();
  }

  // Webhook uses cryptographic HMAC signature verification, not session cookies
  if (req.path === '/payments/webhook') {
    return next();
  }

  const allowedOrigins = getAllowedOrigins();
  const originHeader = req.headers.origin ? normalizeOrigin(req.headers.origin) : '';

  // 1. If Origin header is present, it MUST be in the explicit allowlist
  if (originHeader && !allowedOrigins.has(originHeader)) {
    return errorResponse(res, 'Forbidden cross-origin state-changing request.', null, 403);
  }

  // 2. When authenticated via browser cookie, block cross-site Sec-Fetch-Site from untrusted origins
  // and disallow simple HTML form content-types (application/x-www-form-urlencoded, text/plain, multipart/form-data)
  if (req.cookies && req.cookies.token) {
    const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (secFetchSite === 'cross-site' && (!originHeader || !allowedOrigins.has(originHeader))) {
      return errorResponse(res, 'Cross-site request blocked by CSRF protection.', null, 403);
    }

    if (process.env.NODE_ENV === 'production' && !originHeader && req.headers.referer) {
      try {
        const refOrigin = normalizeOrigin(new URL(req.headers.referer).origin);
        if (!allowedOrigins.has(refOrigin)) {
          return errorResponse(res, 'Untrusted Referer blocked by CSRF protection.', null, 403);
        }
      } catch (e) {
        return errorResponse(res, 'Malformed Referer blocked by CSRF protection.', null, 403);
      }
    }

    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (
      contentType.startsWith('application/x-www-form-urlencoded') ||
      contentType.startsWith('multipart/form-data') ||
      contentType.startsWith('text/plain')
    ) {
      return errorResponse(
        res,
        'Unsupported content type for cookie-authenticated API mutation.',
        null,
        403
      );
    }
  }

  return next();
});

// Welcome Root Route
app.get('/', (req, res) => {
  res.json({
    message: 'IronForge Gym Management System API is running.',
    healthEndpoint: '/api/health',
    version: '1.0.0',
    documentation: 'Use /api routes for application features.',
  });
});

// API Routes
app.use('/api', routes);

// 404 and Error Handling
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
