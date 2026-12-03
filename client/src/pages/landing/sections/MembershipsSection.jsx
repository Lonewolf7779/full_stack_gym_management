import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Sparkles, ArrowRight, Loader2, ShieldCheck } from 'lucide-react';
import Card from '../../../components/common/Card';
import Button from '../../../components/common/Button';
import Badge from '../../../components/common/Badge';
import { membershipPlansApi } from '../../../services/api';
import { useAuth } from '../../../context/AuthContext';

const FALLBACK_CATALOG_PREVIEW = [
  {
    _id: null,
    name: 'Basic',
    description: 'Ideal for independent lifters seeking essential gym floor access.',
    duration: 1,
    price: 499,
    features: [
      'Full Gym Floor & Weights Access',
      'Standard Locker Room & Showers',
      'Free Fitness & Body Composition Assessment',
      'IronForge Mobile Member Portal Access',
      'Standard Operating Hours (6am - 10pm)',
    ],
  },
  {
    _id: null,
    name: 'Standard',
    description: 'Our most popular choice for committed athletes seeking balanced results.',
    duration: 3,
    price: 1299,
    features: [
      'Everything in Basic Plan',
      'Unlimited Group & HIIT Studio Classes',
      '1 Complimentary 1-on-1 PT Session per Month',
      'Customized Workout Plan Generation',
      'Guest Pass (1 free pass per month)',
      'Nutrition & Macro Guidance Checklist',
    ],
  },
  {
    _id: null,
    name: 'Premium Elite',
    description: 'The ultimate VIP tier with round-the-clock access & dedicated trainer support.',
    duration: 12,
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
  },
];

const TIER_NOT_INCLUDED = {
  basic: [
    'Personal Trainer Consultation',
    'Unlimited Group Studio Classes',
    '24/7 RFID Keycard Access',
    'Sauna & Recovery Lounge',
  ],
  standard: [
    '24/7 All-Hours Facility Access',
    'Private VIP Recovery & Sauna Suite',
  ],
};

const getTierPresentation = (plan, index, total) => {
  const normalized = String(plan?.name || '').trim().toLowerCase();
  if (normalized.includes('standard') || (total === 3 && index === 1)) {
    return {
      popular: true,
      badge: 'Most Popular',
      notIncluded: TIER_NOT_INCLUDED.standard,
    };
  }
  if (normalized.includes('premium') || normalized.includes('elite') || Number(plan?.duration) >= 12) {
    return {
      popular: false,
      badge: 'VIP All-Inclusive',
      notIncluded: [],
    };
  }
  if (normalized.includes('basic') || (total >= 2 && index === 0)) {
    return {
      popular: false,
      badge: 'Starter',
      notIncluded: TIER_NOT_INCLUDED.basic,
    };
  }
  return {
    popular: false,
    badge: `${plan?.duration || 1}M Access`,
    notIncluded: [],
  };
};

const formatDurationLabel = (months) => {
  const n = Number(months) || 1;
  return n === 1 ? '1 month' : `${n} months`;
};

export default function MembershipsSection() {
  const navigate = useNavigate();
  const { isAuthenticated, user } = useAuth();
  const [catalogPlans, setCatalogPlans] = useState([]);
  const [loadingPlans, setLoadingPlans] = useState(true);

  useEffect(() => {
    let mounted = true;
    const fetchPlans = async () => {
      try {
        setLoadingPlans(true);
        const activePlans = await membershipPlansApi.getAll({ activeOnly: true });
        if (mounted && Array.isArray(activePlans) && activePlans.length > 0) {
          setCatalogPlans(activePlans);
        }
      } catch (err) {
        console.warn('[Landing Memberships] Falling back to static catalog preview:', err.message);
      } finally {
        if (mounted) {
          setLoadingPlans(false);
        }
      }
    };
    fetchPlans();
    return () => {
      mounted = false;
    };
  }, []);

  const displayedPlans = catalogPlans.length > 0 ? catalogPlans : FALLBACK_CATALOG_PREVIEW;

  const handleSelectPlan = (plan) => {
    const validId = typeof plan?._id === 'string' && /^[0-9a-fA-F]{24}$/.test(plan._id) ? plan._id : null;
    if (isAuthenticated && user?.role === 'member') {
      navigate(validId ? `/member?planId=${validId}&checkout=1` : '/member');
      return;
    }
    if (isAuthenticated && user?.role === 'admin') {
      navigate('/admin');
      return;
    }
    if (isAuthenticated && user?.role === 'trainer') {
      navigate('/trainer');
      return;
    }
    navigate(validId ? `/register?planId=${validId}` : '/register');
  };

  return (
    <section id="memberships" className="section memberships-section">
      <div className="glow-ambient-cyan" style={{ top: '10%', right: '-150px' }}></div>
      <div className="container">
        {/* Section Header */}
        <div className="section-header">
          <span className="section-subtitle">MEMBERSHIP TIERS</span>
          <h2 className="section-title">
            FLEXIBLE PLANS BUILT FOR <span className="text-gradient-orange">YOUR GOALS.</span>
          </h2>
          <p className="section-desc">
            Transparent INR pricing with zero initiation fees or hidden cancellation penalties. Select the tier that
            empowers your routine.
          </p>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              marginTop: '0.85rem',
              padding: '0.42rem 0.95rem',
              borderRadius: '999px',
              background: 'rgba(255, 77, 0, 0.1)',
              border: '1px solid rgba(255, 77, 0, 0.28)',
              fontSize: '0.8rem',
              fontWeight: 700,
              color: 'var(--text-secondary)',
            }}
          >
            <ShieldCheck size={15} style={{ color: 'var(--primary)' }} />
            <span>Instant Online Activation via Official Razorpay Checkout (INR)</span>
            {loadingPlans && <Loader2 size={14} className="spin-icon" style={{ marginLeft: '0.25rem' }} />}
          </div>
        </div>

        {/* Pricing Cards Grid */}
        <div className="grid-3 pricing-grid">
          {displayedPlans.map((plan, index) => {
            const tierMeta = getTierPresentation(plan, index, displayedPlans.length);
            const durationMonths = Number(plan.duration) || 1;
            const totalInr = Number(plan.price) || 0;
            const effectiveMonthly = Math.round(totalInr / durationMonths);

            return (
              <Card
                key={plan._id || plan.name}
                className={`pricing-card ${tierMeta.popular ? 'pricing-card-popular' : ''}`}
                hoverEffect={true}
                glow={tierMeta.popular}
                padding="normal"
              >
                {tierMeta.popular && (
                  <div className="popular-ribbon">
                    <Sparkles size={14} />
                    <span>RECOMMENDED</span>
                  </div>
                )}

                <div className="pricing-card-header">
                  <div className="plan-title-row">
                    <h3 className="plan-name">{plan.name}</h3>
                    <Badge variant={tierMeta.popular ? 'primary' : 'outline'} size="sm">
                      {tierMeta.badge}
                    </Badge>
                  </div>
                  <p className="plan-tagline">
                    {plan.description || 'Full-access IronForge athletic membership package.'}
                  </p>

                  <div className="price-display">
                    <span className="currency">₹</span>
                    <span className="amount">{totalInr.toLocaleString('en-IN')}</span>
                    <span className="period">/ {formatDurationLabel(durationMonths)}</span>
                  </div>
                  <span className="billed-note">
                    {durationMonths > 1
                      ? `₹${effectiveMonthly.toLocaleString('en-IN')}/mo effective · Full ${durationMonths}-month access`
                      : 'Flexible 30-day pass · Renew or upgrade anytime'}
                  </span>
                </div>

                <div className="pricing-divider"></div>

                <div className="plan-features-list">
                  <span className="features-headline">Included Features:</span>
                  <ul>
                    {(plan.features || []).map((feat, idx) => (
                      <li key={idx} className="feature-item-yes">
                        <Check size={17} className="check-icon" />
                        <span>{feat}</span>
                      </li>
                    ))}
                    {tierMeta.notIncluded.map((feat, idx) => (
                      <li key={`no-${idx}`} className="feature-item-no">
                        <span className="cross-dot">&times;</span>
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pricing-card-footer">
                  <Button
                    variant={tierMeta.popular ? 'primary' : 'secondary'}
                    fullWidth
                    size="lg"
                    icon={ArrowRight}
                    onClick={() => handleSelectPlan(plan)}
                  >
                    Select {plan.name}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
}
