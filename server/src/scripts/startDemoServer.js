/**
 * Reproducible Isolated Local Presentation & Demonstration Server
 *
 * SAFETY & ISOLATION GUARANTEES:
 * 1. NEVER loads `server/.env` or accesses live/production credentials.
 * 2. Connects strictly to isolated loopback database `mongodb://127.0.0.1:27017/gym_demo_presentation`.
 * 3. Registers an in-memory mocked Razorpay gateway adapter (`initializeIsolatedDemoGateway`)
 *    performing ZERO external payment network requests.
 * 4. Locked out of production (`NODE_ENV=production` is hard-blocked by `demoGatewayRuntime`).
 */

process.env.NODE_ENV = 'test';
process.env.DEMO_PAYMENT_MODE = 'true';
process.env.PORT = process.env.DEMO_PORT || '5000';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/gym_demo_presentation';
process.env.JWT_SECRET = 'IronForgeLocalPresentationDemoJwtSecret_2026_Isolated';
process.env.JWT_EXPIRES_IN = '7d';
process.env.RAZORPAY_KEY_ID = 'rzp_test_LocalDemoSandboxKey99';
process.env.RAZORPAY_KEY_SECRET = 'LocalDemoSandboxSecret_Isolated_2026';
process.env.RAZORPAY_WEBHOOK_SECRET = 'LocalDemoWebhookSecret_Isolated_2026';
process.env.ENABLE_PAYMENT_RECOVERY = 'false';

const path = require('path');
const { spawn } = require('child_process');
const mongoose = require('mongoose');

const app = require('../app');
const User = require('../models/User');
const Member = require('../models/Member');
const MembershipPlan = require('../models/MembershipPlan');
const Payment = require('../models/Payment');
const { initializeIsolatedDemoGateway } = require('../services/demoGatewayRuntime');

const serverRoot = path.resolve(__dirname, '../..');

function runBaseSeed() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'seedUsers.js')], {
      cwd: serverRoot,
      env: { ...process.env },
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`seedUsers.js exited with code ${code}`))
    );
  });
}

async function startIsolatedDemo() {
  console.log('\n====================================================================');
  console.log('🏋️  IRONFORGE GYM — ISOLATED LOCAL PRESENTATION DEMO ENVIRONMENT');
  console.log('====================================================================');

  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.db.dropDatabase();
  await mongoose.connection.close();

  await runBaseSeed();
  await mongoose.connect(process.env.MONGODB_URI);

  // Set realistic INR membership pricing for the presentation
  await MembershipPlan.updateOne({ name: 'Basic Plan' }, { $set: { price: 499 } });
  await MembershipPlan.updateOne({ name: 'Standard Plan' }, { $set: { price: 1299 } });
  await MembershipPlan.updateOne({ name: 'Premium Elite' }, { $set: { price: 3999 } });

  const adminUser = await User.findOne({ email: 'admin@ironforge.test' });
  const rahulUser = await User.findOne({ email: 'member@ironforge.test' });
  const sarahUser = await User.findOne({ email: 'sarah@ironforge.test' });
  const rahulMember = await Member.findOne({ user: rahulUser._id });
  const sarahMember = await Member.findOne({ user: sarahUser._id });
  const basicPlan = await MembershipPlan.findOne({ name: 'Basic Plan' });
  const stdPlan = await MembershipPlan.findOne({ name: 'Standard Plan' });

  // Seed representative historical + verified payment records across all instruments for Admin Ledger showcase
  await Payment.deleteMany({});
  const seedTime = new Date(Date.now() - 3600 * 1000);
  await Payment.collection.insertMany([
    {
      member: sarahMember._id,
      membershipPlan: stdPlan._id,
      amount: 1299,
      currency: 'INR',
      paymentMethod: 'credit_card',
      status: 'paid',
      fulfillmentStatus: 'fulfilled',
      fulfilledAt: seedTime,
      purpose: 'membership',
      razorpayOrderId: 'order_DemoSeedCC0001',
      razorpayPaymentId: 'pay_DemoSeedCC0001',
      receiptNumber: 'REC-DEMO-CC01',
      paymentDate: seedTime,
      paidAt: seedTime,
      notes: 'Verified via server HMAC & Razorpay API check',
      metadata: { gatewayVerified: true, verificationSource: 'razorpay_api', gatewayCardType: 'credit' },
      createdAt: seedTime,
      updatedAt: seedTime,
    },
    {
      member: sarahMember._id,
      membershipPlan: basicPlan._id,
      amount: 499,
      currency: 'INR',
      paymentMethod: 'debit_card',
      status: 'paid',
      fulfillmentStatus: 'fulfilled',
      fulfilledAt: seedTime,
      purpose: 'renewal',
      razorpayOrderId: 'order_DemoSeedDC0002',
      razorpayPaymentId: 'pay_DemoSeedDC0002',
      receiptNumber: 'REC-DEMO-DC02',
      paymentDate: seedTime,
      paidAt: seedTime,
      notes: 'Verified via server HMAC & Razorpay API check',
      metadata: { gatewayVerified: true, verificationSource: 'razorpay_api', gatewayCardType: 'debit' },
      createdAt: seedTime,
      updatedAt: seedTime,
    },
    {
      member: sarahMember._id,
      membershipPlan: basicPlan._id,
      amount: 499,
      currency: 'INR',
      paymentMethod: 'card',
      status: 'paid',
      fulfillmentStatus: 'fulfilled',
      fulfilledAt: seedTime,
      purpose: 'renewal',
      razorpayOrderId: 'order_DemoSeedGC0003',
      razorpayPaymentId: 'pay_DemoSeedGC0003',
      receiptNumber: 'REC-DEMO-GC03',
      paymentDate: seedTime,
      paidAt: seedTime,
      notes: 'Captured & verified via Webhook (payment.captured)',
      metadata: { gatewayVerified: true, verificationSource: 'razorpay_api' },
      createdAt: seedTime,
      updatedAt: seedTime,
    },
    {
      member: rahulMember._id,
      membershipPlan: basicPlan._id,
      amount: 499,
      currency: 'INR',
      paymentMethod: 'netbanking',
      status: 'paid',
      fulfillmentStatus: 'fulfilled',
      fulfilledAt: seedTime,
      purpose: 'membership',
      razorpayOrderId: 'order_DemoSeedNB0004',
      razorpayPaymentId: 'pay_DemoSeedNB0004',
      receiptNumber: 'REC-DEMO-NB04',
      paymentDate: seedTime,
      paidAt: seedTime,
      notes: 'Verified via server HMAC & Razorpay API check',
      metadata: { gatewayVerified: true, verificationSource: 'razorpay_api', gatewayBank: 'HDFC' },
      createdAt: seedTime,
      updatedAt: seedTime,
    },
    {
      member: sarahMember._id,
      membershipPlan: basicPlan._id,
      amount: 499,
      currency: 'INR',
      paymentMethod: 'wallet',
      status: 'paid',
      fulfillmentStatus: 'fulfilled',
      fulfilledAt: seedTime,
      purpose: 'renewal',
      razorpayOrderId: 'order_DemoSeedWL0005',
      razorpayPaymentId: 'pay_DemoSeedWL0005',
      receiptNumber: 'REC-DEMO-WL05',
      paymentDate: seedTime,
      paidAt: seedTime,
      notes: 'Verified via server HMAC & Razorpay API check',
      metadata: { gatewayVerified: true, verificationSource: 'razorpay_api', gatewayWallet: 'mobikwik' },
      createdAt: seedTime,
      updatedAt: seedTime,
    },
    {
      member: rahulMember._id,
      membershipPlan: basicPlan._id,
      amount: 499,
      currency: 'INR',
      paymentMethod: 'cash',
      status: 'paid',
      fulfillmentStatus: 'fulfilled',
      fulfilledAt: seedTime,
      purpose: 'renewal',
      receiptNumber: 'REC-MAN-CS06',
      paymentDate: seedTime,
      paidAt: seedTime,
      recordedBy: adminUser._id,
      notes: 'Manual CASH payment recorded by Administrator at front desk',
      metadata: { gatewayVerified: false, verificationSource: 'admin_manual' },
      createdAt: seedTime,
      updatedAt: seedTime,
    },
    {
      member: sarahMember._id,
      membershipPlan: basicPlan._id,
      amount: 499,
      currency: 'INR',
      paymentMethod: 'upi',
      status: 'paid',
      fulfillmentStatus: 'unfulfilled',
      purpose: 'membership',
      razorpayOrderId: 'order_a1b2c3d4e5f607',
      razorpayPaymentId: 'upi_qr_999111',
      receiptNumber: 'REC-LEG-UV07',
      paymentDate: seedTime,
      paidAt: seedTime,
      notes: 'Historical pre-remediation unverified record',
      metadata: { flow: 'upi_qr' },
      createdAt: seedTime,
      updatedAt: seedTime,
    },
  ]);

  // Register isolated mocked payment gateway (zero external network calls)
  initializeIsolatedDemoGateway();

  const port = Number(process.env.PORT) || 5000;
  const server = app.listen(port, () => {
    console.log('====================================================================');
    console.log(`✅ Demo Backend Ready   : http://localhost:${port}/api/health`);
    console.log(`✅ Isolated Database    : ${process.env.MONGODB_URI}`);
    console.log('✅ Payment Mode         : DEMONSTRATION MODE (Mocked Gateway · 0 External Calls)');
    console.log('--------------------------------------------------------------------');
    console.log('👤 Member Demo Account  : member@ironforge.test   /  Member@123');
    console.log('🛡️  Admin Demo Account   : admin@ironforge.test    /  Admin@123');
    console.log('🏋️  Trainer Demo Account : trainer@ironforge.test  /  Trainer@123');
    console.log('====================================================================\n');
  });

  const shutdown = () => {
    server.close(() => {
      mongoose.connection.close().finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startIsolatedDemo().catch((err) => {
  console.error('[Demo Startup Error]', err);
  process.exit(1);
});
