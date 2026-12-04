/**
 * Idempotent IronForge Membership Plan Synchronization Utility
 *
 * SAFETY GUARANTEES:
 * 1. Defaults to READ-ONLY DRY-RUN mode (`--apply` is required to write).
 * 2. Preserves all existing `MembershipPlan._id` ObjectIds in-place so historical
 *    `Member.membershipPlan` and `Payment.membershipPlan` references never break.
 * 3. NEVER deletes plans, NEVER modifies `Member` subscriptions, and NEVER modifies
 *    historical `Payment` amounts or receipts.
 *
 * Usage:
 *   Dry-run preview (read-only):  node src/scripts/syncMembershipPlans.js
 *   Apply synchronization:        node src/scripts/syncMembershipPlans.js --apply
 */

const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const MembershipPlan = require('../models/MembershipPlan');
const Member = require('../models/Member');
const Payment = require('../models/Payment');
const { syncCanonicalPlans } = require('../config/canonicalPlans');

const runSync = async () => {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const asJson = args.includes('--json');

  try {
    const conn = await connectDB();
    if (!conn || mongoose.connection.readyState !== 1) {
      throw new Error('Could not establish active MongoDB connection.');
    }

    const existingPlans = await MembershipPlan.find({}).sort({ price: 1 }).lean();
    const totalMembersBefore = await Member.countDocuments();
    const totalPaymentsBefore = await Payment.countDocuments();

    const planUsage = await Promise.all(
      existingPlans.map(async (p) => ({
        _id: p._id.toString(),
        name: p.name,
        price: p.price,
        duration: p.duration,
        status: p.status,
        memberCount: await Member.countDocuments({ membershipPlan: p._id }),
        paymentCount: await Payment.countDocuments({ membershipPlan: p._id }),
      }))
    );

    const result = await syncCanonicalPlans(MembershipPlan, { apply });

    const finalPlans = apply
      ? await MembershipPlan.find({ status: 'active' }).sort({ price: 1 }).lean()
      : null;
    const totalMembersAfter = apply ? await Member.countDocuments() : totalMembersBefore;
    const totalPaymentsAfter = apply ? await Payment.countDocuments() : totalPaymentsBefore;

    const summary = {
      mode: apply ? 'APPLIED' : 'DRY_RUN_READ_ONLY',
      database: {
        host: mongoose.connection.host,
        name: mongoose.connection.name,
      },
      integrityCounts: {
        membersBefore: totalMembersBefore,
        membersAfter: totalMembersAfter,
        paymentsBefore: totalPaymentsBefore,
        paymentsAfter: totalPaymentsAfter,
      },
      existingCatalogBefore: planUsage,
      plannedOrAppliedOperations: result.operations,
      ...(finalPlans
        ? {
            activeCatalogAfter: finalPlans.map((p) => ({
              _id: p._id.toString(),
              name: p.name,
              price: p.price,
              duration: p.duration,
              status: p.status,
              featuresCount: Array.isArray(p.features) ? p.features.length : 0,
            })),
          }
        : {}),
    };

    if (asJson) {
      console.log(JSON.stringify(summary, null, 2));
    } else {
      console.log('\n====================================================================');
      console.log(
        apply
          ? '✅ IRONFORGE MEMBERSHIP PLAN SYNC — APPLIED'
          : '🔍 IRONFORGE MEMBERSHIP PLAN SYNC — DRY RUN (NO DB WRITES)'
      );
      console.log('====================================================================');
      console.log(`Database : ${summary.database.host} / ${summary.database.name}`);
      console.log(
        `Records  : Members=${totalMembersAfter} (unchanged), Payments=${totalPaymentsAfter} (unchanged)\n`
      );

      console.log('Existing Plans Before Sync:');
      if (planUsage.length === 0) {
        console.log('  (none)');
      } else {
        for (const p of planUsage) {
          console.log(
            `  - [${p._id}] ${p.name}: ₹${p.price} / ${p.duration} mo (${p.status}) | Members=${p.memberCount}, Payments=${p.paymentCount}`
          );
        }
      }

      console.log('\nSynchronization Plan:');
      for (const op of result.operations) {
        if (op.action === 'create') {
          console.log(
            `  + CREATE "${op.after.name}" -> ₹${op.after.price} / ${op.after.duration} mo (${op.after.features.length} features)`
          );
        } else if (op.action === 'update') {
          console.log(
            `  ~ UPDATE [${op.existingId}] "${op.before.name}" (₹${op.before.price}/${op.before.duration}mo) -> "${op.after.name}" (₹${op.after.price}/${op.after.duration}mo)`
          );
        } else {
          console.log(
            `  = NOOP   [${op.existingId}] "${op.after.name}" already synchronized (₹${op.after.price}/${op.after.duration}mo)`
          );
        }
      }

      if (!apply) {
        console.log('\n[DRY-RUN] Zero database changes were made.');
        console.log('To apply after owner approval, run: node src/scripts/syncMembershipPlans.js --apply\n');
      } else {
        console.log('\nActive Catalog After Sync:');
        for (const p of summary.activeCatalogAfter) {
          console.log(`  * [${p._id}] ${p.name} — ₹${p.price} / ${p.duration} mo (${p.featuresCount} features)`);
        }
        console.log('');
      }
    }
  } catch (err) {
    console.error(`[Plan Sync Error] ${err.message}`);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  }
};

if (require.main === module) {
  runSync();
}

module.exports = { runSync };
