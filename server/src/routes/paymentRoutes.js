const express = require('express');
const {
  getPaymentConfig,
  createRazorpayOrder,
  verifyPayment,
  getOrderStatusAndReconcile,
  cancelPendingOrder,
  rejectUnverifiedUpiConfirmation,
  handleWebhook,
  recordManualPayment,
  getMyPayments,
  getAllPayments,
  getPaymentStats,
  getPaymentById,
  updatePaymentNotes,
} = require('../controllers/paymentController');
const { protect } = require('../middleware/authMiddleware');
const { authorize } = require('../middleware/roleMiddleware');
const {
  paymentCreateOrderRateLimiter,
  paymentVerifyRateLimiter,
  paymentStatusPollRateLimiter,
} = require('../middleware/rateLimiter');
const { authorizeIsolatedDemoOrder } = require('../services/demoGatewayRuntime');

const router = express.Router();

// Public routes
// NOTE: /webhook is intentionally exempt from IP rate limiting so legitimate Razorpay webhook retries are never blocked.
router.post('/webhook', handleWebhook);
router.get('/config', getPaymentConfig);

// Protected routes (Require authenticated active session)
router.use(protect);

// Order creation & Authoritative gateway verification (protected by per-user/IP rate limiters)
router.post('/create-order', authorize('member', 'admin'), paymentCreateOrderRateLimiter, createRazorpayOrder);
router.post('/verify', authorize('member', 'admin'), paymentVerifyRateLimiter, verifyPayment);
router.post('/verify-payment', authorize('member', 'admin'), paymentVerifyRateLimiter, verifyPayment);

// Secure authenticated order status & delayed-capture / interrupted-fulfillment reconciliation
router.get('/order/:orderId/status', authorize('member', 'admin'), paymentStatusPollRateLimiter, getOrderStatusAndReconcile);
router.post('/order/:orderId/cancel', authorize('member', 'admin'), cancelPendingOrder);

// Explicitly disabled legacy unverified UPI/QR endpoint (fails closed with HTTP 410)
router.post('/confirm-upi-qr', authorize('member', 'admin'), rejectUnverifiedUpiConfirmation);

// Isolated local presentation sandbox helper (strictly returns 404 unless verified local DEMO_PAYMENT_MODE is active)
router.post('/demo-authorize', authorize('member', 'admin'), authorizeIsolatedDemoOrder);

// Member payment history
router.get('/my-payments', authorize('member'), getMyPayments);

// Admin financial management
router.post('/manual', authorize('admin'), recordManualPayment);
router.get('/', authorize('admin'), getAllPayments);
router.get('/all', authorize('admin'), getAllPayments);
router.get('/stats', authorize('admin'), getPaymentStats);
router.patch('/:id/notes', authorize('admin'), updatePaymentNotes);

// Single payment receipt lookup (Member own / Admin)
router.get('/:id', authorize('member', 'admin'), getPaymentById);

module.exports = router;
