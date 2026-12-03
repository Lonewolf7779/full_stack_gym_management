/**
 * Read-Only Historical Payment Reconciliation & Integrity Audit Utility
 *
 * STRICT SAFETY GUARANTEE:
 * This utility performs READ-ONLY queries (`find().lean()`). It NEVER creates, modifies,
 * updates, or deletes any Payment, Member, or User document.
 *
 * Usage:
 *   node src/scripts/reconcileHistoricalPayments.js          # Human-readable audit summary
 *   node src/scripts/reconcileHistoricalPayments.js --json   # Full structured JSON report
 */

const OFFLINE_MANUAL_METHODS = new Set(['cash', 'bank_transfer', 'other']);
const AUTHENTIC_RZP_ORDER_REGEX = /^order_[A-Za-z0-9]{14}$/;
const AUTHENTIC_RZP_PAYMENT_REGEX = /^pay_[A-Za-z0-9]{14}$/;
const LEGACY_SYNTHETIC_HEX_ORDER_REGEX = /^order_[0-9a-f]{14}$/;
const LEGACY_SYNTHETIC_HEX_PAYMENT_REGEX = /^pay_[0-9a-f]{14}$/;
const SUSPICIOUS_ID_PREFIX_REGEX = /^(upi_qr_|upi_utr_|order_sim|order_fake|order_test|order_mock|pay_test_|pay_fake_|pay_sim_|pay_mock_|sim_|fake_|mock_)/i;
const SIMULATED_NOTES_REGEX = /success@razorpay|confirm-upi-qr|simulated|sandbox upi|self-reported utr|utr\s*:/i;

const summarizePaymentRecord = (p, reasons = []) => ({
  paymentId: String(p._id),
  receiptNumber: p.receiptNumber || null,
  memberId: p.member?._id ? String(p.member._id) : p.member ? String(p.member) : null,
  memberEmail: p.member?.user?.email || null,
  planId: p.membershipPlan?._id
    ? String(p.membershipPlan._id)
    : p.membershipPlan
    ? String(p.membershipPlan)
    : null,
  planName: p.membershipPlan?.name || null,
  amount: p.amount,
  currency: p.currency || 'INR',
  paymentMethod: p.paymentMethod,
  status: p.status,
  fulfillmentStatus: p.fulfillmentStatus || null,
  fulfilledAt: p.fulfilledAt || null,
  razorpayOrderId: p.razorpayOrderId || null,
  razorpayPaymentId: p.razorpayPaymentId || null,
  gatewayVerified: Boolean(p.metadata?.gatewayVerified === true),
  verificationSource: p.metadata?.verificationSource || null,
  paymentDate: p.paymentDate || p.createdAt || null,
  reasons,
});

/**
 * Pure read-only analyzer over Payment and Member collections.
 * Performs ZERO database writes.
 */
const analyzeHistoricalPayments = async ({ PaymentModel, MemberModel }) => {
  const Payment = PaymentModel || require('../models/Payment');
  const Member = MemberModel || require('../models/Member');
  require('../models/User');
  require('../models/MembershipPlan');

  // Read-only snapshots via .lean()
  const [payments, members] = await Promise.all([
    Payment.find({})
      .populate({ path: 'member', select: 'user status membershipPlan membershipStartDate membershipEndDate', populate: { path: 'user', select: 'name email' } })
      .populate('membershipPlan', 'name duration price')
      .sort({ createdAt: 1 })
      .lean(),
    Member.find({})
      .select('+appliedPaymentIds user status membershipPlan membershipStartDate membershipEndDate')
      .populate('user', 'name email')
      .populate('membershipPlan', 'name duration price')
      .lean(),
  ]);

  const simulatedRecords = [];
  const syntheticOrSuspiciousGatewayIds = [];
  const paidLackingGatewayEvidence = [];
  const paidMissingFulfillmentMetadata = [];

  const orderIdGroups = new Map();
  const paymentIdGroups = new Map();
  const paidPlanPaymentsByMember = new Map();

  for (const p of payments) {
    const orderId = typeof p.razorpayOrderId === 'string' ? p.razorpayOrderId.trim() : '';
    const rzpPaymentId = typeof p.razorpayPaymentId === 'string' ? p.razorpayPaymentId.trim() : '';
    const notesStr = typeof p.notes === 'string' ? p.notes : '';
    const meta = p.metadata && typeof p.metadata === 'object' ? p.metadata : {};

    if (orderId) {
      if (!orderIdGroups.has(orderId)) orderIdGroups.set(orderId, []);
      orderIdGroups.get(orderId).push(p);
    }
    if (rzpPaymentId) {
      if (!paymentIdGroups.has(rzpPaymentId)) paymentIdGroups.set(rzpPaymentId, []);
      paymentIdGroups.get(rzpPaymentId).push(p);
    }

    // 1. Historical simulated payment records
    const simReasons = [];
    if (meta.flow === 'upi_qr' || meta.simulated === true) {
      simReasons.push('metadata indicates legacy simulated UPI/QR flow');
    }
    if (typeof meta.upiId === 'string' && meta.upiId.toLowerCase() === 'success@razorpay') {
      simReasons.push('client-submitted sandbox VPA success@razorpay');
    }
    if (rzpPaymentId && /^(upi_qr_|upi_utr_|sim_|fake_|mock_)/i.test(rzpPaymentId)) {
      simReasons.push(`simulated/non-Razorpay payment identifier (${rzpPaymentId})`);
    }
    if (SIMULATED_NOTES_REGEX.test(notesStr)) {
      simReasons.push('notes match unverified/simulated confirmation pattern');
    }
    if (simReasons.length > 0) {
      simulatedRecords.push(summarizePaymentRecord(p, simReasons));
    }

    // 2. Synthetic or suspicious gateway identifiers
    const idReasons = [];
    if (orderId) {
      if (SUSPICIOUS_ID_PREFIX_REGEX.test(orderId)) {
        idReasons.push(`suspicious order ID prefix (${orderId})`);
      } else if (LEGACY_SYNTHETIC_HEX_ORDER_REGEX.test(orderId)) {
        idReasons.push(`matches legacy MD5 hex synthetic order ID pattern (${orderId})`);
      } else if (!AUTHENTIC_RZP_ORDER_REGEX.test(orderId)) {
        idReasons.push(`non-standard Razorpay order ID format (${orderId})`);
      }
    }
    if (rzpPaymentId) {
      if (SUSPICIOUS_ID_PREFIX_REGEX.test(rzpPaymentId)) {
        idReasons.push(`suspicious/test payment ID prefix (${rzpPaymentId})`);
      } else if (LEGACY_SYNTHETIC_HEX_PAYMENT_REGEX.test(rzpPaymentId)) {
        idReasons.push(`hex-only payment ID suspicious for synthetic generation (${rzpPaymentId})`);
      } else if (!AUTHENTIC_RZP_PAYMENT_REGEX.test(rzpPaymentId)) {
        idReasons.push(`non-standard Razorpay payment ID format (${rzpPaymentId})`);
      }
    }
    if (idReasons.length > 0) {
      syntheticOrSuspiciousGatewayIds.push(summarizePaymentRecord(p, idReasons));
    }

    // 4. Paid records lacking authoritative gateway evidence
    if (p.status === 'paid') {
      const isExplicitAdminManual =
        meta.verificationSource === 'admin_manual' ||
        (Boolean(p.recordedBy) &&
          !orderId &&
          !rzpPaymentId &&
          (OFFLINE_MANUAL_METHODS.has(p.paymentMethod) ||
            /recorded by administrator|manual|front desk|pos/i.test(notesStr)));

      if (!isExplicitAdminManual) {
        const lackReasons = [];
        if (!orderId) {
          lackReasons.push('missing razorpayOrderId on online paid record');
        }
        if (!rzpPaymentId) {
          lackReasons.push('missing razorpayPaymentId on online paid record');
        }
        if (meta.gatewayVerified !== true) {
          lackReasons.push('missing authoritative server-side gatewayVerified attestation');
        }
        if (simReasons.length > 0 || idReasons.length > 0) {
          lackReasons.push('associated with simulated or synthetic gateway identifiers');
        }

        if (lackReasons.length > 0) {
          paidLackingGatewayEvidence.push(summarizePaymentRecord(p, lackReasons));
        }
      }

      // 5. Paid records with missing or incomplete fulfillment metadata
      const fulfillReasons = [];
      if (!p.fulfillmentStatus) {
        fulfillReasons.push('missing fulfillmentStatus field (legacy pre-Directive-001 record)');
      } else if (p.fulfillmentStatus !== 'fulfilled') {
        fulfillReasons.push(`fulfillmentStatus is '${p.fulfillmentStatus}' rather than 'fulfilled'`);
      }
      if (p.membershipPlan && !p.fulfilledAt) {
        fulfillReasons.push('plan-linked paid record is missing fulfilledAt timestamp');
      }
      if (fulfillReasons.length > 0) {
        paidMissingFulfillmentMetadata.push(summarizePaymentRecord(p, fulfillReasons));
      }

      // Track per-member paid plan-linked payments for duplicate fulfillment inspection
      const memberKey = p.member?._id ? String(p.member._id) : p.member ? String(p.member) : null;
      if (memberKey && p.membershipPlan) {
        if (!paidPlanPaymentsByMember.has(memberKey)) {
          paidPlanPaymentsByMember.set(memberKey, []);
        }
        paidPlanPaymentsByMember.get(memberKey).push(p);
      }
    }
  }

  // 3. Duplicate gateway identifiers across records
  const duplicateGatewayIdentifiers = {
    duplicateOrderIds: [],
    duplicatePaymentIds: [],
  };

  for (const [orderId, docs] of orderIdGroups.entries()) {
    if (docs.length > 1) {
      duplicateGatewayIdentifiers.duplicateOrderIds.push({
        razorpayOrderId: orderId,
        count: docs.length,
        records: docs.map((d) => summarizePaymentRecord(d, ['duplicate razorpayOrderId'])),
      });
    }
  }

  for (const [rzpPaymentId, docs] of paymentIdGroups.entries()) {
    if (docs.length > 1) {
      duplicateGatewayIdentifiers.duplicatePaymentIds.push({
        razorpayPaymentId: rzpPaymentId,
        count: docs.length,
        records: docs.map((d) => summarizePaymentRecord(d, ['duplicate razorpayPaymentId'])),
      });
    }
  }

  // 6. Memberships potentially affected by historical duplicate fulfillment or unverified extensions
  const membersPotentiallyAffected = [];
  const simulatedOrSuspiciousSet = new Set([
    ...simulatedRecords.map((r) => r.paymentId),
    ...syntheticOrSuspiciousGatewayIds.map((r) => r.paymentId),
  ]);

  for (const m of members) {
    const memberIdStr = String(m._id);
    const memberPaidPayments = paidPlanPaymentsByMember.get(memberIdStr) || [];
    if (memberPaidPayments.length === 0) continue;

    const memberReasons = [];
    const appliedSet = new Set((m.appliedPaymentIds || []).map((id) => String(id)));

    // Check if member has paid payments lacking idempotent appliedPaymentIds tracking
    const untrackedPaid = memberPaidPayments.filter((p) => !appliedSet.has(String(p._id)));
    if (untrackedPaid.length > 0) {
      memberReasons.push(
        `${untrackedPaid.length} paid plan payment(s) lack Member.appliedPaymentIds idempotency tracking`
      );
    }

    // Check if member's paid history includes simulated/synthetic payments
    const taintedPaid = memberPaidPayments.filter((p) => simulatedOrSuspiciousSet.has(String(p._id)));
    if (taintedPaid.length > 0) {
      memberReasons.push(
        `${taintedPaid.length} paid plan payment(s) match simulated or synthetic identifier patterns`
      );
    }

    // Check rapid-fire paid plan payments within 5 minutes (classic callback + webhook race symptom)
    for (let i = 1; i < memberPaidPayments.length; i++) {
      const prevTime = new Date(memberPaidPayments[i - 1].paidAt || memberPaidPayments[i - 1].createdAt).getTime();
      const currTime = new Date(memberPaidPayments[i].paidAt || memberPaidPayments[i].createdAt).getTime();
      if (
        Number.isFinite(prevTime) &&
        Number.isFinite(currTime) &&
        Math.abs(currTime - prevTime) <= 5 * 60 * 1000 &&
        String(memberPaidPayments[i - 1].membershipPlan?._id || memberPaidPayments[i - 1].membershipPlan) ===
          String(memberPaidPayments[i].membershipPlan?._id || memberPaidPayments[i].membershipPlan)
      ) {
        memberReasons.push('multiple paid records for the same plan settled within 5 minutes');
        break;
      }
    }

    // Check if membershipEndDate exceeds expected cumulative duration of paid plans from membershipStartDate
    if (m.membershipStartDate && m.membershipEndDate) {
      const start = new Date(m.membershipStartDate);
      const actualEnd = new Date(m.membershipEndDate);
      const expectedTotalMonths = memberPaidPayments.reduce(
        (sum, p) => sum + (Number(p.membershipPlan?.duration) || 1),
        0
      );
      const expectedMaxEnd = new Date(start.getTime());
      expectedMaxEnd.setMonth(expectedMaxEnd.getMonth() + expectedTotalMonths);
      // Allow 7 days buffer for month-length calendar variance
      const excessDays = (actualEnd.getTime() - expectedMaxEnd.getTime()) / (1000 * 60 * 60 * 24);
      if (excessDays > 7) {
        memberReasons.push(
          `membershipEndDate exceeds cumulative paid plan duration by ~${Math.round(excessDays)} days (potential double-extension)`
        );
      }
    }

    if (memberReasons.length > 0) {
      membersPotentiallyAffected.push({
        memberId: memberIdStr,
        name: m.user?.name || null,
        email: m.user?.email || null,
        status: m.status,
        currentPlan: m.membershipPlan?.name || null,
        membershipStartDate: m.membershipStartDate || null,
        membershipEndDate: m.membershipEndDate || null,
        paidPlanPaymentsCount: memberPaidPayments.length,
        appliedPaymentIdsCount: appliedSet.size,
        reasons: memberReasons,
      });
    }
  }

  const indexMigrationBlockers =
    duplicateGatewayIdentifiers.duplicateOrderIds.length +
    duplicateGatewayIdentifiers.duplicatePaymentIds.length;

  return {
    generatedAt: new Date().toISOString(),
    mode: 'READ_ONLY',
    writesPerformed: 0,
    totals: {
      totalPaymentsScanned: payments.length,
      totalMembersScanned: members.length,
      simulatedRecordsCount: simulatedRecords.length,
      syntheticOrSuspiciousGatewayIdsCount: syntheticOrSuspiciousGatewayIds.length,
      duplicateOrderIdGroupsCount: duplicateGatewayIdentifiers.duplicateOrderIds.length,
      duplicatePaymentIdGroupsCount: duplicateGatewayIdentifiers.duplicatePaymentIds.length,
      paidLackingGatewayEvidenceCount: paidLackingGatewayEvidence.length,
      paidMissingFulfillmentMetadataCount: paidMissingFulfillmentMetadata.length,
      membersPotentiallyAffectedCount: membersPotentiallyAffected.length,
      uniqueIndexReady: indexMigrationBlockers === 0,
    },
    findings: {
      simulatedRecords,
      syntheticOrSuspiciousGatewayIds,
      duplicateGatewayIdentifiers,
      paidLackingGatewayEvidence,
      paidMissingFulfillmentMetadata,
      membersPotentiallyAffected,
    },
  };
};

const formatHumanReadableReport = (report) => {
  const lines = [
    '========================================================================',
    ' IRONFORGE GYM — READ-ONLY HISTORICAL PAYMENT RECONCILIATION REPORT',
    '========================================================================',
    `Generated At             : ${report.generatedAt}`,
    `Execution Mode           : ${report.mode} (0 writes / 0 mutations)`,
    `Total Payments Scanned   : ${report.totals.totalPaymentsScanned}`,
    `Total Members Scanned    : ${report.totals.totalMembersScanned}`,
    '------------------------------------------------------------------------',
    `1. Simulated Payment Records                 : ${report.totals.simulatedRecordsCount}`,
    `2. Synthetic / Suspicious Gateway IDs        : ${report.totals.syntheticOrSuspiciousGatewayIdsCount}`,
    `3. Duplicate Razorpay Order ID Groups        : ${report.totals.duplicateOrderIdGroupsCount}`,
    `   Duplicate Razorpay Payment ID Groups      : ${report.totals.duplicatePaymentIdGroupsCount}`,
    `4. Paid Records Lacking Gateway Evidence     : ${report.totals.paidLackingGatewayEvidenceCount}`,
    `5. Paid Records Missing Fulfillment Metadata : ${report.totals.paidMissingFulfillmentMetadataCount}`,
    `6. Memberships Potentially Affected          : ${report.totals.membersPotentiallyAffectedCount}`,
    `Partial Unique Index Ready (No Duplicates)   : ${report.totals.uniqueIndexReady ? 'YES' : 'NO — RESOLVE DUPLICATES FIRST'}`,
    '========================================================================',
  ];
  return lines.join('\n');
};

if (require.main === module) {
  require('dotenv').config();
  const mongoose = require('mongoose');

  const runCli = async () => {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      console.error('[Reconcile] MONGODB_URI is required to run read-only audit.');
      process.exit(1);
    }

    await mongoose.connect(uri, {
      readPreference: 'secondaryPreferred',
      autoIndex: false, // Strictly read-only: do not build or alter indexes during audit!
    });

    try {
      const report = await analyzeHistoricalPayments({});
      if (process.argv.includes('--json')) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(formatHumanReadableReport(report));
      }
    } finally {
      await mongoose.connection.close();
    }
  };

  runCli().catch((err) => {
    console.error('[Reconcile Error]', err.message);
    process.exit(1);
  });
}

module.exports = {
  analyzeHistoricalPayments,
  formatHumanReadableReport,
};
