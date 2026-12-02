const crypto = require('crypto');
const mongoose = require('mongoose');
const Payment = require('../models/Payment');
const WebhookEvent = require('../models/WebhookEvent');
const Member = require('../models/Member');
const MembershipPlan = require('../models/MembershipPlan');
const User = require('../models/User');
const { createNotification } = require('../utils/notificationHelper');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const {
  getValidatedGatewayCredentials,
  getValidatedPublicKeyId,
  getValidatedWebhookSecret,
  createRazorpayGatewayOrder,
  fetchRazorpayGatewayPayment,
} = require('../services/razorpayGateway');

const HEX_SHA256_REGEX = /^[0-9a-f]{64}$/i;
const LEASE_DURATION_MS = 30 * 1000;

// Test-only fulfillment failure injection hook (strictly inert outside NODE_ENV === 'test')
let fulfillmentTestHook = null;
const setFulfillmentTestHook = (fn) => {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Fulfillment test hook can only be registered in NODE_ENV=test.');
  }
  fulfillmentTestHook = typeof fn === 'function' ? fn : null;
};

// Cached topology check for MongoDB multi-document transaction support
let cachedTransactionSupport = null;
const checkMongoTransactionSupport = async () => {
  if (cachedTransactionSupport !== null) {
    return cachedTransactionSupport;
  }
  try {
    if (!mongoose.connection || mongoose.connection.readyState !== 1) {
      return false;
    }
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    cachedTransactionSupport = Boolean(hello && (hello.setName || hello.msg === 'isdbgrid'));
    return cachedTransactionSupport;
  } catch (err) {
    cachedTransactionSupport = false;
    return false;
  }
};

/**
 * Timing-safe verification of 64-char hex HMAC-SHA256 digests
 */
const verifyHexHmacSha256 = (payloadBufferOrString, secret, candidateHexSignature) => {
  if (typeof candidateHexSignature !== 'string' || !HEX_SHA256_REGEX.test(candidateHexSignature.trim())) {
    return false;
  }
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(payloadBufferOrString)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const candidateBuf = Buffer.from(candidateHexSignature.trim(), 'hex');

  if (expectedBuf.length !== candidateBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, candidateBuf);
};

/**
 * Derive authoritative local paymentMethod enum strictly from Razorpay gateway payment entity.
 * Never trusts client-supplied payment method claims.
 */
const deriveGatewayPaymentMethod = (gatewayPayment) => {
  const rawMethod = String(gatewayPayment?.method || '').toLowerCase();
  if (rawMethod === 'card') {
    const cardType = String(gatewayPayment?.card?.type || '').toLowerCase();
    if (cardType === 'credit') return 'credit_card';
    if (cardType === 'debit') return 'debit_card';
    return 'card';
  }
  if (rawMethod === 'upi') return 'upi';
  if (rawMethod === 'netbanking') return 'netbanking';
  if (rawMethod === 'wallet') return 'wallet';
  if (rawMethod === 'bank_transfer') return 'bank_transfer';
  return 'razorpay';
};

/**
 * Helper to generate unique receipt numbers
 */
const generateReceiptNumber = (prefix = 'REC') => {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = crypto.randomInt(1000, 10000);
  return `${prefix}-${timestamp}-${random}`;
};

/**
 * Validate an authoritative gateway payment entity against the local Payment record.
 * Throws a 400 validation error on any mismatch without mutating local Payment state.
 */
const validateAuthoritativeGatewayPayment = ({
  gatewayPayment,
  localPayment,
  expectedOrderId,
  expectedPaymentId,
}) => {
  if (!gatewayPayment || typeof gatewayPayment !== 'object') {
    const err = new Error('Gateway payment record is missing.');
    err.statusCode = 400;
    throw err;
  }

  if (gatewayPayment.id !== expectedPaymentId) {
    const err = new Error('Gateway payment ID mismatch.');
    err.statusCode = 400;
    throw err;
  }

  if (!gatewayPayment.order_id || gatewayPayment.order_id !== localPayment.razorpayOrderId || gatewayPayment.order_id !== expectedOrderId) {
    const err = new Error('Gateway payment order ID does not match authoritative order.');
    err.statusCode = 400;
    throw err;
  }

  const expectedPaise = Math.round(Number(localPayment.amount) * 100);
  const gatewayAmountPaise = Number(gatewayPayment.amount);
  if (!Number.isInteger(gatewayAmountPaise) || gatewayAmountPaise !== expectedPaise) {
    const err = new Error('Gateway payment amount does not match authoritative plan price.');
    err.statusCode = 400;
    throw err;
  }

  const expectedCurrency = String(localPayment.currency || 'INR').toUpperCase();
  const gatewayCurrency = String(gatewayPayment.currency || '').toUpperCase();
  if (gatewayCurrency !== expectedCurrency) {
    const err = new Error('Gateway payment currency mismatch.');
    err.statusCode = 400;
    throw err;
  }

  const gatewayStatus = String(gatewayPayment.status || '').toLowerCase();
  if (gatewayStatus !== 'captured' || gatewayPayment.captured === false) {
    const err = new Error(`Payment is not captured on gateway (current status: ${gatewayStatus || 'unknown'}).`);
    err.statusCode = 400;
    throw err;
  }

  if (Number(gatewayPayment.amount_refunded || 0) > 0 || gatewayPayment.refund_status) {
    const err = new Error('Refunded payments cannot activate memberships.');
    err.statusCode = 400;
    throw err;
  }
};

/**
 * Apply membership extension idempotently and atomically for a confirmed Payment.
 * Uses:
 *  1. Exclusive lease lock on Payment.fulfillmentStatus ('processing' + fulfillmentLockUntil)
 *  2. Atomic Compare-And-Swap + $addToSet on Member.appliedPaymentIds so a Payment._id can NEVER
 *     extend a Member's subscription more than once, even across crashes or concurrent retries.
 *  3. Optional MongoDB multi-document session transaction when connected to a replica set (Atlas).
 */
const ensurePaymentFulfilled = async (paymentDocOrId) => {
  const paymentId = paymentDocOrId?._id || paymentDocOrId;
  const now = new Date();
  const lockExpiry = new Date(now.getTime() + LEASE_DURATION_MS);

  // Attempt to acquire exclusive fulfillment lease
  let claimedPayment = await Payment.findOneAndUpdate(
    {
      _id: paymentId,
      status: 'paid',
      fulfillmentStatus: { $ne: 'fulfilled' },
      $or: [
        { fulfillmentStatus: { $ne: 'processing' } },
        { fulfillmentLockUntil: { $lte: now } },
        { fulfillmentLockUntil: null },
      ],
    },
    {
      $set: {
        fulfillmentStatus: 'processing',
        fulfillmentLockUntil: lockExpiry,
        fulfillmentError: null,
      },
    },
    { new: true }
  );

  // If lease was not acquired, inspect current state (either already fulfilled or actively being processed by peer)
  if (!claimedPayment) {
    for (let attempt = 0; attempt < 15; attempt++) {
      const current = await Payment.findById(paymentId);
      if (!current) {
        throw new Error('Payment record disappeared during fulfillment check.');
      }
      if (current.fulfillmentStatus === 'fulfilled') {
        const currentMember = await Member.findById(current.member).populate('membershipPlan');
        return { payment: current, member: currentMember, alreadyFulfilled: true };
      }
      if (current.fulfillmentStatus === 'failed') {
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }

    // Re-attempt lease acquisition once if peer failed or released lock
    const retryNow = new Date();
    claimedPayment = await Payment.findOneAndUpdate(
      {
        _id: paymentId,
        status: 'paid',
        fulfillmentStatus: { $ne: 'fulfilled' },
        $or: [
          { fulfillmentStatus: { $ne: 'processing' } },
          { fulfillmentLockUntil: { $lte: retryNow } },
          { fulfillmentLockUntil: null },
        ],
      },
      {
        $set: {
          fulfillmentStatus: 'processing',
          fulfillmentLockUntil: new Date(retryNow.getTime() + LEASE_DURATION_MS),
          fulfillmentError: null,
        },
      },
      { new: true }
    );

    if (!claimedPayment) {
      const latest = await Payment.findById(paymentId);
      if (latest && latest.fulfillmentStatus === 'fulfilled') {
        const currentMember = await Member.findById(latest.member).populate('membershipPlan');
        return { payment: latest, member: currentMember, alreadyFulfilled: true };
      }
      const busyErr = new Error('Payment fulfillment is currently in progress. Please retry momentarily.');
      busyErr.statusCode = 409;
      throw busyErr;
    }
  }

  let updatedMember = null;
  let plan = null;
  let wasRenewal = false;
  let computedEndDate = null;

  try {
    if (process.env.NODE_ENV === 'test' && fulfillmentTestHook) {
      await fulfillmentTestHook(claimedPayment);
    }

    if (!claimedPayment.member) {
      throw new Error('Cannot fulfill membership: missing member reference on payment.');
    }

    if (claimedPayment.membershipPlan) {
      plan = await MembershipPlan.findById(claimedPayment.membershipPlan);
      if (!plan) {
        throw new Error('Associated MembershipPlan not found during fulfillment.');
      }
    }

    const useTransactions = await checkMongoTransactionSupport();

    const executeAtomicFulfillment = async (session = null) => {
      const sessionOpt = session ? { session } : {};

      if (!plan) {
        const memberExists = await Member.findById(claimedPayment.member, null, sessionOpt);
        if (!memberExists) {
          throw new Error('Member profile not found during payment fulfillment.');
        }
        updatedMember = memberExists;
      } else {
        // Optimistic CAS loop + idempotent $ne: claimedPayment._id guard on Member.appliedPaymentIds
        let casSuccess = false;
        for (let casAttempt = 0; casAttempt < 5; casAttempt++) {
          const member = await Member.findById(claimedPayment.member, null, sessionOpt).select('+appliedPaymentIds');
          if (!member) {
            throw new Error('Member profile not found during membership fulfillment.');
          }

          const alreadyApplied = (member.appliedPaymentIds || []).some(
            (id) => id.toString() === claimedPayment._id.toString()
          );

          if (alreadyApplied) {
            // Crash-recovery path: Member already received extension from a prior interrupted attempt
            updatedMember = member;
            computedEndDate = member.membershipEndDate;
            casSuccess = true;
            break;
          }

          const refNow = new Date();
          let newStartDate = refNow;
          let newEndDate = new Date(refNow.getTime());

          wasRenewal = Boolean(member.membershipEndDate && new Date(member.membershipEndDate) > refNow);
          if (wasRenewal) {
            newStartDate = member.membershipStartDate || refNow;
            newEndDate = new Date(member.membershipEndDate);
          }

          const durationMonths = Number(plan.duration) || 1;
          newEndDate.setMonth(newEndDate.getMonth() + durationMonths);

          const casFilter = {
            _id: member._id,
            appliedPaymentIds: { $ne: claimedPayment._id },
            membershipEndDate: member.membershipEndDate ?? null,
          };

          const casUpdated = await Member.findOneAndUpdate(
            casFilter,
            {
              $set: {
                membershipPlan: plan._id,
                membershipStartDate: newStartDate,
                membershipEndDate: newEndDate,
                status: 'active',
              },
              $addToSet: {
                appliedPaymentIds: claimedPayment._id,
              },
            },
            { new: true, ...sessionOpt }
          );

          if (casUpdated) {
            updatedMember = casUpdated;
            computedEndDate = newEndDate;
            casSuccess = true;
            break;
          }
        }

        if (!casSuccess) {
          throw new Error('Concurrent member profile update contention; retry required.');
        }
      }

      const finalizedPayment = await Payment.findByIdAndUpdate(
        claimedPayment._id,
        {
          $set: {
            fulfillmentStatus: 'fulfilled',
            fulfilledAt: new Date(),
            fulfillmentLockUntil: null,
            fulfillmentError: null,
          },
        },
        { new: true, ...sessionOpt }
      );

      return finalizedPayment;
    };

    let finalizedPayment;
    if (useTransactions) {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          finalizedPayment = await executeAtomicFulfillment(session);
        });
      } finally {
        await session.endSession();
      }
    } else {
      finalizedPayment = await executeAtomicFulfillment(null);
    }

    // Best-effort idempotent notification outside critical lock
    if (plan && updatedMember && updatedMember.user) {
      const notifType = wasRenewal ? 'membership_renewed' : 'payment_success';
      const notifTitle = wasRenewal ? 'Membership Renewed' : 'Payment Received';
      const notifMsg = wasRenewal
        ? `Your ${plan.name} membership has been renewed until ${new Date(computedEndDate).toLocaleDateString()}.`
        : `Payment of ₹${claimedPayment.amount} for ${plan.name} was successful. Membership is active!`;

      await createNotification({
        recipient: updatedMember.user._id || updatedMember.user,
        type: notifType,
        title: notifTitle,
        message: notifMsg,
        relatedEntityType: 'Payment',
        relatedEntityId: claimedPayment._id,
        idempotencyKey: `pay_ful_${claimedPayment._id}`,
      });
    }

    const populatedMember = await Member.findById(updatedMember._id).populate('membershipPlan');
    return {
      payment: finalizedPayment,
      member: populatedMember,
      alreadyFulfilled: false,
    };
  } catch (err) {
    const safeErrorMsg = err?.message || 'Membership fulfillment failed.';
    await Payment.findByIdAndUpdate(claimedPayment._id, {
      $set: {
        fulfillmentStatus: 'failed',
        fulfillmentLockUntil: null,
        fulfillmentError: safeErrorMsg.substring(0, 300),
      },
    }).catch(() => {});

    if (!err.statusCode) {
      err.statusCode = 500;
    }
    throw err;
  }
};

/**
 * Shared atomic confirmation + fulfillment pipeline for verified gateway payments
 * (used by both verifyPayment and handleWebhook).
 */
const confirmAndFulfillGatewayPayment = async ({
  localPayment,
  gatewayPayment,
  signature = null,
  sourceNote = 'Verified via gateway',
}) => {
  // Prevent crediting a gateway payment ID already bound to another Payment record
  const conflictingPayment = await Payment.findOne({
    razorpayPaymentId: gatewayPayment.id,
    _id: { $ne: localPayment._id },
  });
  if (conflictingPayment) {
    const dupErr = new Error('This Razorpay payment transaction ID has already been credited to another order.');
    dupErr.statusCode = 400;
    throw dupErr;
  }

  // Prevent overwriting an already-paid order with a DIFFERENT payment ID
  if (
    localPayment.status === 'paid' &&
    localPayment.razorpayPaymentId &&
    localPayment.razorpayPaymentId !== gatewayPayment.id
  ) {
    const mismatchErr = new Error('This order has already been settled under a different gateway payment ID.');
    mismatchErr.statusCode = 409;
    throw mismatchErr;
  }

  const wasAlreadyPaidAndFulfilled =
    localPayment.status === 'paid' &&
    localPayment.fulfillmentStatus === 'fulfilled' &&
    localPayment.razorpayPaymentId === gatewayPayment.id;

  if (wasAlreadyPaidAndFulfilled) {
    const currentMember = await Member.findById(localPayment.member).populate('membershipPlan');
    return {
      payment: localPayment,
      member: currentMember,
      alreadyProcessed: true,
    };
  }

  const authoritativeMethod = deriveGatewayPaymentMethod(gatewayPayment);
  const gatewayCreatedAt = gatewayPayment.created_at
    ? new Date(Number(gatewayPayment.created_at) * 1000)
    : new Date();

  let paidPayment;
  try {
    paidPayment = await Payment.findOneAndUpdate(
      {
        _id: localPayment._id,
        status: { $in: ['pending', 'failed', 'paid'] },
        $or: [
          { razorpayPaymentId: { $exists: false } },
          { razorpayPaymentId: null },
          { razorpayPaymentId: gatewayPayment.id },
        ],
      },
      {
        $set: {
          status: 'paid',
          paymentMethod: authoritativeMethod,
          razorpayPaymentId: gatewayPayment.id,
          ...(signature ? { razorpaySignature: signature } : {}),
          paidAt: localPayment.paidAt || gatewayCreatedAt,
          metadata: {
            ...(localPayment.metadata || {}),
            gatewayMethod: gatewayPayment.method || null,
            gatewayCardType: gatewayPayment.card?.type || null,
            gatewayCardNetwork: gatewayPayment.card?.network || null,
            gatewayBank: gatewayPayment.bank || null,
            gatewayWallet: gatewayPayment.wallet || null,
            gatewayAmountInPaise: Number(gatewayPayment.amount),
            gatewayCurrency: String(gatewayPayment.currency || 'INR').toUpperCase(),
            gatewayVerifiedAt: new Date().toISOString(),
          },
          notes: localPayment.notes?.includes(sourceNote)
            ? localPayment.notes
            : `${localPayment.notes ? `${localPayment.notes} | ` : ''}${sourceNote}`,
        },
      },
      { new: true }
    );
  } catch (dbErr) {
    if (dbErr.code === 11000) {
      const dupErr = new Error('This Razorpay payment transaction ID has already been credited to another order.');
      dupErr.statusCode = 400;
      throw dupErr;
    }
    throw dbErr;
  }

  if (!paidPayment) {
    const stateErr = new Error('Payment state does not allow confirmation.');
    stateErr.statusCode = 409;
    throw stateErr;
  }

  const fulfillmentResult = await ensurePaymentFulfilled(paidPayment);

  return {
    payment: fulfillmentResult.payment,
    member: fulfillmentResult.member,
    alreadyProcessed: Boolean(fulfillmentResult.alreadyFulfilled && localPayment.status === 'paid'),
  };
};

/**
 * Legacy helper alias maintained for internal exports compatibility
 */
const fulfillMembership = async (payment) => {
  const res = await ensurePaymentFulfilled(payment);
  return res.member;
};

/**
 * @route   GET /api/payments/config
 * @desc    Get public Razorpay configuration (Key ID only - NEVER secrets; fails closed if unconfigured)
 * @access  Public / Authenticated
 */
const getPaymentConfig = async (req, res) => {
  try {
    const keyId = getValidatedPublicKeyId();
    return successResponse(res, 'Payment configuration retrieved', {
      keyId,
      currency: 'INR',
    });
  } catch (error) {
    const status = error.statusCode || 503;
    return errorResponse(res, 'Payment gateway is currently unavailable.', null, status);
  }
};

/**
 * @route   POST /api/payments/create-order
 * @desc    Create an authoritative Razorpay Order for a Membership Plan (Fails closed on gateway/config failure)
 * @access  Protected (Member / Admin)
 */
const createRazorpayOrder = async (req, res) => {
  try {
    const { planId, memberId } = req.body;

    if (req.user.status === 'inactive') {
      return errorResponse(res, 'Your account is inactive. Payment initiation is disabled.', null, 403);
    }

    // Validate gateway credentials up front before DB writes
    const keyId = getValidatedPublicKeyId();

    let member = null;
    if (req.user.role === 'member') {
      member = await Member.findOne({ user: req.user._id });
    } else if (req.user.role === 'admin' && memberId) {
      if (!mongoose.Types.ObjectId.isValid(memberId)) {
        return errorResponse(res, 'Invalid Member ID provided', null, 400);
      }
      member = await Member.findById(memberId);
    } else {
      member = await Member.findOne({ user: req.user._id });
    }

    if (!member) {
      return errorResponse(res, 'Member profile not found for this account', null, 404);
    }

    if (!planId || !mongoose.Types.ObjectId.isValid(planId)) {
      return errorResponse(res, 'Please provide a valid Membership Plan ID', null, 400);
    }

    const plan = await MembershipPlan.findById(planId);
    if (!plan) {
      return errorResponse(res, 'Selected Membership Plan does not exist', null, 404);
    }

    if (plan.status !== 'active') {
      return errorResponse(res, 'Selected Membership Plan is currently not active for purchase', null, 400);
    }

    // Authoritative Price from DB - Ignore any client-supplied amount or paymentMethod
    const authoritativeAmount = Number(plan.price);
    const amountInPaise = Math.round(authoritativeAmount * 100);
    if (!Number.isFinite(authoritativeAmount) || authoritativeAmount <= 0 || !Number.isInteger(amountInPaise) || amountInPaise <= 0) {
      return errorResponse(res, 'Authoritative plan price is invalid and must be greater than 0', null, 400);
    }

    const receiptNumber = generateReceiptNumber('REC-RZP');

    // Create real order on Razorpay Orders API (fails closed if gateway fails)
    const rzpOrder = await createRazorpayGatewayOrder({
      amountInPaise,
      currency: 'INR',
      receipt: receiptNumber,
      notes: {
        memberId: member._id.toString(),
        planId: plan._id.toString(),
        userId: req.user._id.toString(),
      },
    });

    const isRenewal = Boolean(member.membershipPlan);
    const payment = await Payment.create({
      member: member._id,
      membershipPlan: plan._id,
      amount: authoritativeAmount,
      currency: 'INR',
      paymentMethod: 'razorpay',
      status: 'pending',
      fulfillmentStatus: 'unfulfilled',
      purpose: isRenewal ? 'renewal' : 'membership',
      razorpayOrderId: rzpOrder.id,
      receiptNumber,
      paymentDate: new Date(),
      notes: `Online checkout order created for ${plan.name} (₹${authoritativeAmount})`,
      recordedBy: req.user._id,
    });

    return successResponse(
      res,
      'Razorpay order created successfully',
      {
        orderId: rzpOrder.id,
        amount: authoritativeAmount,
        amountInPaise: rzpOrder.amount,
        currency: rzpOrder.currency,
        keyId,
        receiptNumber,
        paymentId: payment._id,
        plan: {
          id: plan._id,
          name: plan.name,
          price: plan.price,
          duration: plan.duration,
        },
      },
      201
    );
  } catch (error) {
    if (error.code === 'GATEWAY_CONFIG_INVALID') {
      return errorResponse(res, 'Payment gateway is not configured.', null, 503);
    }
    if (error.statusCode === 502) {
      return errorResponse(
        res,
        'Unable to create payment order with payment gateway. Please try again later.',
        null,
        502
      );
    }
    return errorResponse(res, 'Error creating payment order', null, 500);
  }
};

/**
 * @route   POST /api/payments/verify-payment (and /api/payments/verify)
 * @desc    Verify Razorpay HMAC signature AND independently verify captured payment with Razorpay API
 * @access  Protected (Member / Admin)
 */
const verifyPayment = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};

    if (
      typeof razorpay_order_id !== 'string' ||
      !razorpay_order_id.trim() ||
      typeof razorpay_payment_id !== 'string' ||
      !razorpay_payment_id.trim() ||
      typeof razorpay_signature !== 'string' ||
      !razorpay_signature.trim()
    ) {
      return errorResponse(
        res,
        'Incomplete payment verification payload. Order ID, Payment ID, and Signature are required.',
        null,
        400
      );
    }

    const trimmedOrderId = razorpay_order_id.trim();
    const trimmedPaymentId = razorpay_payment_id.trim();
    const trimmedSignature = razorpay_signature.trim();

    const { keySecret } = getValidatedGatewayCredentials();

    // Locate local Payment record by authoritative Razorpay Order ID
    const payment = await Payment.findOne({ razorpayOrderId: trimmedOrderId });
    if (!payment) {
      return errorResponse(res, 'Payment record matching this order was not found', null, 404);
    }

    // Verify ownership BEFORE any signature or state logic
    if (req.user.role === 'member') {
      const member = await Member.findOne({ user: req.user._id });
      if (!member || payment.member.toString() !== member._id.toString()) {
        return errorResponse(res, 'Unauthorized to verify payment belonging to another athlete', null, 403);
      }
    }

    // Cryptographic HMAC-SHA256 Signature Verification (never mutates existing payment state on failure)
    const payloadToSign = `${trimmedOrderId}|${trimmedPaymentId}`;
    const isSignatureValid = verifyHexHmacSha256(payloadToSign, keySecret, trimmedSignature);

    if (!isSignatureValid) {
      return errorResponse(
        res,
        'Invalid payment signature. Transaction could not be verified.',
        null,
        400
      );
    }

    // Fast-path idempotency ONLY if already paid AND durably fulfilled with the exact same payment ID
    if (
      payment.status === 'paid' &&
      payment.fulfillmentStatus === 'fulfilled' &&
      payment.razorpayPaymentId === trimmedPaymentId
    ) {
      const currentMember = await Member.findById(payment.member).populate('membershipPlan');
      return successResponse(res, 'Payment has already been verified and processed', {
        payment: payment.toReceiptJSON(),
        member: currentMember,
        alreadyProcessed: true,
      });
    }

    if (
      payment.status === 'paid' &&
      payment.razorpayPaymentId &&
      payment.razorpayPaymentId !== trimmedPaymentId
    ) {
      return errorResponse(
        res,
        'This order has already been settled under a different gateway payment ID.',
        null,
        409
      );
    }

    // Independently fetch payment from Razorpay Payments API and validate amount, currency, order, and capture status
    const gatewayPayment = await fetchRazorpayGatewayPayment(trimmedPaymentId);
    validateAuthoritativeGatewayPayment({
      gatewayPayment,
      localPayment: payment,
      expectedOrderId: trimmedOrderId,
      expectedPaymentId: trimmedPaymentId,
    });

    const result = await confirmAndFulfillGatewayPayment({
      localPayment: payment,
      gatewayPayment,
      signature: trimmedSignature,
      sourceNote: 'Verified via server HMAC & Razorpay API check',
    });

    return successResponse(
      res,
      result.alreadyProcessed
        ? 'Payment has already been verified and processed'
        : 'Payment verified successfully. Membership activated!',
      {
        payment: result.payment.toReceiptJSON(),
        member: result.member,
        ...(result.alreadyProcessed ? { alreadyProcessed: true } : {}),
      }
    );
  } catch (error) {
    if (error.code === 'GATEWAY_CONFIG_INVALID') {
      return errorResponse(res, 'Payment gateway is not configured.', null, 503);
    }
    const status = error.statusCode || 500;
    const message =
      status >= 400 && status < 500
        ? error.message
        : status === 502
        ? 'Unable to verify payment status with payment gateway. Please retry shortly.'
        : 'Error verifying payment and fulfilling membership.';
    return errorResponse(res, message, null, status);
  }
};

/**
 * @route   POST /api/payments/confirm-upi-qr
 * @desc    Disabled insecure client-side UPI/QR confirmation endpoint (CRITICAL-002 remediation)
 * @access  Protected (Member / Admin)
 */
const rejectUnverifiedUpiConfirmation = async (req, res) => {
  return errorResponse(
    res,
    'Direct client-submitted UPI/QR payment confirmation is disabled. All online payments require authoritative Razorpay gateway verification.',
    null,
    410
  );
};

/**
 * @route   POST /api/payments/webhook
 * @desc    Razorpay Webhook Handler with raw-body signature validation, gateway verification, and post-commit idempotency
 * @access  Public (Cryptographically Signature Verified)
 */
const handleWebhook = async (req, res) => {
  let claimedEventId = null;
  try {
    const webhookSecret = getValidatedWebhookSecret();

    const signature = req.headers['x-razorpay-signature'];
    if (typeof signature !== 'string' || !signature.trim()) {
      return errorResponse(res, 'Missing X-Razorpay-Signature header', null, 400);
    }

    // Require exact raw request body bytes (never fall back to re-serialized JSON)
    if (!Buffer.isBuffer(req.rawBody) || req.rawBody.length === 0) {
      return errorResponse(res, 'Exact raw request body is required for webhook verification', null, 400);
    }

    if (!verifyHexHmacSha256(req.rawBody, webhookSecret, signature)) {
      return errorResponse(res, 'Invalid webhook signature', null, 400);
    }

    const headerEventId =
      typeof req.headers['x-razorpay-event-id'] === 'string' && req.headers['x-razorpay-event-id'].trim()
        ? req.headers['x-razorpay-event-id'].trim()
        : null;
    const eventId =
      headerEventId ||
      `sha256:${crypto.createHash('sha256').update(req.rawBody).digest('hex')}`;
    const eventType = typeof req.body?.event === 'string' ? req.body.event : 'unknown';

    const now = new Date();
    const lockUntil = new Date(now.getTime() + LEASE_DURATION_MS);

    // Check existing WebhookEvent state without prematurely marking 'processed'
    const existingEvent = await WebhookEvent.findOne({ eventId });
    if (existingEvent) {
      if (existingEvent.status === 'processed' || existingEvent.status === 'ignored') {
        return successResponse(res, 'Webhook event already processed (idempotent)', {
          eventId,
          alreadyProcessed: true,
        });
      }

      if (
        existingEvent.status === 'processing' &&
        existingEvent.processingLockUntil &&
        existingEvent.processingLockUntil > now
      ) {
        return successResponse(res, 'Webhook event is currently being processed (idempotent)', {
          eventId,
        });
      }

      // Re-claim failed or expired-lease webhook event for retry recovery
      await WebhookEvent.findOneAndUpdate(
        { _id: existingEvent._id, status: { $ne: 'processed' } },
        {
          $set: {
            status: 'processing',
            processingLockUntil: lockUntil,
            lastError: null,
          },
        }
      );
      claimedEventId = eventId;
    } else {
      try {
        await WebhookEvent.create({
          eventId,
          eventType,
          status: 'processing',
          processingLockUntil: lockUntil,
        });
        claimedEventId = eventId;
      } catch (dupErr) {
        if (dupErr.code === 11000) {
          const raced = await WebhookEvent.findOne({ eventId });
          if (raced && (raced.status === 'processed' || raced.status === 'ignored')) {
            return successResponse(res, 'Webhook event already processed (idempotent)', {
              eventId,
              alreadyProcessed: true,
            });
          }
          return successResponse(res, 'Webhook event duplicate ignored (idempotent)', { eventId });
        }
        throw dupErr;
      }
    }

    const payload = req.body?.payload;

    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      const paymentEntity = payload?.payment?.entity;
      const orderId = paymentEntity?.order_id || payload?.order?.entity?.id;
      const paymentId = paymentEntity?.id;

      if (typeof orderId !== 'string' || !orderId.trim() || typeof paymentId !== 'string' || !paymentId.trim()) {
        const badPayloadErr = new Error('Webhook payload missing required order_id or payment id.');
        badPayloadErr.statusCode = 400;
        throw badPayloadErr;
      }

      const trimmedOrderId = orderId.trim();
      const trimmedPaymentId = paymentId.trim();

      const localPayment = await Payment.findOne({ razorpayOrderId: trimmedOrderId });
      if (!localPayment) {
        const missingOrderErr = new Error('Local payment order matching webhook order_id was not found.');
        missingOrderErr.statusCode = 404;
        throw missingOrderErr;
      }

      // Cross-check webhook payload fields if present before calling gateway API
      if (paymentEntity?.amount !== undefined) {
        const expectedPaise = Math.round(Number(localPayment.amount) * 100);
        if (Number(paymentEntity.amount) !== expectedPaise) {
          const amtErr = new Error('Webhook payment amount does not match authoritative local order.');
          amtErr.statusCode = 400;
          throw amtErr;
        }
      }
      if (paymentEntity?.currency !== undefined) {
        if (String(paymentEntity.currency).toUpperCase() !== String(localPayment.currency || 'INR').toUpperCase()) {
          const curErr = new Error('Webhook payment currency does not match authoritative local order.');
          curErr.statusCode = 400;
          throw curErr;
        }
      }

      // Independently fetch and validate captured payment from Razorpay API
      const gatewayPayment = await fetchRazorpayGatewayPayment(trimmedPaymentId);
      validateAuthoritativeGatewayPayment({
        gatewayPayment,
        localPayment,
        expectedOrderId: trimmedOrderId,
        expectedPaymentId: trimmedPaymentId,
      });

      await confirmAndFulfillGatewayPayment({
        localPayment,
        gatewayPayment,
        sourceNote: `Captured & verified via Webhook (${eventType})`,
      });

      await WebhookEvent.findOneAndUpdate(
        { eventId: claimedEventId },
        {
          $set: {
            status: 'processed',
            processedAt: new Date(),
            processingLockUntil: null,
            lastError: null,
          },
        }
      );
    } else if (eventType === 'payment.failed') {
      const paymentEntity = payload?.payment?.entity;
      const orderId = typeof paymentEntity?.order_id === 'string' ? paymentEntity.order_id.trim() : '';

      if (orderId) {
        // Atomic conditional update: ONLY transition 'pending' -> 'failed'. NEVER downgrade 'paid'!
        const safeFailureNote =
          typeof paymentEntity?.error_description === 'string' && paymentEntity.error_description.trim()
            ? `Payment failed (Webhook): ${paymentEntity.error_description.trim().substring(0, 200)}`
            : 'Payment failed (Webhook)';

        await Payment.findOneAndUpdate(
          { razorpayOrderId: orderId, status: 'pending' },
          {
            $set: {
              status: 'failed',
              notes: safeFailureNote,
            },
          }
        );
      }

      await WebhookEvent.findOneAndUpdate(
        { eventId: claimedEventId },
        {
          $set: {
            status: 'processed',
            processedAt: new Date(),
            processingLockUntil: null,
            lastError: null,
          },
        }
      );
    } else {
      await WebhookEvent.findOneAndUpdate(
        { eventId: claimedEventId },
        {
          $set: {
            status: 'ignored',
            processedAt: new Date(),
            processingLockUntil: null,
            lastError: null,
          },
        }
      );
    }

    return successResponse(res, 'Webhook processed successfully', { received: true, event: eventType });
  } catch (error) {
    if (claimedEventId) {
      await WebhookEvent.findOneAndUpdate(
        { eventId: claimedEventId, status: { $ne: 'processed' } },
        {
          $set: {
            status: 'failed',
            processingLockUntil: null,
            lastError: String(error?.message || 'Webhook processing error').substring(0, 300),
          },
        }
      ).catch(() => {});
    }

    if (error.code === 'WEBHOOK_CONFIG_INVALID' || error.code === 'GATEWAY_CONFIG_INVALID') {
      return errorResponse(res, 'Webhook verification service is not configured.', null, 503);
    }

    const status = error.statusCode || 500;
    const message =
      status >= 400 && status < 500
        ? error.message
        : 'Error processing webhook';
    return errorResponse(res, message, null, status);
  }
};

/**
 * @route   POST /api/payments/manual
 * @desc    Record manual/offline payment (Cash, UPI, Card, etc.) & atomically fulfill membership
 * @access  Protected (Admin Only)
 */
const recordManualPayment = async (req, res) => {
  try {
    const { memberId, planId, amount, paymentMethod, paymentDate, notes, receiptNumber, purpose } = req.body;

    if (!memberId || !mongoose.Types.ObjectId.isValid(memberId)) {
      return errorResponse(res, 'Please specify a valid Member ID', null, 400);
    }

    const member = await Member.findById(memberId);
    if (!member) {
      return errorResponse(res, 'Member not found', null, 404);
    }

    let plan = null;
    if (planId) {
      if (!mongoose.Types.ObjectId.isValid(planId)) {
        return errorResponse(res, 'Invalid Membership Plan ID', null, 400);
      }
      plan = await MembershipPlan.findById(planId);
      if (!plan) {
        return errorResponse(res, 'Membership plan not found', null, 404);
      }
    }

    let finalAmount;
    if (amount !== undefined && amount !== null && amount !== '') {
      const parsedAmount = Number(amount);
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        return errorResponse(res, 'Payment amount must be a valid positive number greater than 0', null, 400);
      }
      finalAmount = parsedAmount;
    } else if (plan) {
      const planPrice = Number(plan.price);
      if (!Number.isFinite(planPrice) || planPrice <= 0) {
        return errorResponse(res, 'Authoritative plan price must be a valid positive number', null, 400);
      }
      finalAmount = planPrice;
    } else {
      return errorResponse(res, 'Payment amount is required and must be a positive number', null, 400);
    }

    const validMethods = [
      'cash',
      'upi',
      'card',
      'credit_card',
      'debit_card',
      'netbanking',
      'wallet',
      'bank_transfer',
      'other',
    ];
    if (paymentMethod && !validMethods.includes(paymentMethod)) {
      return errorResponse(
        res,
        `Invalid payment method '${paymentMethod}'. Supported methods: ${validMethods.join(', ')}`,
        null,
        400
      );
    }
    const method = paymentMethod || 'cash';

    const finalReceiptNumber = receiptNumber?.trim() || generateReceiptNumber('REC-MAN');

    if (receiptNumber) {
      const existingReceipt = await Payment.findOne({ receiptNumber: finalReceiptNumber });
      if (existingReceipt) {
        return errorResponse(res, `Receipt number ${finalReceiptNumber} already exists in records`, null, 409);
      }
    }

    const parsedDate = paymentDate ? new Date(paymentDate) : new Date();

    const payment = await Payment.create({
      member: member._id,
      membershipPlan: plan ? plan._id : null,
      amount: finalAmount,
      currency: 'INR',
      paymentMethod: method,
      status: 'paid',
      fulfillmentStatus: plan ? 'unfulfilled' : 'fulfilled',
      fulfilledAt: plan ? null : parsedDate,
      purpose: purpose || (member.membershipPlan ? 'renewal' : 'membership'),
      receiptNumber: finalReceiptNumber,
      paymentDate: parsedDate,
      paidAt: parsedDate,
      notes: notes || `Manual ${method.toUpperCase()} payment recorded by Administrator`,
      recordedBy: req.user._id,
    });

    if (plan) {
      await ensurePaymentFulfilled(payment);
    }

    const populatedPayment = await Payment.findById(payment._id)
      .populate({ path: 'member', populate: { path: 'user', select: 'name email' } })
      .populate('membershipPlan')
      .populate('recordedBy', 'name email');

    return successResponse(
      res,
      `Manual payment of ₹${finalAmount} recorded successfully`,
      { payment: populatedPayment },
      201
    );
  } catch (error) {
    if (error.code === 11000) {
      return errorResponse(res, 'Duplicate receipt number detected.', null, 409);
    }
    return errorResponse(res, 'Error recording manual payment', null, 500);
  }
};

/**
 * @route   GET /api/payments/my-payments
 * @desc    Get authenticated member's payment history
 * @access  Protected (Member)
 */
const getMyPayments = async (req, res) => {
  try {
    const member = await Member.findOne({ user: req.user._id }).populate('membershipPlan');
    if (!member) {
      return errorResponse(res, 'Member record not found for this user', null, 404);
    }

    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const skip = (page - 1) * limit;

    const query = { member: member._id };

    const [payments, total] = await Promise.all([
      Payment.find(query)
        .populate('membershipPlan', 'name duration price')
        .sort({ paymentDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Payment.countDocuments(query),
    ]);

    const totalPaidSum = await Payment.aggregate([
      { $match: { member: member._id, status: 'paid' } },
      { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]);

    const summary = {
      totalSpent: totalPaidSum[0]?.total || 0,
      totalPaidTransactions: totalPaidSum[0]?.count || 0,
      currentPlan: member.membershipPlan,
      membershipStartDate: member.membershipStartDate,
      membershipEndDate: member.membershipEndDate,
      memberStatus: member.status,
    };

    return successResponse(res, 'Member payment history retrieved', {
      payments: payments.map((p) => p.toReceiptJSON()),
      total,
      page,
      pages: Math.ceil(total / limit) || 1,
      summary,
    });
  } catch (error) {
    return errorResponse(res, 'Error fetching member payment history', null, 500);
  }
};

/**
 * @route   GET /api/payments/all
 * @desc    Get gym-wide payments with filtering & pagination
 * @access  Protected (Admin Only)
 */
const getAllPayments = async (req, res) => {
  try {
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 20;
    const skip = (page - 1) * limit;

    const { status, paymentMethod, memberId, planId, startDate, endDate, search } = req.query;

    const filter = {};

    if (status && status !== 'all') {
      filter.status = status;
    }

    if (paymentMethod && paymentMethod !== 'all') {
      filter.paymentMethod = paymentMethod;
    }

    if (memberId && mongoose.Types.ObjectId.isValid(memberId)) {
      filter.member = memberId;
    }

    if (planId && mongoose.Types.ObjectId.isValid(planId)) {
      filter.membershipPlan = planId;
    }

    if (startDate || endDate) {
      filter.paymentDate = {};
      if (startDate) filter.paymentDate.$gte = new Date(startDate);
      if (endDate) {
        const eDate = new Date(endDate);
        eDate.setHours(23, 59, 59, 999);
        filter.paymentDate.$lte = eDate;
      }
    }

    if (search && search.trim()) {
      const escapedSearch = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const searchRegex = new RegExp(escapedSearch, 'i');
      const matchingUsers = await User.find({
        $or: [{ name: searchRegex }, { email: searchRegex }],
      }).select('_id');
      const userIds = matchingUsers.map((u) => u._id);

      const matchingMembers = await Member.find({
        $or: [{ user: { $in: userIds } }, { phone: searchRegex }],
      }).select('_id');
      const memberIds = matchingMembers.map((m) => m._id);

      filter.$or = [
        { receiptNumber: searchRegex },
        { razorpayPaymentId: searchRegex },
        { razorpayOrderId: searchRegex },
        { member: { $in: memberIds } },
      ];
    }

    const [payments, total] = await Promise.all([
      Payment.find(filter)
        .populate({ path: 'member', populate: { path: 'user', select: 'name email' } })
        .populate('membershipPlan', 'name price duration')
        .populate('recordedBy', 'name email')
        .sort({ paymentDate: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit),
      Payment.countDocuments(filter),
    ]);

    return successResponse(res, 'Payments retrieved successfully', {
      payments: payments.map((p) => p.toReceiptJSON()),
      total,
      page,
      pages: Math.ceil(total / limit) || 1,
    });
  } catch (error) {
    return errorResponse(res, 'Error fetching payment records', null, 500);
  }
};

/**
 * @route   GET /api/payments/stats
 * @desc    Get authoritative financial & billing statistics
 * @access  Protected (Admin Only)
 */
const getPaymentStats = async (req, res) => {
  try {
    const now = new Date();
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));

    const [
      totalRevenueResult,
      todayRevenueResult,
      monthRevenueResult,
      statusCounts,
      methodBreakdown,
      totalCount,
    ] = await Promise.all([
      Payment.aggregate([
        { $match: { status: 'paid' } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      Payment.aggregate([
        { $match: { status: 'paid', paidAt: { $gte: todayStart } } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      Payment.aggregate([
        { $match: { status: 'paid', paidAt: { $gte: monthStart } } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      Payment.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Payment.aggregate([
        { $match: { status: 'paid' } },
        { $group: { _id: '$paymentMethod', total: { $sum: '$amount' }, count: { $sum: 1 } } },
      ]),
      Payment.countDocuments(),
    ]);

    const statusMap = {
      paid: 0,
      pending: 0,
      failed: 0,
      refunded: 0,
      cancelled: 0,
    };
    statusCounts.forEach((s) => {
      if (s._id) statusMap[s._id] = s.count;
    });

    const stats = {
      totalRevenue: totalRevenueResult[0]?.total || 0,
      todayRevenue: todayRevenueResult[0]?.total || 0,
      thisMonthRevenue: monthRevenueResult[0]?.total || 0,
      totalTransactions: totalCount,
      paidTransactions: statusMap.paid,
      pendingTransactions: statusMap.pending,
      failedTransactions: statusMap.failed,
      refundedTransactions: statusMap.refunded,
      methodBreakdown: methodBreakdown.map((m) => ({
        method: m._id,
        revenue: m.total,
        count: m.count,
      })),
    };

    return successResponse(res, 'Payment statistics calculated successfully', { stats });
  } catch (error) {
    return errorResponse(res, 'Error calculating payment statistics', null, 500);
  }
};

/**
 * @route   GET /api/payments/:id
 * @desc    Get payment receipt/details by ID with RBAC ownership check
 * @access  Protected (Member [own] / Admin)
 */
const getPaymentById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return errorResponse(res, 'Invalid payment ID format', null, 400);
    }

    const payment = await Payment.findById(id)
      .populate({ path: 'member', populate: { path: 'user', select: 'name email role status' } })
      .populate('membershipPlan')
      .populate('recordedBy', 'name email');

    if (!payment) {
      return errorResponse(res, 'Payment record not found', null, 404);
    }

    if (req.user.role === 'member') {
      const currentMember = await Member.findOne({ user: req.user._id });
      if (!currentMember || payment.member?._id.toString() !== currentMember._id.toString()) {
        return errorResponse(res, 'Access denied to this payment receipt', null, 403);
      }
    } else if (req.user.role === 'trainer') {
      return errorResponse(res, 'Trainers are not authorized to view financial payment records', null, 403);
    }

    return successResponse(res, 'Payment record retrieved', { payment: payment.toReceiptJSON() });
  } catch (error) {
    return errorResponse(res, 'Error retrieving payment record', null, 500);
  }
};

/**
 * @route   PATCH /api/payments/:id/notes
 * @desc    Update administrative notes for a payment record
 * @access  Protected (Admin Only)
 */
const updatePaymentNotes = async (req, res) => {
  try {
    const { id } = req.params;
    const { notes } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return errorResponse(res, 'Invalid payment ID format', null, 400);
    }

    const payment = await Payment.findById(id);
    if (!payment) {
      return errorResponse(res, 'Payment record not found', null, 404);
    }

    payment.notes = typeof notes === 'string' ? notes.trim() : payment.notes;
    await payment.save();

    return successResponse(res, 'Payment notes updated successfully', { payment: payment.toReceiptJSON() });
  } catch (error) {
    return errorResponse(res, 'Error updating payment notes', null, 500);
  }
};

module.exports = {
  getPaymentConfig,
  createRazorpayOrder,
  verifyPayment,
  rejectUnverifiedUpiConfirmation,
  handleWebhook,
  recordManualPayment,
  getMyPayments,
  getAllPayments,
  getPaymentStats,
  getPaymentById,
  updatePaymentNotes,
  fulfillMembership,
  ensurePaymentFulfilled,
  generateReceiptNumber,
  checkMongoTransactionSupport,
  setFulfillmentTestHook,
};
