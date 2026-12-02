const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema(
  {
    member: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Member',
      required: [true, 'Payment must be associated with a valid member'],
      index: true,
    },
    membershipPlan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MembershipPlan',
      default: null,
    },
    amount: {
      type: Number,
      required: [true, 'Payment amount is required'],
      min: [0.01, 'Payment amount must be greater than 0'],
    },
    currency: {
      type: String,
      default: 'INR',
      uppercase: true,
      trim: true,
    },
    paymentMethod: {
      type: String,
      enum: {
        values: [
          'razorpay',
          'cash',
          'upi',
          'card',
          'credit_card',
          'debit_card',
          'netbanking',
          'wallet',
          'bank_transfer',
          'other',
        ],
        message: '{VALUE} is not a supported payment method',
      },
      default: 'razorpay',
    },
    status: {
      type: String,
      enum: {
        values: ['pending', 'paid', 'failed', 'refunded', 'cancelled'],
        message: '{VALUE} is not a valid payment status',
      },
      default: 'pending',
      index: true,
    },
    fulfillmentStatus: {
      type: String,
      enum: {
        values: ['unfulfilled', 'processing', 'fulfilled', 'failed'],
        message: '{VALUE} is not a valid fulfillment status',
      },
      default: 'unfulfilled',
      index: true,
    },
    fulfilledAt: {
      type: Date,
      default: null,
    },
    fulfillmentLockUntil: {
      type: Date,
      default: null,
    },
    fulfillmentError: {
      type: String,
      default: null,
    },
    purpose: {
      type: String,
      enum: {
        values: ['membership', 'renewal', 'other'],
        message: '{VALUE} is not a valid payment purpose',
      },
      default: 'membership',
    },
    razorpayOrderId: {
      type: String,
      trim: true,
    },
    razorpayPaymentId: {
      type: String,
      trim: true,
    },
    razorpaySignature: {
      type: String,
      default: null,
      select: false, // Never leak cryptographic signature in normal API queries
    },
    receiptNumber: {
      type: String,
      required: [true, 'Receipt number is required'],
      unique: true,
      trim: true,
      index: true,
    },
    paymentDate: {
      type: Date,
      default: Date.now,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

// Enforce database-level uniqueness on non-empty gateway order and payment IDs
paymentSchema.index(
  { razorpayOrderId: 1 },
  {
    name: 'uniq_razorpay_order_id',
    unique: true,
    partialFilterExpression: { razorpayOrderId: { $type: 'string', $gt: '' } },
  }
);

paymentSchema.index(
  { razorpayPaymentId: 1 },
  {
    name: 'uniq_razorpay_payment_id',
    unique: true,
    partialFilterExpression: { razorpayPaymentId: { $type: 'string', $gt: '' } },
  }
);

// Helper method to format receipt representation
paymentSchema.methods.toReceiptJSON = function () {
  const obj = this.toObject();
  delete obj.razorpaySignature;
  delete obj.fulfillmentLockUntil;
  return obj;
};

module.exports = mongoose.model('Payment', paymentSchema);
