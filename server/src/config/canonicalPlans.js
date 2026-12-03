/**
 * Canonical IronForge Membership Plan Catalog (INR)
 *
 * Single authoritative definition used by local seeds, demonstration environments,
 * and the idempotent production plan synchronization procedure (`syncMembershipPlans.js`).
 */

const CANONICAL_MEMBERSHIP_PLANS = Object.freeze([
  {
    name: 'Basic',
    aliases: ['Basic', 'Basic Plan'],
    description: 'Ideal for independent lifters seeking essential gym floor access.',
    duration: 1, // 1 month
    price: 499,
    features: [
      'Full Gym Floor & Weights Access',
      'Standard Locker Room & Showers',
      'Free Fitness & Body Composition Assessment',
      'IronForge Mobile Member Portal Access',
      'Standard Operating Hours (6am - 10pm)',
    ],
    status: 'active',
  },
  {
    name: 'Standard',
    aliases: ['Standard', 'Standard Plan'],
    description: 'Our most popular choice for committed athletes seeking balanced results.',
    duration: 3, // 3 months
    price: 1299,
    features: [
      'Everything in Basic Plan',
      'Unlimited Group & HIIT Studio Classes',
      '1 Complimentary 1-on-1 PT Session per Month',
      'Customized Workout Plan Generation',
      'Guest Pass (1 free pass per month)',
      'Nutrition & Macro Guidance Checklist',
    ],
    status: 'active',
  },
  {
    name: 'Premium Elite',
    aliases: ['Premium Elite', 'Premium Plan', 'Premium'],
    description: 'The ultimate VIP tier with round-the-clock access & dedicated trainer support.',
    duration: 12, // 12 months
    price: 3999,
    features: [
      'Everything in Standard Plan',
      '24/7 Unlimited RFID Card Access',
      'Dedicated Assigned Personal Coach',
      'Weekly Workout Split & Progress Reviews',
      'Infrared Sauna & Recovery Lounge Access',
      'Complimentary Protein Shakes (2 per week)',
      'Unlimited Monthly Guest Passes',
    ],
    status: 'active',
  },
]);

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const arraysEqual = (a, b) => {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((val, idx) => val === b[idx]);
};

/**
 * Idempotently synchronize the 3 canonical membership plans without deleting any
 * existing plans or breaking historical Member / Payment ObjectId references.
 *
 * @param {import('mongoose').Model} MembershipPlanModel
 * @param {{ apply?: boolean }} options - Defaults to dry-run (`apply: false`)
 */
const syncCanonicalPlans = async (MembershipPlanModel, { apply = false } = {}) => {
  const operations = [];
  const syncedPlans = {};

  for (const spec of CANONICAL_MEMBERSHIP_PLANS) {
    // Match exact canonical name first, then case-insensitive aliases
    let existing = await MembershipPlanModel.findOne({ name: spec.name });
    if (!existing) {
      const aliasPatterns = spec.aliases.map((a) => new RegExp(`^${escapeRegex(a)}$`, 'i'));
      existing = await MembershipPlanModel.findOne({ name: { $in: aliasPatterns } });
    }

    if (!existing) {
      operations.push({
        action: 'create',
        canonicalName: spec.name,
        existingId: null,
        before: null,
        after: {
          name: spec.name,
          description: spec.description,
          duration: spec.duration,
          price: spec.price,
          features: [...spec.features],
          status: spec.status,
        },
      });

      if (apply) {
        const created = await MembershipPlanModel.create({
          name: spec.name,
          description: spec.description,
          duration: spec.duration,
          price: spec.price,
          features: [...spec.features],
          status: spec.status,
        });
        syncedPlans[spec.name] = created;
      }
      continue;
    }

    const beforeSnapshot = {
      name: existing.name,
      description: existing.description || '',
      duration: Number(existing.duration),
      price: Number(existing.price),
      features: Array.isArray(existing.features) ? [...existing.features] : [],
      status: existing.status,
    };

    // Check if renaming from an alias (e.g. 'Basic Plan' -> 'Basic') would collide with another doc
    let targetName = spec.name;
    if (existing.name !== spec.name) {
      const collision = await MembershipPlanModel.findOne({
        name: spec.name,
        _id: { $ne: existing._id },
      });
      if (collision) {
        targetName = existing.name;
      }
    }

    const needsUpdate =
      existing.name !== targetName ||
      (existing.description || '') !== spec.description ||
      Number(existing.duration) !== spec.duration ||
      Number(existing.price) !== spec.price ||
      !arraysEqual(existing.features || [], spec.features) ||
      existing.status !== spec.status;

    const afterSnapshot = {
      name: targetName,
      description: spec.description,
      duration: spec.duration,
      price: spec.price,
      features: [...spec.features],
      status: spec.status,
    };

    operations.push({
      action: needsUpdate ? 'update' : 'noop',
      canonicalName: spec.name,
      existingId: existing._id.toString(),
      before: beforeSnapshot,
      after: afterSnapshot,
    });

    if (apply && needsUpdate) {
      existing.name = afterSnapshot.name;
      existing.description = afterSnapshot.description;
      existing.duration = afterSnapshot.duration;
      existing.price = afterSnapshot.price;
      existing.features = afterSnapshot.features;
      existing.status = afterSnapshot.status;
      await existing.save();
    }

    syncedPlans[spec.name] = existing;
  }

  return {
    applied: Boolean(apply),
    operations,
    syncedPlans,
  };
};

module.exports = {
  CANONICAL_MEMBERSHIP_PLANS,
  syncCanonicalPlans,
};
