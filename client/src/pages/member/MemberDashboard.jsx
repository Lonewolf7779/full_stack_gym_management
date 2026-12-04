import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  UserCheck,
  CreditCard,
  Award,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Clock,
  Phone,
  Mail,
  MapPin,
  HeartPulse,
  Edit2,
  Sparkles,
  Shield,
  ShieldCheck,
  QrCode,
  Landmark,
  Wallet,
  Loader2,
  Info,
  XCircle,
  Dumbbell,
  Layers,
  Flame,
  Target,
  Activity,
  LogIn,
  LogOut,
  TrendingUp,
  CheckSquare,
  Timer,
  Receipt,
  Check,
  Zap,
  DollarSign,
  TrendingDown,
  Plus,
  Trash2,
  LineChart,
  Scale,
  RefreshCw,
} from 'lucide-react';
import Button from '../../components/common/Button';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import Modal from '../../components/common/Modal';
import {
  dashboardApi,
  membersApi,
  trainingPlansApi,
  attendanceApi,
  membershipPlansApi,
  paymentsApi,
  progressApi,
} from '../../services/api';
import './MemberDashboard.css';
import '../admin/AdminDashboard.css';

const ACTIVE_ORDER_STORAGE_KEY = 'ironforge_active_checkout_order';
const POLL_BACKOFF_DELAYS_MS = [2000, 4000, 8000, 15000, 25000];

const CHECKOUT_PAYMENT_OPTIONS = [
  {
    id: 'credit_card',
    title: 'Credit Card',
    description: 'Instant authorization with major credit networks.',
    meta: 'Visa · Mastercard · RuPay',
  },
  {
    id: 'debit_card',
    title: 'Debit Card',
    description: 'Direct bank debit card checkout with OTP security.',
    meta: 'All Domestic Bank Cards',
  },
  {
    id: 'upi',
    title: 'UPI / QR',
    description: 'Scan dynamic QR on desktop or pay via any UPI app.',
    meta: 'QR · GPay · PhonePe · BHIM',
  },
  {
    id: 'netbanking',
    title: 'Netbanking',
    description: 'Direct online banking across major Indian banks.',
    meta: 'All Supported Indian Banks',
  },
  {
    id: 'wallet',
    title: 'Wallet',
    description: 'Fast checkout with supported digital wallets.',
    meta: 'Supported Digital Wallets',
  },
];

function PaymentMethodSvgIcon({ methodId }) {
  switch (methodId) {
    case 'credit_card':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2" y="4.5" width="20" height="15" rx="3" stroke="currentColor" strokeWidth="1.8" />
          <path d="M2 9.5H22" stroke="currentColor" strokeWidth="1.8" />
          <rect x="5.5" y="13" width="4" height="3" rx="0.8" fill="currentColor" />
          <circle cx="16.5" cy="14.5" r="1.4" fill="currentColor" fillOpacity="0.85" />
          <circle cx="18.3" cy="14.5" r="1.4" fill="currentColor" fillOpacity="0.5" />
        </svg>
      );
    case 'debit_card':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="2" y="5" width="16" height="12.5" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
          <path d="M2 9.2H18" stroke="currentColor" strokeWidth="1.8" />
          <path d="M5.2 13.5H9.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path
            d="M18.5 11.5L21.5 12.8V15.6C21.5 17.8 20.2 19.5 18.5 20.3C16.8 19.5 15.5 17.8 15.5 15.6V12.8L18.5 11.5Z"
            fill="currentColor"
            fillOpacity="0.2"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'upi':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="3" width="6.5" height="6.5" rx="1.3" stroke="currentColor" strokeWidth="1.8" />
          <rect x="14.5" y="3" width="6.5" height="6.5" rx="1.3" stroke="currentColor" strokeWidth="1.8" />
          <rect x="3" y="14.5" width="6.5" height="6.5" rx="1.3" stroke="currentColor" strokeWidth="1.8" />
          <rect x="5.3" y="5.3" width="1.9" height="1.9" fill="currentColor" />
          <rect x="16.8" y="5.3" width="1.9" height="1.9" fill="currentColor" />
          <rect x="5.3" y="16.8" width="1.9" height="1.9" fill="currentColor" />
          <path
            d="M15.5 13.5L13.5 17.5H16.8L15.5 21L19.8 16.5H16.6L18 13.5H15.5Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'netbanking':
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M3 9.5L12 4L21 9.5H3Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M5.5 9.5V17.5M9.8 9.5V17.5M14.2 9.5V17.5M18.5 9.5V17.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M3 20H21" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M3.5 7.5C3.5 6.12 4.62 5 6 5H18.5C19.6 5 20.5 5.9 20.5 7V17.5C20.5 18.88 19.38 20 18 20H6C4.62 20 3.5 18.88 3.5 17.5V7.5Z"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <path d="M15.5 10.5H20.5V14.5H15.5C14.4 14.5 13.5 13.6 13.5 12.5C13.5 11.4 14.4 10.5 15.5 10.5Z" stroke="currentColor" strokeWidth="1.7" />
          <circle cx="16" cy="12.5" r="1" fill="currentColor" />
        </svg>
      );
  }
}

const getPlanTierTag = (plan, index = 0, total = 3) => {
  const n = String(plan?.name || '').toLowerCase();
  if (n.includes('standard') || (total === 3 && index === 1)) {
    return { label: 'Most Popular', popular: true };
  }
  if (n.includes('premium') || n.includes('elite') || Number(plan?.duration) >= 12) {
    return { label: 'VIP Tier', popular: false };
  }
  if (n.includes('basic') || index === 0) {
    return { label: 'Starter', popular: false };
  }
  return { label: `${plan?.duration || 1}M Pass`, popular: false };
};

const formatPlanDuration = (months) => {
  const d = Number(months) || 1;
  return d === 1 ? '1 Month' : `${d} Months`;
};

const CHECKOUT_LIFECYCLE_META = {
  creating_order: {
    label: 'Creating secure payment order',
    detail: 'Validating authoritative plan pricing and creating an encrypted Razorpay order...',
    tone: 'info',
    spinning: true,
  },
  opening_checkout: {
    label: 'Opening Razorpay Checkout',
    detail: 'Initializing official Razorpay Standard Checkout window...',
    tone: 'info',
    spinning: true,
  },
  awaiting_payment: {
    label: 'Awaiting payment',
    detail: 'Complete your payment inside the Razorpay Checkout window.',
    tone: 'info',
    spinning: true,
  },
  verifying_payment: {
    label: 'Verifying payment',
    detail: 'Confirming cryptographic signature and captured transaction status with Razorpay...',
    tone: 'info',
    spinning: true,
  },
  payment_pending: {
    label: 'Payment pending',
    detail: 'Awaiting confirmation from your bank or UPI app. Status is checked automatically.',
    tone: 'warning',
    spinning: true,
  },
  paid_and_active: {
    label: 'Payment successful',
    detail: 'Payment verified with Razorpay and your IronForge membership is active!',
    tone: 'success',
    spinning: false,
  },
  payment_failed: {
    label: 'Payment failed',
    detail: 'Transaction was not captured. Your membership was not charged—you may try again safely.',
    tone: 'danger',
    spinning: false,
  },
  payment_cancelled: {
    label: 'Payment cancelled',
    detail: 'Checkout was closed before completion. If you already approved a UPI payment, click Check Payment Status.',
    tone: 'neutral',
    spinning: false,
  },
  activation_pending: {
    label: 'Payment received, membership activation pending',
    detail: 'Your payment is confirmed as captured on Razorpay while membership activation completes. Click Retry Activation below or share your Order ID with front-desk support.',
    tone: 'warning',
    spinning: false,
  },
  payment_refunded: {
    label: 'Payment refunded',
    detail: 'This payment was refunded through the payment gateway.',
    tone: 'neutral',
    spinning: false,
  },
};

const formatPaymentMethodLabel = (method) => {
  switch (method) {
    case 'credit_card':
      return 'Credit Card';
    case 'debit_card':
      return 'Debit Card';
    case 'upi':
      return 'UPI / QR';
    case 'netbanking':
      return 'Netbanking';
    case 'wallet':
      return 'Wallet';
    case 'card':
      return 'Card';
    case 'cash':
      return 'Cash';
    case 'bank_transfer':
      return 'Bank Transfer';
    case 'razorpay':
      return 'Razorpay Checkout';
    default:
      return method || 'Online';
  }
};

export default function MemberDashboard() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const [dashboardData, setDashboardData] = useState(null);
  const [activePlan, setActivePlan] = useState(null);
  const [assignedExercises, setAssignedExercises] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  // Attendance States
  const [todayStatus, setTodayStatus] = useState({
    isCheckedIn: false,
    isCompleted: false,
    attendance: null,
  });
  const [todayLoading, setTodayLoading] = useState(false);
  const [checkInLoading, setCheckInLoading] = useState(false);
  const [checkOutLoading, setCheckOutLoading] = useState(false);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [attendanceStats, setAttendanceStats] = useState({
    totalDays: 0,
    thisMonthDays: 0,
    currentMonthPercentage: 0,
    completedSessions: 0,
  });
  const [loadingAttendance, setLoadingAttendance] = useState(false);

  // Payments & Membership Billing States
  const [paymentsList, setPaymentsList] = useState([]);
  const [paymentsSummary, setPaymentsSummary] = useState({
    totalSpent: 0,
    totalPaidTransactions: 0,
  });
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [availablePlans, setAvailablePlans] = useState([]);
  const [renewModalOpen, setRenewModalOpen] = useState(false);
  const [selectedPlanForPurchase, setSelectedPlanForPurchase] = useState(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('upi');
  const [gatewayConfig, setGatewayConfig] = useState({
    loading: true,
    available: true,
    mode: 'test',
    demoMode: false,
    verifiedByGateway: false,
    methods: {
      credit_card: true,
      debit_card: true,
      upi: true,
      netbanking: true,
      wallet: true,
    },
    methodDetails: null,
    errorMessage: '',
  });
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [demoCheckoutSession, setDemoCheckoutSession] = useState(null);
  const [checkoutLifecycle, setCheckoutLifecycle] = useState(null);
  const [checkoutStatusDetail, setCheckoutStatusDetail] = useState('');
  const [activeOrderContext, setActiveOrderContext] = useState(null);
  const [checkingOrderStatus, setCheckingOrderStatus] = useState(false);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState(null);

  const inFlightCheckoutRef = useRef(false);
  const pollTimerRef = useRef(null);
  const methodOptionRefs = useRef({});
  const autoReconciledInitialRef = useRef(false);

  // Fitness Progress & Body Composition States
  const [progressRecords, setProgressRecords] = useState([]);
  const [progressStats, setProgressStats] = useState({
    totalRecords: 0,
    currentWeight: null,
    startingWeight: null,
    weightChange: null,
    currentBodyFat: null,
    startingBodyFat: null,
    bodyFatChange: null,
    latestChest: null,
    latestWaist: null,
    latestHips: null,
    latestArms: null,
    latestThighs: null,
    lastRecordedDate: null,
  });
  const [trendPoints, setTrendPoints] = useState([]);
  const [loadingProgress, setLoadingProgress] = useState(false);
  const [progressModalOpen, setProgressModalOpen] = useState(false);
  const [editingProgressId, setEditingProgressId] = useState(null);
  const [progressForm, setProgressForm] = useState({
    weight: '',
    bodyFatPercentage: '',
    chest: '',
    waist: '',
    hips: '',
    arms: '',
    thighs: '',
    notes: '',
    recordedAt: '',
  });
  const [progressError, setProgressError] = useState('');
  const [savingProgress, setSavingProgress] = useState(false);

  // Edit Profile Modal
  const [editProfileModalOpen, setEditProfileModalOpen] = useState(false);
  const [profileForm, setProfileForm] = useState({
    name: '',
    phone: '',
    gender: 'unspecified',
    dateOfBirth: '',
    address: '',
    emergencyName: '',
    emergencyPhone: '',
    emergencyRelation: '',
  });

  const [submitting, setSubmitting] = useState(false);

  const loadProgressHistory = useCallback(async () => {
    try {
      setLoadingProgress(true);
      const res = await progressApi.getMyProgress();
      if (res) {
        setProgressRecords(res.records || []);
        if (res.stats) setProgressStats(res.stats);
        if (res.trendPoints) setTrendPoints(res.trendPoints);
      }
    } catch (err) {
      console.warn('[Progress] Error fetching progress history:', err.message);
    } finally {
      setLoadingProgress(false);
    }
  }, []);

  const loadMemberData = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const data = await dashboardApi.getMemberData();
      setDashboardData(data);
      setActivePlan(data.activeTrainingPlan || null);
      setAssignedExercises(data.assignedExercises || []);

      if (data.member) {
        setProfileForm({
          name: data.member.user?.name || '',
          phone: data.member.phone || '',
          gender: data.member.gender || 'unspecified',
          dateOfBirth: data.member.dateOfBirth ? data.member.dateOfBirth.split('T')[0] : '',
          address: data.member.address || '',
          emergencyName: data.member.emergencyContact?.name || '',
          emergencyPhone: data.member.emergencyContact?.phone || '',
          emergencyRelation: data.member.emergencyContact?.relation || '',
        });
      }
    } catch (err) {
      setError(err.message || 'Failed to load member dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTodayStatus = useCallback(async () => {
    try {
      setTodayLoading(true);
      const res = await attendanceApi.getTodayStatus();
      setTodayStatus(res || { isCheckedIn: false, isCompleted: false, attendance: null });
    } catch (err) {
      console.warn('[Attendance] Error fetching today status:', err.message);
    } finally {
      setTodayLoading(false);
    }
  }, []);

  const loadAttendanceHistory = useCallback(async () => {
    try {
      setLoadingAttendance(true);
      const res = await attendanceApi.getMyAttendance();
      if (res) {
        setAttendanceRecords(res.records || []);
        if (res.stats) setAttendanceStats(res.stats);
      }
    } catch (err) {
      console.warn('[Attendance] Error fetching history:', err.message);
    } finally {
      setLoadingAttendance(false);
    }
  }, []);

  const loadPaymentHistory = useCallback(async () => {
    try {
      setLoadingPayments(true);
      const res = await paymentsApi.getMyPayments();
      if (res) {
        setPaymentsList(res.payments || []);
        if (res.summary) setPaymentsSummary(res.summary);
      }
    } catch (err) {
      console.warn('[Payments] Error fetching payment history:', err.message);
    } finally {
      setLoadingPayments(false);
    }
  }, []);

  const loadAvailablePlans = useCallback(async () => {
    try {
      const res = await membershipPlansApi.getAll({ activeOnly: true });
      const activeOnly = (res || []).filter((p) => p.status === 'active');
      setAvailablePlans(activeOnly);
      if (activeOnly.length > 0 && !selectedPlanForPurchase) {
        const preferredDefault =
          activeOnly.find((p) => String(p.name || '').toLowerCase().includes('standard')) ||
          activeOnly[0];
        setSelectedPlanForPurchase(preferredDefault);
      }
    } catch (err) {
      console.warn('[Plans] Error fetching membership plans:', err.message);
    }
  }, [selectedPlanForPurchase]);

  // Pre-select plan & optionally open checkout when arriving from Landing Page / Registration (`?planId=...&checkout=1`)
  useEffect(() => {
    if (!availablePlans || availablePlans.length === 0) return;
    const paramPlanId = searchParams.get('planId');
    const shouldOpenCheckout = searchParams.get('checkout') === '1';
    if (!paramPlanId) return;

    const matched = availablePlans.find((p) => p._id === paramPlanId);
    if (matched) {
      setSelectedPlanForPurchase(matched);
      if (shouldOpenCheckout) {
        setRenewModalOpen(true);
      }
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('planId');
    nextParams.delete('checkout');
    setSearchParams(nextParams, { replace: true });
  }, [availablePlans, searchParams, setSearchParams]);

  const loadGatewayConfig = useCallback(async () => {
    try {
      setGatewayConfig((prev) => ({ ...prev, loading: true, errorMessage: '' }));
      const cfg = await paymentsApi.getConfig();
      const methods = cfg?.methods || {
        credit_card: true,
        debit_card: true,
        upi: true,
        netbanking: true,
        wallet: true,
      };
      const isLocalLoopback =
        typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

      setGatewayConfig({
        loading: false,
        available: true,
        mode: cfg?.mode || 'test',
        demoMode: Boolean(cfg?.demoMode === true && isLocalLoopback),
        verifiedByGateway: Boolean(cfg?.verifiedByGateway),
        methods,
        methodDetails: cfg?.methodDetails || null,
        errorMessage: '',
      });

      // If currently selected option is explicitly disabled on merchant gateway, auto-select first available method
      if (cfg?.verifiedByGateway && methods[selectedPaymentMethod] === false) {
        const firstEnabled = CHECKOUT_PAYMENT_OPTIONS.find((opt) => methods[opt.id] !== false);
        if (firstEnabled) {
          setSelectedPaymentMethod(firstEnabled.id);
        }
      }
    } catch (err) {
      setGatewayConfig((prev) => ({
        ...prev,
        loading: false,
        available: false,
        errorMessage: err.message || 'Online payment gateway is currently unavailable.',
      }));
    }
  }, [selectedPaymentMethod]);

  useEffect(() => {
    loadMemberData();
    loadTodayStatus();
    loadAttendanceHistory();
    loadPaymentHistory();
    loadAvailablePlans();
    loadProgressHistory();
    loadGatewayConfig();
  }, [
    loadMemberData,
    loadTodayStatus,
    loadAttendanceHistory,
    loadPaymentHistory,
    loadAvailablePlans,
    loadProgressHistory,
    loadGatewayConfig,
  ]);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
      }
    };
  }, []);

  const handleOpenAddProgress = () => {
    setEditingProgressId(null);
    setProgressError('');
    setProgressForm({
      weight: '',
      bodyFatPercentage: '',
      chest: '',
      waist: '',
      hips: '',
      arms: '',
      thighs: '',
      notes: '',
      recordedAt: new Date().toISOString().split('T')[0],
    });
    setProgressModalOpen(true);
  };

  const handleOpenEditProgress = (record) => {
    setEditingProgressId(record._id);
    setProgressError('');
    setProgressForm({
      weight: record.weight !== null && record.weight !== undefined ? record.weight : '',
      bodyFatPercentage: record.bodyFatPercentage !== null && record.bodyFatPercentage !== undefined ? record.bodyFatPercentage : '',
      chest: record.chest !== null && record.chest !== undefined ? record.chest : '',
      waist: record.waist !== null && record.waist !== undefined ? record.waist : '',
      hips: record.hips !== null && record.hips !== undefined ? record.hips : '',
      arms: record.arms !== null && record.arms !== undefined ? record.arms : '',
      thighs: record.thighs !== null && record.thighs !== undefined ? record.thighs : '',
      notes: record.notes || '',
      recordedAt: record.recordedAt ? record.recordedAt.split('T')[0] : '',
    });
    setProgressModalOpen(true);
  };

  const handleSaveProgress = async (e) => {
    e.preventDefault();
    setProgressError('');
    setSavingProgress(true);

    try {
      const payload = {
        weight: progressForm.weight !== '' ? Number(progressForm.weight) : undefined,
        bodyFatPercentage: progressForm.bodyFatPercentage !== '' ? Number(progressForm.bodyFatPercentage) : undefined,
        chest: progressForm.chest !== '' ? Number(progressForm.chest) : undefined,
        waist: progressForm.waist !== '' ? Number(progressForm.waist) : undefined,
        hips: progressForm.hips !== '' ? Number(progressForm.hips) : undefined,
        arms: progressForm.arms !== '' ? Number(progressForm.arms) : undefined,
        thighs: progressForm.thighs !== '' ? Number(progressForm.thighs) : undefined,
        notes: progressForm.notes,
        recordedAt: progressForm.recordedAt || undefined,
      };

      if (editingProgressId) {
        await progressApi.update(editingProgressId, payload);
        setSuccessMessage('Fitness progress record updated successfully.');
      } else {
        await progressApi.create(payload);
        setSuccessMessage('New fitness progress recorded successfully.');
      }

      setProgressModalOpen(false);
      loadProgressHistory();
      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err) {
      setProgressError(err.message || 'Failed to save fitness progress.');
    } finally {
      setSavingProgress(false);
    }
  };

  const handleDeleteProgress = async (id) => {
    try {
      await progressApi.delete(id);
      setSuccessMessage('Fitness record deleted.');
      loadProgressHistory();
      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err) {
      setError(err.message || 'Failed to delete record.');
      setTimeout(() => setError(''), 4000);
    }
  };

  const clearStoredActiveOrder = useCallback(() => {
    try {
      sessionStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
    } catch (e) {
      // Ignore storage access errors in restricted webviews
    }
  }, []);

  const persistActiveOrder = useCallback((ctx) => {
    setActiveOrderContext(ctx);
    try {
      if (ctx && ctx.orderId) {
        sessionStorage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(ctx));
      } else {
        sessionStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
      }
    } catch (e) {
      // Non-fatal
    }
  }, []);

  const stopOrderPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const flashMessage = useCallback((msg) => {
    setSuccessMessage(msg);
    setTimeout(() => setSuccessMessage(''), 5000);
  }, []);

  /**
   * Securely check and reconcile an order via GET /api/payments/order/:orderId/status
   * with bounded exponential backoff for pending or interrupted-fulfillment states.
   */
  const reconcileOrderById = useCallback(
    async (orderId, { attemptIndex = 0, autoPoll = false, silent = false } = {}) => {
      if (!orderId) return;
      stopOrderPolling();

      if (!silent) {
        setCheckingOrderStatus(true);
      }

      try {
        const res = await paymentsApi.getOrderStatus(orderId);
        const state = res?.lifecycleState || 'awaiting_payment';
        const paymentObj = res?.payment || null;

        if (paymentObj) {
          setActiveOrderContext((prev) => ({
            orderId,
            receiptNumber: paymentObj.receiptNumber || prev?.receiptNumber || '',
            planName: paymentObj.membershipPlan?.name || prev?.planName || 'Membership',
            amount: paymentObj.amount ?? prev?.amount ?? 0,
            startedAt: prev?.startedAt || Date.now(),
          }));
        }

        if (state === 'paid_and_active') {
          setCheckoutLifecycle('paid_and_active');
          setCheckoutStatusDetail(
            'Payment verified with Razorpay and your IronForge membership is active!'
          );
          clearStoredActiveOrder();
          setActiveOrderContext(null);
          flashMessage('Payment successful! Your IronForge membership is active.');
          await Promise.all([loadMemberData(), loadPaymentHistory()]);
          return;
        }

        if (state === 'activation_pending') {
          setCheckoutLifecycle('activation_pending');
          setCheckoutStatusDetail(
            res?.recoveryInstructions ||
              CHECKOUT_LIFECYCLE_META.activation_pending.detail
          );
          await loadPaymentHistory();
          if (autoPoll && attemptIndex < POLL_BACKOFF_DELAYS_MS.length) {
            pollTimerRef.current = setTimeout(() => {
              reconcileOrderById(orderId, {
                attemptIndex: attemptIndex + 1,
                autoPoll: true,
                silent: true,
              });
            }, POLL_BACKOFF_DELAYS_MS[attemptIndex]);
          }
          return;
        }

        if (state === 'payment_pending' || state === 'awaiting_payment') {
          setCheckoutLifecycle(state === 'payment_pending' ? 'payment_pending' : 'payment_pending');
          setCheckoutStatusDetail(CHECKOUT_LIFECYCLE_META.payment_pending.detail);
          if (autoPoll && attemptIndex < POLL_BACKOFF_DELAYS_MS.length) {
            pollTimerRef.current = setTimeout(() => {
              reconcileOrderById(orderId, {
                attemptIndex: attemptIndex + 1,
                autoPoll: true,
                silent: true,
              });
            }, POLL_BACKOFF_DELAYS_MS[attemptIndex]);
          }
          return;
        }

        if (state === 'payment_failed' || state === 'payment_cancelled' || state === 'payment_refunded') {
          setCheckoutLifecycle(state);
          setCheckoutStatusDetail(CHECKOUT_LIFECYCLE_META[state]?.detail || '');
          clearStoredActiveOrder();
          await loadPaymentHistory();
        }
      } catch (pollErr) {
        if (!silent) {
          setError(pollErr.message || 'Unable to check payment status right now.');
        }
      } finally {
        if (!silent) {
          setCheckingOrderStatus(false);
        }
      }
    },
    [clearStoredActiveOrder, flashMessage, loadMemberData, loadPaymentHistory, stopOrderPolling]
  );

  // Automatic recovery after page refresh or checkout closure
  useEffect(() => {
    if (autoReconciledInitialRef.current || loadingPayments) return;

    let storedCtx = null;
    try {
      const raw = sessionStorage.getItem(ACTIVE_ORDER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.orderId && Date.now() - Number(parsed.startedAt || 0) < 24 * 60 * 60 * 1000) {
          storedCtx = parsed;
        } else {
          sessionStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
        }
      }
    } catch (e) {
      // Ignore storage parse issue
    }

    if (storedCtx?.orderId) {
      autoReconciledInitialRef.current = true;
      setActiveOrderContext(storedCtx);
      reconcileOrderById(storedCtx.orderId, { attemptIndex: 0, autoPoll: true, silent: true });
      return;
    }

    // Also inspect loaded payment history for any paid-but-unfulfilled online order or very recent pending order
    if (paymentsList && paymentsList.length > 0) {
      const interruptedPaid = paymentsList.find(
        (p) =>
          p.status === 'paid' &&
          p.fulfillmentStatus &&
          p.fulfillmentStatus !== 'fulfilled' &&
          p.razorpayOrderId &&
          p.metadata?.gatewayVerified === true
      );
      const recentPending = paymentsList.find(
        (p) =>
          p.status === 'pending' &&
          p.razorpayOrderId &&
          Date.now() - new Date(p.createdAt || p.paymentDate).getTime() < 30 * 60 * 1000
      );

      const candidate = interruptedPaid || recentPending;
      if (candidate?.razorpayOrderId) {
        autoReconciledInitialRef.current = true;
        setActiveOrderContext({
          orderId: candidate.razorpayOrderId,
          receiptNumber: candidate.receiptNumber || '',
          planName: candidate.membershipPlan?.name || 'Membership',
          amount: candidate.amount,
          startedAt: Date.now(),
        });
        reconcileOrderById(candidate.razorpayOrderId, {
          attemptIndex: 0,
          autoPoll: Boolean(interruptedPaid),
          silent: true,
        });
      }
    }
  }, [loadingPayments, paymentsList, reconcileOrderById]);

  const isMethodDisabled = useCallback(
    (methodId) => {
      if (!gatewayConfig.available) return true;
      if (gatewayConfig.verifiedByGateway && gatewayConfig.methods?.[methodId] === false) {
        return true;
      }
      return false;
    },
    [gatewayConfig]
  );

  // Accessible roving keyboard navigation across the 5 payment options
  const handlePaymentOptionKeyDown = (e, currentIndex) => {
    const navigationKeys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'];
    if (!navigationKeys.includes(e.key)) return;
    e.preventDefault();

    const enabledIndices = CHECKOUT_PAYMENT_OPTIONS.map((opt, idx) =>
      isMethodDisabled(opt.id) ? -1 : idx
    ).filter((idx) => idx !== -1);

    if (enabledIndices.length === 0) return;

    let nextIdx = currentIndex;
    const posInEnabled = enabledIndices.indexOf(currentIndex);

    if (e.key === 'Home') {
      nextIdx = enabledIndices[0];
    } else if (e.key === 'End') {
      nextIdx = enabledIndices[enabledIndices.length - 1];
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      const nextPos = posInEnabled === -1 ? 0 : (posInEnabled + 1) % enabledIndices.length;
      nextIdx = enabledIndices[nextPos];
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      const prevPos =
        posInEnabled <= 0 ? enabledIndices.length - 1 : posInEnabled - 1;
      nextIdx = enabledIndices[prevPos];
    }

    const nextOption = CHECKOUT_PAYMENT_OPTIONS[nextIdx];
    if (nextOption) {
      setSelectedPaymentMethod(nextOption.id);
      const node = methodOptionRefs.current[nextOption.id];
      if (node && typeof node.focus === 'function') {
        node.focus();
      }
    }
  };

  // Load Razorpay Checkout Script
  const loadRazorpayScript = () => {
    return new Promise((resolve) => {
      if (window.Razorpay) {
        resolve(true);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  };

  // Handle Online Payment via Official Razorpay Standard Checkout (with synchronous duplicate-click lock)
  const handleInitiatePayment = async (planToBuy) => {
    if (inFlightCheckoutRef.current || paymentProcessing) {
      return;
    }

    const targetPlan = planToBuy || selectedPlanForPurchase;
    if (!targetPlan) {
      setError('Please select a membership plan to continue.');
      return;
    }

    if (isMethodDisabled(selectedPaymentMethod)) {
      setError('The selected payment method is not currently available on the payment gateway.');
      return;
    }

    inFlightCheckoutRef.current = true;
    stopOrderPolling();

    try {
      setPaymentProcessing(true);
      setError('');
      setCheckoutLifecycle('creating_order');
      setCheckoutStatusDetail(CHECKOUT_LIFECYCLE_META.creating_order.detail);

      // 1. Create order on backend first (authoritative DB pricing + preferred method validation)
      const orderData = await paymentsApi.createOrder({
        planId: targetPlan._id,
        preferredMethod: selectedPaymentMethod,
      });

      const orderCtx = {
        orderId: orderData.orderId,
        receiptNumber: orderData.receiptNumber,
        planName: orderData.plan?.name || targetPlan.name,
        amount: orderData.amount,
        startedAt: Date.now(),
      };
      persistActiveOrder(orderCtx);

      setCheckoutLifecycle('opening_checkout');
      setCheckoutStatusDetail(CHECKOUT_LIFECYCLE_META.opening_checkout.detail);

      // 2. Build official Razorpay Standard Checkout options using supported config.display + dark backdrop
      const resolvedPlanName = orderData.plan?.name || targetPlan.name;
      const resolvedDuration = formatPlanDuration(orderData.plan?.duration || targetPlan.duration);
      const options = {
        key: orderData.keyId,
        amount: orderData.amountInPaise,
        currency: orderData.currency || 'INR',
        name: 'IronForge Fitness',
        description: `${resolvedPlanName} · ${resolvedDuration} Membership`,
        order_id: orderData.orderId,
        ...(orderData.checkoutConfig ? { config: orderData.checkoutConfig } : {}),
        prefill: {
          name: dashboardData?.member?.user?.name || user?.name || '',
          email: dashboardData?.member?.user?.email || user?.email || '',
          contact: dashboardData?.member?.phone || '',
        },
        notes: {
          memberId: dashboardData?.member?._id,
          planId: targetPlan._id,
          preferredMethod: selectedPaymentMethod,
        },
        theme: {
          color: '#ff4d00',
          backdrop_color: '#070a10',
        },
        handler: async function (response) {
          try {
            setCheckoutLifecycle('verifying_payment');
            setCheckoutStatusDetail(CHECKOUT_LIFECYCLE_META.verifying_payment.detail);

            // 3. Server-side HMAC + authoritative Razorpay API verification & fulfillment
            const verifyResult = await paymentsApi.verifyPayment({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });

            if (verifyResult?.lifecycleState === 'activation_pending') {
              setCheckoutLifecycle('activation_pending');
              setCheckoutStatusDetail(CHECKOUT_LIFECYCLE_META.activation_pending.detail);
              reconcileOrderById(response.razorpay_order_id, {
                attemptIndex: 0,
                autoPoll: true,
                silent: true,
              });
            } else {
              setCheckoutLifecycle('paid_and_active');
              setCheckoutStatusDetail(CHECKOUT_LIFECYCLE_META.paid_and_active.detail);
              clearStoredActiveOrder();
              setActiveOrderContext(null);
              flashMessage('Payment confirmed & verified! Your membership is active.');
              await Promise.all([loadMemberData(), loadPaymentHistory()]);
              setTimeout(() => {
                setRenewModalOpen(false);
              }, 1100);
            }
          } catch (verifyErr) {
            // Verification endpoint may fail transiently if network dropped post-capture; trigger secure status reconciliation!
            setError(verifyErr.message || 'Payment verification encountered an issue. Checking gateway status...');
            await reconcileOrderById(response.razorpay_order_id || orderData.orderId, {
              attemptIndex: 0,
              autoPoll: true,
              silent: false,
            });
          } finally {
            setPaymentProcessing(false);
            inFlightCheckoutRef.current = false;
          }
        },
        modal: {
          confirm_close: true,
          animation: true,
          escape: true,
          backdropclose: false,
          ondismiss: async function () {
            setPaymentProcessing(false);
            inFlightCheckoutRef.current = false;
            try {
              // First check if a UPI/Netbanking payment actually captured right before modal dismissal
              const statusCheck = await paymentsApi.getOrderStatus(orderData.orderId);
              if (statusCheck?.lifecycleState === 'paid_and_active') {
                setCheckoutLifecycle('paid_and_active');
                setCheckoutStatusDetail(CHECKOUT_LIFECYCLE_META.paid_and_active.detail);
                clearStoredActiveOrder();
                setActiveOrderContext(null);
                flashMessage('Payment confirmed & verified! Your membership is active.');
                await Promise.all([loadMemberData(), loadPaymentHistory()]);
                return;
              }
              if (statusCheck?.lifecycleState === 'activation_pending' || statusCheck?.lifecycleState === 'payment_pending') {
                setCheckoutLifecycle(statusCheck.lifecycleState);
                setCheckoutStatusDetail(
                  CHECKOUT_LIFECYCLE_META[statusCheck.lifecycleState]?.detail || ''
                );
                reconcileOrderById(orderData.orderId, {
                  attemptIndex: 0,
                  autoPoll: true,
                  silent: true,
                });
                return;
              }

              await paymentsApi.cancelOrder(orderData.orderId);
              setCheckoutLifecycle('payment_cancelled');
              setCheckoutStatusDetail(CHECKOUT_LIFECYCLE_META.payment_cancelled.detail);
              await loadPaymentHistory();
            } catch (dismissErr) {
              setCheckoutLifecycle('payment_cancelled');
              setCheckoutStatusDetail(CHECKOUT_LIFECYCLE_META.payment_cancelled.detail);
            }
          },
        },
      };

      // Isolated Local Demonstration Mode: zero external checkout.razorpay.com requests!
      if (gatewayConfig.demoMode) {
        setCheckoutLifecycle('awaiting_payment');
        setCheckoutStatusDetail(
          'Demonstration Gateway Window open — authorize or cancel inside the local sandbox below.'
        );
        setDemoCheckoutSession({
          orderData,
          options,
          instrument: selectedPaymentMethod,
          authorizing: false,
        });
        return;
      }

      const scriptLoaded = await loadRazorpayScript();
      if (!scriptLoaded) {
        setCheckoutLifecycle('payment_failed');
        setCheckoutStatusDetail('Could not load Razorpay Checkout script. Check your network connection and retry.');
        setError('Could not initialize Razorpay checkout script. Please check connection.');
        setPaymentProcessing(false);
        inFlightCheckoutRef.current = false;
        return;
      }

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', function (failResp) {
        const failReason = failResp?.error?.description || 'Transaction was declined or failed.';
        setCheckoutLifecycle('payment_failed');
        setCheckoutStatusDetail(`Payment failed: ${failReason}`);
        setError(`Payment could not be completed: ${failReason}`);
        setPaymentProcessing(false);
        inFlightCheckoutRef.current = false;
      });

      setCheckoutLifecycle('awaiting_payment');
      setCheckoutStatusDetail(CHECKOUT_LIFECYCLE_META.awaiting_payment.detail);
      rzp.open();
    } catch (err) {
      setCheckoutLifecycle('payment_failed');
      setCheckoutStatusDetail(err.message || 'Unable to create secure payment order.');
      setError(err.message || 'Failed to initiate payment.');
      setPaymentProcessing(false);
      inFlightCheckoutRef.current = false;
    }
  };

  const handleCheckIn = async () => {
    try {
      setCheckInLoading(true);
      setError('');
      const res = await attendanceApi.checkIn();
      flashMessage(res.message || 'Checked in successfully. Have a great workout!');
      await Promise.all([loadTodayStatus(), loadAttendanceHistory()]);
    } catch (err) {
      setError(err.message || 'Check-in failed');
    } finally {
      setCheckInLoading(false);
    }
  };

  const handleCheckOut = async () => {
    try {
      setCheckOutLoading(true);
      setError('');
      const res = await attendanceApi.checkOut();
      flashMessage(res.message || 'Checked out successfully. Session recorded!');
      await Promise.all([loadTodayStatus(), loadAttendanceHistory()]);
    } catch (err) {
      setError(err.message || 'Check-out failed');
    } finally {
      setCheckOutLoading(false);
    }
  };

  const formatTime = (dateStr) => {
    if (!dateStr) return '--:--';
    return new Date(dateStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const calculateDuration = (inStr, outStr) => {
    if (!inStr) return 'N/A';
    const start = new Date(inStr);
    const end = outStr ? new Date(outStr) : new Date();
    const diffMs = Math.max(0, end - start);
    const diffMins = Math.floor(diffMs / 60000);
    const hours = Math.floor(diffMins / 60);
    const mins = diffMins % 60;
    if (hours > 0) return `${hours}h ${mins}m`;
    return `${mins} min`;
  };

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    if (!dashboardData?.member?._id) return;
    try {
      setSubmitting(true);
      const payload = {
        name: profileForm.name,
        phone: profileForm.phone,
        gender: profileForm.gender,
        dateOfBirth: profileForm.dateOfBirth || null,
        address: profileForm.address,
        emergencyContact: {
          name: profileForm.emergencyName,
          phone: profileForm.emergencyPhone,
          relation: profileForm.emergencyRelation,
        },
      };

      await membersApi.update(dashboardData.member._id, payload);
      flashMessage('Your personal profile has been updated successfully.');
      setEditProfileModalOpen(false);
      await loadMemberData();
    } catch (err) {
      setError(err.message || 'Error updating profile');
    } finally {
      setSubmitting(false);
    }
  };

  const member = dashboardData?.member;
  const membership = dashboardData?.membership;
  const trainer = dashboardData?.trainer;

  // Calculate training plan summary metrics
  const totalExercises = activePlan?.exercises?.length || 0;
  const totalSets = activePlan?.exercises?.reduce((acc, curr) => acc + (curr.sets || 0), 0) || 0;

  const renderWeightTrendChart = () => {
    const validPoints = (trendPoints || []).filter(
      (p) => p.weight !== null && p.weight !== undefined && Number.isFinite(p.weight)
    );

    if (validPoints.length < 2) {
      return (
        <div className="trend-empty-placeholder">
          <LineChart size={28} className="text-muted" />
          <p>Log at least 2 weight entries to render your interactive trend line chart.</p>
        </div>
      );
    }

    const weights = validPoints.map((p) => p.weight);
    const minW = Math.floor(Math.min(...weights) - 2);
    const maxW = Math.ceil(Math.max(...weights) + 2);
    const range = maxW - minW || 1;

    const width = 640;
    const height = 180;
    const padLeft = 45;
    const padRight = 30;
    const padTop = 25;
    const padBottom = 35;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const points = validPoints.map((p, i) => {
      const x = padLeft + i * (plotW / (validPoints.length - 1));
      const y = padTop + plotH - ((p.weight - minW) / range) * plotH;
      return { ...p, x, y };
    });

    const polylineStr = points.map((p) => `${p.x},${p.y}`).join(' ');
    const areaPathStr =
      `M ${points[0].x} ${padTop + plotH} ` +
      points.map((p) => `L ${p.x} ${p.y}`).join(' ') +
      ` L ${points[points.length - 1].x} ${padTop + plotH} Z`;

    return (
      <div className="progress-trend-svg-container">
        <svg viewBox={`0 0 ${width} ${height}`} className="progress-trend-svg" preserveAspectRatio="none">
          <defs>
            <linearGradient id="weightAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ff6a26" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#ff6a26" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Gridlines */}
          <line x1={padLeft} y1={padTop} x2={width - padRight} y2={padTop} stroke="rgba(255,255,255,0.06)" strokeDasharray="4 4" />
          <line x1={padLeft} y1={padTop + plotH / 2} x2={width - padRight} y2={padTop + plotH / 2} stroke="rgba(255,255,255,0.06)" strokeDasharray="4 4" />
          <line x1={padLeft} y1={padTop + plotH} x2={width - padRight} y2={padTop + plotH} stroke="rgba(255,255,255,0.12)" />

          {/* Y Axis Labels */}
          <text x={padLeft - 8} y={padTop + 4} textAnchor="end" fill="var(--text-muted)" fontSize="11">{maxW}kg</text>
          <text x={padLeft - 8} y={padTop + plotH / 2 + 4} textAnchor="end" fill="var(--text-muted)" fontSize="11">{((maxW + minW) / 2).toFixed(1)}kg</text>
          <text x={padLeft - 8} y={padTop + plotH + 4} textAnchor="end" fill="var(--text-muted)" fontSize="11">{minW}kg</text>

          {/* Area fill */}
          <path d={areaPathStr} fill="url(#weightAreaGrad)" />

          {/* Trend Polyline */}
          <polyline fill="none" stroke="#ff6a26" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={polylineStr} />

          {/* Data points */}
          {points.map((pt, idx) => (
            <g key={idx} className="chart-node-group">
              <circle cx={pt.x} cy={pt.y} r="5" fill="#ff6a26" stroke="#0b0f19" strokeWidth="2" />
              <text x={pt.x} y={pt.y - 10} textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="700">
                {pt.weight}kg
              </text>
              <text x={pt.x} y={padTop + plotH + 20} textAnchor="middle" fill="var(--text-muted)" fontSize="10">
                {new Date(pt.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
              </text>
            </g>
          ))}
        </svg>
      </div>
    );
  };

  return (
    <div className="dashboard-page">
      <div className="container">
        {/* Success Alert */}
        {successMessage && (
          <div
            className="auth-error-alert"
            style={{
              background: 'rgba(16, 185, 129, 0.15)',
              borderColor: 'rgba(16, 185, 129, 0.35)',
              color: '#34d399',
              marginBottom: '1.5rem',
            }}
          >
            <CheckCircle2 size={18} className="status-check-icon" />
            <span>{successMessage}</span>
          </div>
        )}

        {/* Error Alert */}
        {error && (
          <div className="auth-error-alert" style={{ marginBottom: '1.5rem' }}>
            <AlertCircle size={18} className="error-icon" />
            <span>{error}</span>
          </div>
        )}

        {/* Member Welcome Card */}
        <Card className="member-welcome-card glass-panel" padding="none">
          <div className="member-welcome-left">
            <div className="member-avatar-large">
              <UserCheck size={36} />
            </div>
            <div className="member-welcome-info">
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.35rem' }}>
                <Badge variant="primary" size="md">
                  ATHLETE PORTAL
                </Badge>
                <span className={`status-pill status-${member?.status || 'active'}`}>
                  {member?.status || 'active'}
                </span>
              </div>
              <h1>Welcome, {member?.user?.name || user?.name}!</h1>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.92rem' }}>
                Member ID:{' '}
                <span style={{ fontFamily: 'monospace', color: 'var(--text-secondary)' }}>
                  {member?._id}
                </span>
              </p>
            </div>
          </div>

          <Button
            variant="secondary"
            size="sm"
            icon={Edit2}
            onClick={() => setEditProfileModalOpen(true)}
          >
            Edit Profile
          </Button>
        </Card>

        {/* TODAY'S ATTENDANCE CHECK-IN / CHECK-OUT WIDGET */}
        <Card className="attendance-widget-card glass-panel" padding="none">
          <div className="attendance-widget-inner">
            <div className="attendance-widget-left">
              <div
                className={`attendance-widget-icon ${
                  todayStatus.isCompleted
                    ? 'completed'
                    : todayStatus.isCheckedIn
                    ? 'active'
                    : 'idle'
                }`}
              >
                {todayStatus.isCompleted ? (
                  <CheckCircle2 size={30} />
                ) : todayStatus.isCheckedIn ? (
                  <Activity size={30} />
                ) : (
                  <Clock size={30} />
                )}
              </div>
              <div className="attendance-widget-info">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.25rem' }}>
                  <span style={{ fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--primary)' }}>
                    Daily Check-In Pass
                  </span>
                  {todayStatus.isCompleted ? (
                    <Badge variant="primary" size="sm">Session Completed</Badge>
                  ) : todayStatus.isCheckedIn ? (
                    <span className="status-pill status-active">Currently Checked In</span>
                  ) : (
                    <Badge variant="outline" size="sm">Not Checked In</Badge>
                  )}
                </div>
                <h3>
                  {todayStatus.isCompleted
                    ? "Great job! You've completed today's gym session."
                    : todayStatus.isCheckedIn
                    ? 'Your workout session is active on the gym floor.'
                    : 'Ready to crush today’s workout? Check in to IronForge.'}
                </h3>
                <div className="attendance-widget-meta">
                  {todayStatus.isCheckedIn && (
                    <>
                      <span className="attendance-meta-chip">
                        <LogIn size={13} className="text-highlight" />
                        Check-in: <strong>{formatTime(todayStatus.attendance?.checkInTime)}</strong>
                      </span>
                      {todayStatus.isCompleted ? (
                        <>
                          <span className="attendance-meta-chip">
                            <LogOut size={13} className="text-highlight" />
                            Check-out: <strong>{formatTime(todayStatus.attendance?.checkOutTime)}</strong>
                          </span>
                          <span className="attendance-meta-chip">
                            <Timer size={13} className="text-highlight" />
                            Duration: <strong>{calculateDuration(todayStatus.attendance?.checkInTime, todayStatus.attendance?.checkOutTime)}</strong>
                          </span>
                        </>
                      ) : (
                        <span className="attendance-meta-chip">
                          <Timer size={13} className="text-highlight" />
                          Elapsed: <strong>{calculateDuration(todayStatus.attendance?.checkInTime, null)}</strong>
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div>
              {!todayStatus.isCheckedIn ? (
                <Button
                  variant="primary"
                  size="md"
                  icon={LogIn}
                  onClick={handleCheckIn}
                  disabled={checkInLoading || todayLoading}
                >
                  {checkInLoading ? 'Checking In...' : 'Check In Now'}
                </Button>
              ) : !todayStatus.isCompleted ? (
                <Button
                  variant="secondary"
                  size="md"
                  icon={LogOut}
                  onClick={handleCheckOut}
                  disabled={checkOutLoading || todayLoading}
                >
                  {checkOutLoading ? 'Checking Out...' : 'Check Out Session'}
                </Button>
              ) : (
                <Badge variant="primary" size="md" style={{ padding: '0.6rem 1rem', fontSize: '0.9rem' }}>
                  <CheckCircle2 size={16} style={{ marginRight: '0.35rem' }} /> Session Recorded
                </Badge>
              )}
            </div>
          </div>
        </Card>

        {/* Main 2-Column Dashboard Grid */}
        <div className="member-dashboard-grid">
          {/* LEFT: MY MEMBERSHIP PACKAGE */}
          <Card className="glass-panel" padding="normal">
            <div className="card-title-header">
              <h3>
                <CreditCard size={20} className="text-highlight" /> My Membership Tier
              </h3>
              {membership?.plan ? (
                <Badge variant="primary" size="sm">
                  {membership.plan.name}
                </Badge>
              ) : (
                <Badge variant="outline" size="sm">
                  No Plan
                </Badge>
              )}
            </div>

            {membership?.plan ? (
              <div>
                <div className="membership-plan-headline">
                  <div>
                    <h2 className="membership-plan-name">{membership.plan.name}</h2>
                    <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                      {membership.plan.description || 'Full-access gym membership tier.'}
                    </p>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span
                      style={{
                        fontSize: '1.8rem',
                        fontFamily: 'var(--font-heading)',
                        fontWeight: 900,
                        color: '#ffffff',
                      }}
                    >
                      ₹{membership.plan.price}
                    </span>
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                      {' '}
                      / {membership.plan.duration} mo
                    </span>
                  </div>
                </div>

                {/* Expiry Countdown Box */}
                <div className="days-counter-box">
                  <div>
                    <span
                      style={{
                        fontSize: '0.8rem',
                        textTransform: 'uppercase',
                        color: 'var(--text-muted)',
                        fontWeight: 700,
                        display: 'block',
                      }}
                    >
                      Access Remaining
                    </span>
                    <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                      Valid until{' '}
                      {membership.endDate
                        ? new Date(membership.endDate).toLocaleDateString()
                        : 'N/A'}
                    </span>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span
                      className={`days-count-num ${
                        membership.isExpiringSoon ? 'expiring-soon' : ''
                      }`}
                    >
                      {membership.daysRemaining}
                    </span>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block' }}>
                      Days Left
                    </span>
                  </div>
                </div>

                {/* Action Row */}
                <div style={{ marginBottom: '1.25rem' }}>
                  <Button
                    variant="primary"
                    size="md"
                    icon={Zap}
                    onClick={() => setRenewModalOpen(true)}
                    style={{ width: '100%' }}
                  >
                    Renew / Upgrade Membership Tier
                  </Button>
                </div>

                {/* Plan Features */}
                <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '1.25rem' }}>
                  <h4
                    style={{
                      fontSize: '0.85rem',
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                      color: 'var(--text-secondary)',
                      marginBottom: '0.75rem',
                    }}
                  >
                    Included Amenities & Benefits:
                  </h4>
                  <ul
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.5rem',
                      fontSize: '0.92rem',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {membership.plan.features?.map((feat, idx) => (
                      <li key={idx} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <CheckCircle2 size={16} style={{ color: '#34d399', flexShrink: 0 }} />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="empty-state-box">
                <div className="empty-state-icon">
                  <CreditCard size={28} />
                </div>
                <span className="empty-state-title">No Active Membership Plan</span>
                <p style={{ fontSize: '0.88rem', marginBottom: '1rem' }}>
                  Choose an official IronForge membership package to unlock full gym floor access.
                </p>
                <Button
                  variant="primary"
                  size="md"
                  icon={Zap}
                  onClick={() => setRenewModalOpen(true)}
                >
                  Choose Membership Plan
                </Button>
              </div>
            )}
          </Card>

          {/* RIGHT: MY COACH & PROFILE */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-xl)' }}>
            {/* MY ASSIGNED TRAINER */}
            <Card className="glass-panel" padding="normal">
              <div className="card-title-header">
                <h3>
                  <Award size={20} className="text-highlight" /> My Assigned Coach
                </h3>
              </div>

              {trainer ? (
                <div className="trainer-assigned-box">
                  <div className="trainer-card-header-row">
                    <div className="trainer-avatar-sm">
                      <Award size={24} />
                    </div>
                    <div>
                      <h4>{trainer.user?.name}</h4>
                      <Badge variant="outline" size="sm">
                        {trainer.specialization}
                      </Badge>
                    </div>
                  </div>

                  <p
                    style={{
                      fontSize: '0.9rem',
                      color: 'var(--text-secondary)',
                      lineHeight: '1.5',
                    }}
                  >
                    {trainer.bio ||
                      'Your assigned coach for personalized workout guidance and routine optimization.'}
                  </p>

                  <div
                    style={{
                      background: 'var(--bg-surface-elevated)',
                      padding: '0.75rem 1rem',
                      borderRadius: 'var(--radius-md)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.35rem',
                      fontSize: '0.85rem',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <Phone size={14} className="text-highlight" />
                      <span>{trainer.phone || 'Available on gym floor'}</span>
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <Mail size={14} className="text-highlight" />
                      <span>{trainer.user?.email}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="empty-state-box" style={{ padding: '2rem 1rem' }}>
                  <div className="empty-state-icon">
                    <Award size={24} />
                  </div>
                  <span className="empty-state-title" style={{ fontSize: '1rem' }}>
                    No Personal Coach Assigned
                  </span>
                  <p style={{ fontSize: '0.82rem' }}>
                    You are currently on independent gym access. Request coach assignment from
                    administration.
                  </p>
                </div>
              )}
            </Card>

            {/* MY PERSONAL PROFILE OVERVIEW */}
            <Card className="glass-panel" padding="normal">
              <div className="card-title-header">
                <h3>
                  <UserCheck size={20} className="text-highlight" /> Personal Details
                </h3>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.75rem',
                  fontSize: '0.9rem',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    borderBottom: '1px solid var(--border-subtle)',
                    paddingBottom: '0.4rem',
                  }}
                >
                  <span style={{ color: 'var(--text-muted)' }}>Email:</span>
                  <span style={{ fontWeight: 600 }}>{member?.user?.email}</span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    borderBottom: '1px solid var(--border-subtle)',
                    paddingBottom: '0.4rem',
                  }}
                >
                  <span style={{ color: 'var(--text-muted)' }}>Phone:</span>
                  <span>{member?.phone || 'Not provided'}</span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    borderBottom: '1px solid var(--border-subtle)',
                    paddingBottom: '0.4rem',
                  }}
                >
                  <span style={{ color: 'var(--text-muted)' }}>Gender:</span>
                  <span style={{ textTransform: 'capitalize' }}>
                    {member?.gender || 'Unspecified'}
                  </span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    borderBottom: '1px solid var(--border-subtle)',
                    paddingBottom: '0.4rem',
                  }}
                >
                  <span style={{ color: 'var(--text-muted)' }}>Emergency Contact:</span>
                  <span>
                    {member?.emergencyContact?.name
                      ? `${member.emergencyContact.name} (${
                          member.emergencyContact.relation || 'Emergency'
                        })`
                      : 'None'}
                  </span>
                </div>
              </div>
            </Card>
          </div>
        </div>

        {/* SECTION: MY TRAINING PLAN & WORKOUT ROUTINE */}
        <div className="member-workout-section">
          <div className="member-section-header">
            <div className="member-section-header-info">
              <h2 className="member-section-title">
                <Dumbbell size={26} className="text-highlight" /> My Training Plan & Routine
              </h2>
              <p className="member-section-desc">
                Personalized workout regimen assigned by your IronForge personal coach.
              </p>
            </div>
            {activePlan && (
              <div className="member-section-actions">
                <Badge variant="secondary" size="md">
                  Active Routine
                </Badge>
              </div>
            )}
          </div>

          {activePlan ? (
            <div>
              {/* Routine Hero Banner */}
              <div className="workout-routine-hero">
                <div className="workout-routine-hero-left">
                  <div className="workout-icon-badge">
                    <Flame size={30} />
                  </div>
                  <div>
                    <h3 className="workout-routine-title">{activePlan.planName}</h3>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                      <Badge variant="outline" size="sm">
                        Focus: {activePlan.goal}
                      </Badge>
                      <span className="workout-routine-dates">
                        Coach: <strong>{activePlan.trainer?.user?.name || 'Personal Coach'}</strong>
                      </span>
                      <span className="workout-routine-dates">
                        Valid:{' '}
                        {activePlan.startDate
                          ? new Date(activePlan.startDate).toLocaleDateString()
                          : 'Ongoing'}{' '}
                        &rarr;{' '}
                        {activePlan.endDate
                          ? new Date(activePlan.endDate).toLocaleDateString()
                          : 'Ongoing'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Metrics Row */}
              <div className="workout-metrics-bar">
                <div className="workout-metric-item">
                  <span className="workout-metric-label">Total Exercises</span>
                  <span className="workout-metric-val">{totalExercises} Movements</span>
                </div>
                <div className="workout-metric-item">
                  <span className="workout-metric-label">Total Volume Sets</span>
                  <span className="workout-metric-val">{totalSets} Working Sets</span>
                </div>
                <div className="workout-metric-item">
                  <span className="workout-metric-label">Primary Objective</span>
                  <span className="workout-metric-val" style={{ color: 'var(--primary)' }}>
                    {activePlan.goal}
                  </span>
                </div>
              </div>

              {/* Coach Notes */}
              {activePlan.notes && (
                <div
                  style={{
                    background: 'rgba(255, 77, 0, 0.08)',
                    border: '1px solid rgba(255, 77, 0, 0.25)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '1rem 1.25rem',
                    marginBottom: '1.5rem',
                  }}
                >
                  <span
                    style={{
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      color: 'var(--primary)',
                      display: 'block',
                      marginBottom: '0.35rem',
                    }}
                  >
                    Coach's Form & Nutrition Instructions:
                  </span>
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem', lineHeight: '1.5' }}>
                    {activePlan.notes}
                  </p>
                </div>
              )}

              {/* Exercises Cards Grid */}
              <div className="member-exercise-cards-grid">
                {activePlan.exercises?.map((item, idx) => (
                  <div key={idx} className="member-exercise-card">
                    <div>
                      <div className="member-exercise-card-header">
                        <div>
                          <h4 className="member-exercise-card-title">
                            {idx + 1}. {item.exercise?.name || 'Exercise Movement'}
                          </h4>
                          <span
                            style={{
                              fontSize: '0.78rem',
                              color: 'var(--primary)',
                              fontWeight: 700,
                              textTransform: 'uppercase',
                            }}
                          >
                            {item.exercise?.muscleGroup} &bull; {item.exercise?.category}
                          </span>
                        </div>
                        <Badge variant="outline" size="sm">
                          {item.exercise?.equipment || 'Bodyweight'}
                        </Badge>
                      </div>

                      <div className="member-exercise-target-grid" style={{ margin: '1rem 0' }}>
                        <div>
                          <span className="member-target-box-label">Sets</span>
                          <span className="member-target-box-val">{item.sets}</span>
                        </div>
                        <div>
                          <span className="member-target-box-label">Reps</span>
                          <span className="member-target-box-val">{item.reps}</span>
                        </div>
                        <div>
                          <span className="member-target-box-label">Rest</span>
                          <span className="member-target-box-val" style={{ fontSize: '0.95rem' }}>
                            {item.restTime}s
                          </span>
                        </div>
                      </div>

                      {item.targetWeight > 0 && (
                        <div
                          style={{
                            background: 'rgba(255, 255, 255, 0.04)',
                            padding: '0.4rem 0.75rem',
                            borderRadius: 'var(--radius-sm)',
                            fontSize: '0.85rem',
                            display: 'flex',
                            justifyContent: 'space-between',
                            marginBottom: '0.75rem',
                          }}
                        >
                          <span style={{ color: 'var(--text-muted)' }}>Target Working Load:</span>
                          <span style={{ fontWeight: 700, color: '#ffffff' }}>
                            {item.targetWeight} kg / lbs
                          </span>
                        </div>
                      )}

                      {item.duration > 0 && (
                        <div
                          style={{
                            background: 'rgba(255, 255, 255, 0.04)',
                            padding: '0.4rem 0.75rem',
                            borderRadius: 'var(--radius-sm)',
                            fontSize: '0.85rem',
                            display: 'flex',
                            justifyContent: 'space-between',
                            marginBottom: '0.75rem',
                          }}
                        >
                          <span style={{ color: 'var(--text-muted)' }}>Target Duration:</span>
                          <span style={{ fontWeight: 700, color: '#ffffff' }}>
                            {item.duration} seconds
                          </span>
                        </div>
                      )}

                      {item.instructions && (
                        <p className="member-exercise-instructions">
                          &ldquo;{item.instructions}&rdquo;
                        </p>
                      )}
                    </div>

                    {item.exercise?.instructions?.length > 0 && (
                      <div
                        style={{
                          borderTop: '1px solid var(--border-subtle)',
                          paddingTop: '0.75rem',
                          fontSize: '0.82rem',
                          color: 'var(--text-muted)',
                        }}
                      >
                        <strong>Movement Cue:</strong> {item.exercise.instructions[0]}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* SECTION: DIRECT MOVEMENTS PRESCRIBED BY COACH */}
          {assignedExercises && assignedExercises.length > 0 && (
            <div style={{ marginTop: activePlan ? '2rem' : '0' }}>
              <div className="member-section-header" style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: '0.5rem' }}>
                <div className="member-section-header-info">
                  <h3
                    style={{
                      fontSize: '1.2rem',
                      fontFamily: 'var(--font-heading)',
                      fontWeight: 800,
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.45rem',
                    }}
                  >
                    <Sparkles size={18} className="text-highlight" /> Direct Movements Prescribed by Coach
                  </h3>
                  <p className="member-section-desc" style={{ fontSize: '0.85rem' }}>
                    Individual target exercises assigned directly to you by your personal trainer.
                  </p>
                </div>
                <div className="member-section-actions">
                  <Badge variant="secondary" size="sm">
                    {assignedExercises.length} Prescribed
                  </Badge>
                </div>
              </div>

              <div className="member-exercise-cards-grid">
                {assignedExercises.map((item, idx) => (
                  <div key={item._id || idx} className="member-exercise-card" style={{ borderLeft: '3px solid var(--primary)' }}>
                    <div>
                      <div className="member-exercise-card-header">
                        <div>
                          <h4 className="member-exercise-card-title">
                            {item.exercise?.name || 'Assigned Movement'}
                          </h4>
                          <span
                            style={{
                              fontSize: '0.78rem',
                              color: 'var(--primary)',
                              fontWeight: 700,
                              textTransform: 'uppercase',
                            }}
                          >
                            {item.exercise?.muscleGroup} &bull; {item.exercise?.category}
                          </span>
                        </div>
                        <Badge variant="outline" size="sm">
                          {item.exercise?.equipment || 'Bodyweight'}
                        </Badge>
                      </div>

                      <div className="member-exercise-target-grid" style={{ margin: '1rem 0' }}>
                        <div>
                          <span className="member-target-box-label">Sets</span>
                          <span className="member-target-box-val">{item.sets}</span>
                        </div>
                        <div>
                          <span className="member-target-box-label">Reps</span>
                          <span className="member-target-box-val">{item.reps}</span>
                        </div>
                        <div>
                          <span className="member-target-box-label">Rest</span>
                          <span className="member-target-box-val" style={{ fontSize: '0.95rem' }}>
                            {item.restTime}s
                          </span>
                        </div>
                      </div>

                      {item.targetWeight > 0 && (
                        <div
                          style={{
                            background: 'rgba(255, 255, 255, 0.04)',
                            padding: '0.4rem 0.75rem',
                            borderRadius: 'var(--radius-sm)',
                            fontSize: '0.85rem',
                            display: 'flex',
                            justifyContent: 'space-between',
                            marginBottom: '0.75rem',
                          }}
                        >
                          <span style={{ color: 'var(--text-muted)' }}>Target Working Load:</span>
                          <span style={{ fontWeight: 700, color: '#ffffff' }}>
                            {item.targetWeight} kg / lbs
                          </span>
                        </div>
                      )}

                      {item.duration > 0 && (
                        <div
                          style={{
                            background: 'rgba(255, 255, 255, 0.04)',
                            padding: '0.4rem 0.75rem',
                            borderRadius: 'var(--radius-sm)',
                            fontSize: '0.85rem',
                            display: 'flex',
                            justifyContent: 'space-between',
                            marginBottom: '0.75rem',
                          }}
                        >
                          <span style={{ color: 'var(--text-muted)' }}>Target Duration:</span>
                          <span style={{ fontWeight: 700, color: '#ffffff' }}>
                            {item.duration} seconds
                          </span>
                        </div>
                      )}

                      {item.instructions && (
                        <div
                          style={{
                            background: 'rgba(255, 77, 0, 0.06)',
                            border: '1px solid rgba(255, 77, 0, 0.2)',
                            borderRadius: 'var(--radius-sm)',
                            padding: '0.6rem 0.8rem',
                            marginBottom: '0.75rem',
                            fontSize: '0.85rem',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <strong style={{ color: 'var(--primary)', display: 'block', marginBottom: '0.2rem', fontSize: '0.78rem', textTransform: 'uppercase' }}>
                            Coach Directive:
                          </strong>
                          &ldquo;{item.instructions}&rdquo;
                        </div>
                      )}

                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          fontSize: '0.78rem',
                          color: 'var(--text-muted)',
                          borderTop: '1px solid var(--border-subtle)',
                          paddingTop: '0.6rem',
                          marginTop: '0.5rem',
                        }}
                      >
                        <span>Prescribed by: {item.trainer?.user?.name || 'Coach'}</span>
                        <span>{item.assignedAt ? new Date(item.assignedAt).toLocaleDateString() : 'Active'}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Empty State when neither plan nor assigned exercises exist */}
          {!activePlan && (!assignedExercises || assignedExercises.length === 0) && (
            <Card className="glass-panel" padding="normal">
              <div className="empty-state-box">
                <div className="empty-state-icon">
                  <Dumbbell size={32} />
                </div>
                <span className="empty-state-title">No Workout Plan or Movements Assigned Yet</span>
                <p style={{ maxWidth: '480px', fontSize: '0.92rem', lineHeight: '1.6' }}>
                  Your assigned coach will evaluate your fitness assessment and assign custom
                  workout routines or specific movement targets with prescribed sets and repetitions shortly.
                </p>
              </div>
            </Card>
          )}
        </div>

        {/* SECTION: MY ATTENDANCE RECORD & VISIT STATS */}
        <div className="attendance-history-section">
          <div className="member-section-header">
            <div className="member-section-header-info">
              <h2 className="member-section-title">
                <Clock size={26} className="text-highlight" /> My Attendance & Gym Visits
              </h2>
              <p className="member-section-desc">
                Track your consistency, check-in history, and gym workout sessions.
              </p>
            </div>
            <div className="member-section-actions">
              <Badge variant="primary" size="md">
                {attendanceStats.thisMonthDays} Visits This Month
              </Badge>
            </div>
          </div>

          {/* 4 Attendance Metrics */}
          <div className="attendance-stats-grid">
            <div className="attendance-stat-box">
              <span className="attendance-stat-label">Month Attendance Rate</span>
              <span className="attendance-stat-value" style={{ color: '#34d399' }}>
                {attendanceStats.currentMonthPercentage}%
              </span>
              <span className="attendance-stat-sub">Based on days passed this month</span>
            </div>

            <div className="attendance-stat-box">
              <span className="attendance-stat-label">This Month Visits</span>
              <span className="attendance-stat-value" style={{ color: '#00e5ff' }}>
                {attendanceStats.thisMonthDays} Days
              </span>
              <span className="attendance-stat-sub">Current calendar month</span>
            </div>

            <div className="attendance-stat-box">
              <span className="attendance-stat-label">Completed Sessions</span>
              <span className="attendance-stat-value" style={{ color: 'var(--primary)' }}>
                {attendanceStats.completedSessions}
              </span>
              <span className="attendance-stat-sub">Checked out successfully</span>
            </div>

            <div className="attendance-stat-box">
              <span className="attendance-stat-label">Lifetime Total Visits</span>
              <span className="attendance-stat-value">
                {attendanceStats.totalDays} Days
              </span>
              <span className="attendance-stat-sub">All-time gym check-ins</span>
            </div>
          </div>

          {/* Attendance History Table */}
          <Card className="glass-panel" padding="none">
            {attendanceRecords && attendanceRecords.length > 0 ? (
              <div className="table-responsive">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Check-In Time</th>
                      <th>Check-Out Time</th>
                      <th>Duration</th>
                      <th>Status</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attendanceRecords.map((rec) => (
                      <tr key={rec._id}>
                        <td style={{ fontWeight: 600, color: '#ffffff' }}>
                          {rec.date ? new Date(rec.date).toLocaleDateString() : 'N/A'}
                        </td>
                        <td>{formatTime(rec.checkInTime)}</td>
                        <td>{formatTime(rec.checkOutTime)}</td>
                        <td>
                          <span style={{ color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                            {calculateDuration(rec.checkInTime, rec.checkOutTime)}
                          </span>
                        </td>
                        <td>
                          {rec.status === 'completed' ? (
                            <Badge variant="primary" size="sm">Completed</Badge>
                          ) : (
                            <span className="status-pill status-active">Active</span>
                          )}
                        </td>
                        <td style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                          {rec.notes || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state-box" style={{ padding: '2.5rem 1rem' }}>
                <div className="empty-state-icon">
                  <Clock size={28} />
                </div>
                <span className="empty-state-title">No Attendance Records Found</span>
                <p style={{ fontSize: '0.88rem' }}>
                  Use the Daily Check-In button above when you arrive at IronForge to start tracking your visits!
                </p>
              </div>
            )}
          </Card>
        </div>

        {/* SECTION: FITNESS PROGRESS & BODY COMPOSITION TRACKING */}
        <div className="member-progress-section" style={{ marginBottom: 'var(--space-2xl)' }}>
          <div className="member-section-header">
            <div className="member-section-header-info">
              <h2 className="member-section-title">
                <Activity size={26} className="text-highlight" /> Fitness Progress & Body Composition
              </h2>
              <p className="member-section-desc">
                Track your weight evolution, body composition reduction, and circumference milestones.
              </p>
            </div>
            <div className="member-section-actions">
              <Button
                variant="outline"
                size="sm"
                icon={RefreshCw}
                onClick={loadProgressHistory}
                disabled={loadingProgress}
              >
                Refresh
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={Plus}
                onClick={handleOpenAddProgress}
              >
                Log Metrics
              </Button>
            </div>
          </div>

          {/* 4 Summary Stats Metric Cards */}
          <div className="progress-stats-grid">
            <div className="progress-stat-box">
              <span className="progress-stat-label">Current Weight</span>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
                <span className="progress-stat-value" style={{ color: '#ffffff' }}>
                  {progressStats.currentWeight !== null ? `${progressStats.currentWeight} kg` : '—'}
                </span>
                {progressStats.weightChange !== null && (
                  <span
                    className={`stat-delta-badge ${progressStats.weightChange <= 0 ? 'loss' : 'gain'}`}
                    title="Weight change since first logged record"
                  >
                    {progressStats.weightChange <= 0 ? <TrendingDown size={12} /> : <TrendingUp size={12} />}
                    {progressStats.weightChange > 0 ? `+${progressStats.weightChange}` : progressStats.weightChange} kg
                  </span>
                )}
              </div>
              <span className="progress-stat-sub">
                {progressStats.startingWeight !== null ? `Baseline: ${progressStats.startingWeight} kg` : 'No weight recorded yet'}
              </span>
            </div>

            <div className="progress-stat-box">
              <span className="progress-stat-label">Body Fat Percentage</span>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
                <span className="progress-stat-value" style={{ color: '#00e5ff' }}>
                  {progressStats.currentBodyFat !== null ? `${progressStats.currentBodyFat}%` : '—'}
                </span>
                {progressStats.bodyFatChange !== null && (
                  <span
                    className={`stat-delta-badge ${progressStats.bodyFatChange <= 0 ? 'loss' : 'gain'}`}
                    title="Body fat change since baseline"
                  >
                    {progressStats.bodyFatChange <= 0 ? <TrendingDown size={12} /> : <TrendingUp size={12} />}
                    {progressStats.bodyFatChange > 0 ? `+${progressStats.bodyFatChange}` : progressStats.bodyFatChange}%
                  </span>
                )}
              </div>
              <span className="progress-stat-sub">
                {progressStats.startingBodyFat !== null ? `Baseline: ${progressStats.startingBodyFat}%` : 'No body fat recorded'}
              </span>
            </div>

            <div className="progress-stat-box">
              <span className="progress-stat-label">Total Progress Entries</span>
              <span className="progress-stat-value" style={{ color: 'var(--primary)' }}>
                {progressStats.totalRecords} Logs
              </span>
              <span className="progress-stat-sub">
                {progressStats.lastRecordedDate
                  ? `Last: ${new Date(progressStats.lastRecordedDate).toLocaleDateString()}`
                  : 'Start tracking today'}
              </span>
            </div>

            <div className="progress-stat-box">
              <span className="progress-stat-label">Latest Circumferences</span>
              <div className="latest-circumferences-pills">
                <span>Chest: <strong>{progressStats.latestChest ? `${progressStats.latestChest}cm` : '—'}</strong></span>
                <span>Waist: <strong>{progressStats.latestWaist ? `${progressStats.latestWaist}cm` : '—'}</strong></span>
                <span>Arms: <strong>{progressStats.latestArms ? `${progressStats.latestArms}cm` : '—'}</strong></span>
                <span>Thighs: <strong>{progressStats.latestThighs ? `${progressStats.latestThighs}cm` : '—'}</strong></span>
              </div>
            </div>
          </div>

          {/* SVG Trend Chart Card */}
          <Card className="glass-panel" padding="normal" style={{ marginBottom: '1.25rem' }}>
            <div className="card-title-header" style={{ marginBottom: '0.75rem' }}>
              <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <LineChart size={18} className="text-highlight" /> Weight Evolution Trendline
              </h3>
            </div>
            {renderWeightTrendChart()}
          </Card>

          {/* Progress Logs Table */}
          <Card className="glass-panel" padding="none">
            {progressRecords && progressRecords.length > 0 ? (
              <div className="table-responsive">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Weight</th>
                      <th>Body Fat</th>
                      <th>Measurements (Chest / Waist / Hips / Arms / Thighs)</th>
                      <th>Notes</th>
                      <th>Recorded By</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {progressRecords.map((rec) => (
                      <tr key={rec._id}>
                        <td style={{ fontWeight: 600, color: '#ffffff' }}>
                          {rec.recordedAt ? new Date(rec.recordedAt).toLocaleDateString() : 'N/A'}
                        </td>
                        <td style={{ fontWeight: 800, color: '#ffffff' }}>
                          {rec.weight !== null && rec.weight !== undefined ? `${rec.weight} kg` : '—'}
                        </td>
                        <td style={{ color: '#00e5ff', fontWeight: 700 }}>
                          {rec.bodyFatPercentage !== null && rec.bodyFatPercentage !== undefined ? `${rec.bodyFatPercentage}%` : '—'}
                        </td>
                        <td>
                          <span className="measurement-chips">
                            {rec.chest && <span>C: {rec.chest}cm</span>}
                            {rec.waist && <span>W: {rec.waist}cm</span>}
                            {rec.hips && <span>H: {rec.hips}cm</span>}
                            {rec.arms && <span>A: {rec.arms}cm</span>}
                            {rec.thighs && <span>T: {rec.thighs}cm</span>}
                            {!rec.chest && !rec.waist && !rec.hips && !rec.arms && !rec.thighs && <span style={{ color: 'var(--text-muted)' }}>—</span>}
                          </span>
                        </td>
                        <td style={{ color: 'var(--text-muted)', fontSize: '0.85rem', maxWidth: '200px' }}>
                          {rec.notes || '—'}
                        </td>
                        <td>
                          <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                            {rec.recordedBy?.name || 'Self'}
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '0.35rem' }}>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={Edit2}
                              onClick={() => handleOpenEditProgress(rec)}
                              title="Edit record"
                            />
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={Trash2}
                              onClick={() => handleDeleteProgress(rec._id)}
                              title="Delete record"
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state-box" style={{ padding: '2.5rem 1rem' }}>
                <div className="empty-state-icon">
                  <Scale size={28} />
                </div>
                <span className="empty-state-title">No Fitness Progress Records Yet</span>
                <p style={{ fontSize: '0.88rem', marginBottom: '1rem' }}>
                  Log your body weight and circumference metrics to visualize your transformation journey.
                </p>
                <Button
                  variant="primary"
                  size="md"
                  icon={Plus}
                  onClick={handleOpenAddProgress}
                >
                  Log First Measurement
                </Button>
              </div>
            )}
          </Card>
        </div>

        {/* SECTION: MY BILLING & PAYMENT INVOICES */}
        <div className="member-billing-section">
          <div className="member-section-header">
            <div className="member-section-header-info">
              <h2 className="member-section-title">
                <CreditCard size={26} className="text-highlight" /> Membership Billing & Payments
              </h2>
              <p className="member-section-desc">
                Review verified transaction receipts, subscription dues, and online invoice history.
              </p>
            </div>
            <div className="member-section-actions">
              <Button
                variant="primary"
                size="sm"
                icon={Zap}
                onClick={() => setRenewModalOpen(true)}
              >
                Renew / Upgrade Tier
              </Button>
            </div>
          </div>

          {/* Persistent Recovery / Reconciliation Banner if an order is pending or activation is completing */}
          {activeOrderContext?.orderId &&
            checkoutLifecycle &&
            ['payment_pending', 'activation_pending', 'payment_cancelled'].includes(checkoutLifecycle) && (
              <div
                className={`checkout-lifecycle-banner lifecycle-${CHECKOUT_LIFECYCLE_META[checkoutLifecycle]?.tone || 'info'}`}
                style={{ marginBottom: '1.25rem' }}
                role="status"
                aria-live="polite"
              >
                <div className="checkout-lifecycle-main">
                  <div className="checkout-lifecycle-icon">
                    {CHECKOUT_LIFECYCLE_META[checkoutLifecycle]?.spinning ? (
                      <Loader2 size={20} className="spin-icon" />
                    ) : checkoutLifecycle === 'activation_pending' ? (
                      <AlertCircle size={20} />
                    ) : (
                      <Clock size={20} />
                    )}
                  </div>
                  <div>
                    <div className="checkout-lifecycle-title">
                      {CHECKOUT_LIFECYCLE_META[checkoutLifecycle]?.label}
                    </div>
                    <p className="checkout-lifecycle-desc">
                      {checkoutStatusDetail || CHECKOUT_LIFECYCLE_META[checkoutLifecycle]?.detail}
                    </p>
                    <span className="checkout-lifecycle-order-ref">
                      Order Ref: {activeOrderContext.orderId}
                      {activeOrderContext.receiptNumber ? ` · Receipt: ${activeOrderContext.receiptNumber}` : ''}
                    </span>
                  </div>
                </div>
                <div className="checkout-lifecycle-actions">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={RefreshCw}
                    disabled={checkingOrderStatus}
                    onClick={() =>
                      reconcileOrderById(activeOrderContext.orderId, {
                        attemptIndex: 0,
                        autoPoll: false,
                        silent: false,
                      })
                    }
                  >
                    {checkingOrderStatus
                      ? 'Checking...'
                      : checkoutLifecycle === 'activation_pending'
                      ? 'Retry Activation'
                      : 'Check Payment Status'}
                  </Button>
                </div>
              </div>
            )}

          {/* 3 Billing Summary Metric Cards */}
          <div className="billing-stats-grid">
            <div className="billing-stat-box">
              <span className="billing-stat-label">Total Subscriptions Paid</span>
              <span className="billing-stat-value" style={{ color: '#34d399' }}>
                ₹{paymentsSummary.totalSpent || 0}
              </span>
              <span className="billing-stat-sub">Lifetime payments completed</span>
            </div>

            <div className="billing-stat-box">
              <span className="billing-stat-label">Invoices Issued</span>
              <span className="billing-stat-value" style={{ color: '#00e5ff' }}>
                {paymentsSummary.totalPaidTransactions || paymentsList.length} Records
              </span>
              <span className="billing-stat-sub">Paid & processed invoices</span>
            </div>

            <div className="billing-stat-box">
              <span className="billing-stat-label">Current Membership Tier</span>
              <span className="billing-stat-value" style={{ color: 'var(--primary)', fontSize: '1.3rem' }}>
                {membership?.plan?.name || 'No Active Tier'}
              </span>
              <span className="billing-stat-sub">
                {membership?.plan ? `${membership.daysRemaining} days remaining` : 'Select a package to activate'}
              </span>
            </div>
          </div>

          {/* Payment History Invoices Table */}
          <Card className="glass-panel" padding="none">
            {paymentsList && paymentsList.length > 0 ? (
              <div className="table-responsive">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Receipt #</th>
                      <th>Date</th>
                      <th>Plan / Item</th>
                      <th>Amount</th>
                      <th>Method</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentsList.map((pay) => (
                      <tr key={pay._id}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 700, color: '#ffffff' }}>
                          {pay.receiptNumber}
                        </td>
                        <td>
                          {pay.paymentDate
                            ? new Date(pay.paymentDate).toLocaleDateString()
                            : new Date(pay.createdAt).toLocaleDateString()}
                        </td>
                        <td style={{ fontWeight: 600 }}>
                          {pay.membershipPlan?.name || (pay.purpose === 'renewal' ? 'Membership Renewal' : 'Gym Membership')}
                        </td>
                        <td style={{ fontWeight: 800, color: '#ffffff' }}>
                          ₹{pay.amount}
                        </td>
                        <td>
                          <span
                            style={{
                              textTransform: 'uppercase',
                              fontSize: '0.75rem',
                              fontWeight: 800,
                              letterSpacing: '0.05em',
                              color:
                                pay.paymentMethod === 'razorpay' || pay.paymentMethod === 'upi'
                                  ? '#00e5ff'
                                  : pay.paymentMethod === 'cash'
                                  ? '#34d399'
                                  : 'var(--primary)',
                            }}
                          >
                            {formatPaymentMethodLabel(pay.paymentMethod)}
                          </span>
                        </td>
                        <td>
                          {pay.status === 'paid' && pay.fulfillmentStatus && pay.fulfillmentStatus !== 'fulfilled' ? (
                            <Badge variant="warning" size="sm">Activation Pending</Badge>
                          ) : pay.status === 'paid' ? (
                            <Badge variant="success" size="sm">Paid</Badge>
                          ) : pay.status === 'pending' ? (
                            <Badge variant="warning" size="sm">Pending</Badge>
                          ) : pay.status === 'cancelled' ? (
                            <Badge variant="outline" size="sm">Cancelled</Badge>
                          ) : pay.status === 'refunded' ? (
                            <Badge variant="secondary" size="sm">Refunded</Badge>
                          ) : (
                            <Badge variant="danger" size="sm">Failed</Badge>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                            <Button
                              variant="ghost"
                              size="sm"
                              icon={Receipt}
                              onClick={() => {
                                setSelectedReceipt(pay);
                                setReceiptModalOpen(true);
                              }}
                            >
                              Receipt
                            </Button>
                            {pay.razorpayOrderId &&
                              (pay.status === 'pending' ||
                                (pay.status === 'paid' &&
                                  pay.fulfillmentStatus &&
                                  pay.fulfillmentStatus !== 'fulfilled')) && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  icon={RefreshCw}
                                  disabled={checkingOrderStatus}
                                  onClick={() =>
                                    reconcileOrderById(pay.razorpayOrderId, {
                                      attemptIndex: 0,
                                      autoPoll: false,
                                      silent: false,
                                    })
                                  }
                                >
                                  Verify Status
                                </Button>
                              )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state-box" style={{ padding: '2.5rem 1rem' }}>
                <div className="empty-state-icon">
                  <CreditCard size={28} />
                </div>
                <span className="empty-state-title">No Payment Invoices Yet</span>
                <p style={{ fontSize: '0.88rem', marginBottom: '1rem' }}>
                  Upgrade or renew your membership using online Razorpay checkout to view verified payment records here.
                </p>
                <Button
                  variant="primary"
                  size="md"
                  icon={Zap}
                  onClick={() => setRenewModalOpen(true)}
                >
                  Purchase Membership Plan
                </Button>
              </div>
            )}
          </Card>
        </div>

        {/* EDIT PROFILE MODAL */}
        <Modal
          isOpen={editProfileModalOpen}
          onClose={() => setEditProfileModalOpen(false)}
          title="Edit Personal Information"
          subtitle="Keep your contact and emergency information up to date."
          size="md"
        >
          <form onSubmit={handleUpdateProfile}>
            <div className="modal-form-grid">
              <div className="form-field modal-form-col-full">
                <label className="field-label">Full Name</label>
                <input
                  type="text"
                  required
                  className="field-input"
                  value={profileForm.name}
                  onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                />
              </div>

              <div className="form-field">
                <label className="field-label">Phone Number</label>
                <input
                  type="text"
                  className="field-input"
                  placeholder="+1 (555) 000-0000"
                  value={profileForm.phone}
                  onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                />
              </div>

              <div className="form-field">
                <label className="field-label">Gender</label>
                <select
                  className="field-select"
                  value={profileForm.gender}
                  onChange={(e) => setProfileForm({ ...profileForm, gender: e.target.value })}
                >
                  <option value="unspecified">Unspecified</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </div>

              <div className="form-field modal-form-col-full">
                <label className="field-label">Date of Birth</label>
                <input
                  type="date"
                  className="field-input"
                  value={profileForm.dateOfBirth}
                  onChange={(e) => setProfileForm({ ...profileForm, dateOfBirth: e.target.value })}
                />
              </div>

              <div className="form-field modal-form-col-full">
                <label className="field-label">Home Address</label>
                <input
                  type="text"
                  className="field-input"
                  placeholder="Street address, City"
                  value={profileForm.address}
                  onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                />
              </div>

              <div className="form-field modal-form-col-full">
                <label className="field-label">Emergency Contact (Name / Phone / Relation)</label>
                <div className="emergency-inputs-grid">
                  <input
                    type="text"
                    className="field-input"
                    placeholder="Name"
                    value={profileForm.emergencyName}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, emergencyName: e.target.value })
                    }
                  />
                  <input
                    type="text"
                    className="field-input"
                    placeholder="Phone"
                    value={profileForm.emergencyPhone}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, emergencyPhone: e.target.value })
                    }
                  />
                  <input
                    type="text"
                    className="field-input"
                    placeholder="Relation"
                    value={profileForm.emergencyRelation}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, emergencyRelation: e.target.value })
                    }
                  />
                </div>
              </div>
            </div>

            <div className="modal-actions-row">
              <Button variant="ghost" size="md" onClick={() => setEditProfileModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="md" disabled={submitting}>
                {submitting ? 'Saving...' : 'Update Profile'}
              </Button>
            </div>
          </form>
        </Modal>

        {/* RENEW / UPGRADE MEMBERSHIP MODAL (OFFICIAL RAZORPAY FIVE-METHOD CHECKOUT) */}
        <Modal
          isOpen={renewModalOpen}
          onClose={() => {
            if (!paymentProcessing) {
              setRenewModalOpen(false);
            }
          }}
          title="Select Membership Plan & Payment Method"
          subtitle="Choose your membership tier and preferred payment option. Processed securely via official Razorpay Checkout."
          size="lg"
        >
          <div className="checkout-modal-content">
            {/* Clearly Labeled Local Demonstration Mode Banner */}
            {gatewayConfig.demoMode && (
              <div
                className="demo-payment-mode-banner"
                data-testid="demo-payment-mode-banner"
                role="note"
              >
                <span className="demo-mode-ribbon">DEMONSTRATION PAYMENT MODE</span>
                <span>
                  Isolated local presentation sandbox using a mocked payment gateway.{' '}
                  <strong>No real money is charged and zero external payment requests are sent.</strong>
                </span>
              </div>
            )}

            {/* Local Mocked Gateway Simulator Card (Active only in isolated local DEMO_PAYMENT_MODE) */}
            {gatewayConfig.demoMode && demoCheckoutSession && (
              <div
                className="demo-gateway-simulator-card"
                data-testid="demo-gateway-simulator"
                role="region"
                aria-label="Demonstration Payment Gateway Window"
              >
                <div className="demo-gateway-header">
                  <div>
                    <span className="demo-gateway-badge">MOCKED RAZORPAY SANDBOX · DEMO ONLY</span>
                    <h4 className="demo-gateway-title">
                      IronForge Gym — Demonstration Checkout
                    </h4>
                  </div>
                  <div className="demo-gateway-amount">
                    ₹{Number(demoCheckoutSession.orderData?.amount || 0).toLocaleString('en-IN')} INR
                  </div>
                </div>

                <div className="demo-gateway-meta-grid">
                  <div>
                    <span className="demo-gateway-label">Authoritative Order ID</span>
                    <code>{demoCheckoutSession.orderData?.orderId}</code>
                  </div>
                  <div>
                    <span className="demo-gateway-label">Selected Instrument</span>
                    <strong>{formatPaymentMethodLabel(demoCheckoutSession.instrument)}</strong>
                  </div>
                  <div>
                    <span className="demo-gateway-label">Standard Checkout Sequence</span>
                    <code>
                      {(demoCheckoutSession.orderData?.checkoutConfig?.display?.sequence || []).join(' → ')}
                    </code>
                  </div>
                </div>

                <div className="demo-gateway-actions">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={demoCheckoutSession.authorizing}
                    onClick={async () => {
                      const session = demoCheckoutSession;
                      setDemoCheckoutSession(null);
                      if (session?.options?.modal?.ondismiss) {
                        await session.options.modal.ondismiss();
                      }
                    }}
                  >
                    Cancel Demo Checkout
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    icon={demoCheckoutSession.authorizing ? Loader2 : CheckCircle2}
                    disabled={demoCheckoutSession.authorizing}
                    onClick={async () => {
                      const session = demoCheckoutSession;
                      try {
                        setDemoCheckoutSession((prev) =>
                          prev ? { ...prev, authorizing: true } : prev
                        );
                        const authPayload = await paymentsApi.authorizeDemoOrder({
                          orderId: session.orderData.orderId,
                          instrument: session.instrument,
                        });
                        setDemoCheckoutSession(null);
                        await session.options.handler(authPayload);
                      } catch (demoErr) {
                        setDemoCheckoutSession(null);
                        setCheckoutLifecycle('payment_failed');
                        setCheckoutStatusDetail(demoErr.message || 'Demo authorization failed.');
                        setError(demoErr.message || 'Demo authorization failed.');
                        setPaymentProcessing(false);
                        inFlightCheckoutRef.current = false;
                      }
                    }}
                  >
                    {demoCheckoutSession.authorizing
                      ? 'Authorizing Demo Payment...'
                      : `Complete Demo Payment (${formatPaymentMethodLabel(demoCheckoutSession.instrument)})`}
                  </Button>
                </div>
              </div>
            )}

            {/* Gateway Availability Alert */}
            {!gatewayConfig.loading && !gatewayConfig.available && (
              <div className="checkout-lifecycle-banner lifecycle-danger" role="alert">
                <div className="checkout-lifecycle-main">
                  <div className="checkout-lifecycle-icon">
                    <AlertCircle size={20} />
                  </div>
                  <div>
                    <div className="checkout-lifecycle-title">Online Payment Gateway Unavailable</div>
                    <p className="checkout-lifecycle-desc">
                      {gatewayConfig.errorMessage ||
                        'Online checkout is temporarily offline. Please try again later or complete payment at the IronForge front desk.'}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Live Checkout Lifecycle State Banner */}
            {checkoutLifecycle && CHECKOUT_LIFECYCLE_META[checkoutLifecycle] && (
              <div
                className={`checkout-lifecycle-banner lifecycle-${CHECKOUT_LIFECYCLE_META[checkoutLifecycle].tone}`}
                role="status"
                aria-live="polite"
                data-testid="checkout-lifecycle-banner"
              >
                <div className="checkout-lifecycle-main">
                  <div className="checkout-lifecycle-icon">
                    {CHECKOUT_LIFECYCLE_META[checkoutLifecycle].spinning ? (
                      <Loader2 size={20} className="spin-icon" />
                    ) : checkoutLifecycle === 'paid_and_active' ? (
                      <CheckCircle2 size={20} />
                    ) : checkoutLifecycle === 'payment_failed' ? (
                      <XCircle size={20} />
                    ) : (
                      <AlertCircle size={20} />
                    )}
                  </div>
                  <div>
                    <div className="checkout-lifecycle-title">
                      {CHECKOUT_LIFECYCLE_META[checkoutLifecycle].label}
                    </div>
                    <p className="checkout-lifecycle-desc">
                      {checkoutStatusDetail || CHECKOUT_LIFECYCLE_META[checkoutLifecycle].detail}
                    </p>
                    {activeOrderContext?.orderId && (
                      <span className="checkout-lifecycle-order-ref">
                        Order ID: {activeOrderContext.orderId}
                        {activeOrderContext.receiptNumber ? ` · Receipt: ${activeOrderContext.receiptNumber}` : ''}
                      </span>
                    )}
                  </div>
                </div>

                {activeOrderContext?.orderId &&
                  ['payment_pending', 'activation_pending', 'payment_cancelled'].includes(checkoutLifecycle) && (
                    <div className="checkout-lifecycle-actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={RefreshCw}
                        disabled={checkingOrderStatus || paymentProcessing}
                        onClick={() =>
                          reconcileOrderById(activeOrderContext.orderId, {
                            attemptIndex: 0,
                            autoPoll: false,
                            silent: false,
                          })
                        }
                      >
                        {checkingOrderStatus
                          ? 'Checking...'
                          : checkoutLifecycle === 'activation_pending'
                          ? 'Retry Activation'
                          : 'Check Status'}
                      </Button>
                    </div>
                  )}
              </div>
            )}

            {/* Step 1: Membership Tier Selector */}
            <div className="checkout-step-heading-row">
              <span className="checkout-step-pill">Step 1</span>
              <h4 className="checkout-step-heading">Choose Membership Package</h4>
            </div>

            <div className="plan-selector-grid" role="radiogroup" aria-label="Membership Package Selection">
              {availablePlans.map((p) => {
                const isSelected = selectedPlanForPurchase?._id === p._id;
                return (
                  <div
                    key={p._id}
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={0}
                    className={`plan-select-card ${isSelected ? 'selected' : ''}`}
                    onClick={() => !paymentProcessing && setSelectedPlanForPurchase(p)}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !paymentProcessing) {
                        e.preventDefault();
                        setSelectedPlanForPurchase(p);
                      }
                    }}
                  >
                    <div>
                      <div className="plan-select-card-header">
                        <h4 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#ffffff' }}>
                          {p.name}
                        </h4>
                        {isSelected && (
                          <Badge variant="primary" size="sm">
                            <Check size={13} style={{ marginRight: '0.2rem' }} /> Selected
                          </Badge>
                        )}
                      </div>
                      <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', margin: '0.35rem 0' }}>
                        {p.description || 'Full gym floor and amenity tier access.'}
                      </p>
                    </div>

                    <div>
                      <div style={{ margin: '0.65rem 0' }}>
                        <span className="plan-select-card-price">₹{p.price}</span>
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                          {' '}
                          / {p.duration} {p.duration === 1 ? 'month' : 'months'}
                        </span>
                      </div>

                      <ul
                        style={{
                          fontSize: '0.8rem',
                          color: 'var(--text-secondary)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.3rem',
                        }}
                      >
                        {p.features?.slice(0, 3).map((feat, idx) => (
                          <li key={idx} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <CheckCircle2 size={13} style={{ color: '#34d399', flexShrink: 0 }} />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Step 2: Five Visually Distinct Payment Method Options */}
            <div className="checkout-step-heading-row" style={{ marginTop: '1.35rem' }}>
              <span className="checkout-step-pill">Step 2</span>
              <h4 id="payment-methods-heading" className="checkout-step-heading">
                Select Preferred Payment Method
              </h4>
            </div>

            <div
              className="payment-methods-grid"
              role="radiogroup"
              aria-labelledby="payment-methods-heading"
            >
              {CHECKOUT_PAYMENT_OPTIONS.map((opt, idx) => {
                const IconComp = opt.icon;
                const disabled = isMethodDisabled(opt.id);
                const isSelected = selectedPaymentMethod === opt.id && !disabled;

                let dynamicStatusText = opt.meta;
                if (disabled) {
                  dynamicStatusText = !gatewayConfig.available
                    ? 'Gateway Offline'
                    : 'Not Active on Merchant';
                } else if (opt.id === 'netbanking' && gatewayConfig.methodDetails?.enabledBanksCount > 0) {
                  dynamicStatusText = `${gatewayConfig.methodDetails.enabledBanksCount}+ Supported Banks`;
                } else if (opt.id === 'wallet' && gatewayConfig.methodDetails?.enabledWallets?.length > 0) {
                  dynamicStatusText = `${gatewayConfig.methodDetails.enabledWallets.length} Active Wallets`;
                }

                return (
                  <button
                    key={opt.id}
                    type="button"
                    ref={(el) => {
                      methodOptionRefs.current[opt.id] = el;
                    }}
                    role="radio"
                    aria-checked={isSelected}
                    aria-disabled={disabled || paymentProcessing}
                    disabled={disabled || paymentProcessing}
                    tabIndex={isSelected ? 0 : -1}
                    data-method-id={opt.id}
                    className={`payment-method-card ${isSelected ? 'selected' : ''} ${
                      disabled ? 'disabled' : ''
                    }`}
                    onClick={() => {
                      if (!disabled && !paymentProcessing) {
                        setSelectedPaymentMethod(opt.id);
                      }
                    }}
                    onKeyDown={(e) => handlePaymentOptionKeyDown(e, idx)}
                  >
                    <div className="payment-method-card-top">
                      <div className={`payment-method-icon-box ${isSelected ? 'active' : ''}`}>
                        <IconComp size={20} />
                      </div>
                      <div className="payment-method-radio-indicator" aria-hidden="true">
                        {disabled ? (
                          <span className="method-unavailable-pill">Unavailable</span>
                        ) : isSelected ? (
                          <span className="method-selected-dot">
                            <Check size={12} />
                          </span>
                        ) : (
                          <span className="method-unselected-ring" />
                        )}
                      </div>
                    </div>

                    <div className="payment-method-card-body">
                      <span className="payment-method-title">{opt.title}</span>
                      <p className="payment-method-desc">{opt.description}</p>
                    </div>

                    <div className="payment-method-card-footer">
                      <span className={`payment-method-meta ${disabled ? 'text-danger' : ''}`}>
                        {dynamicStatusText}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Accurate Gateway Instrument Guidance Note */}
            <div className="checkout-gateway-disclosure">
              <Info size={16} className="checkout-disclosure-icon" />
              <span>
                {selectedPaymentMethod === 'credit_card' || selectedPaymentMethod === 'debit_card' ? (
                  <>
                    <strong>Card Checkout Note:</strong> Razorpay Standard Checkout opens the unified{' '}
                    <strong>Cards</strong> section first; Credit vs. Debit card subtype is verified
                    authoritatively from your card issuer BIN upon capture.
                  </>
                ) : selectedPaymentMethod === 'upi' ? (
                  <>
                    <strong>UPI / Scan QR Note:</strong> Opens Razorpay&rsquo;s native UPI section first—supporting
                    dynamic payment QR codes on desktop and installed UPI Intent apps where enabled on the merchant
                    gateway.
                  </>
                ) : (
                  <>
                    <strong>Secure Gateway Processing:</strong> Opens official Razorpay Standard Checkout prioritized
                    for <strong>{formatPaymentMethodLabel(selectedPaymentMethod)}</strong>. Membership activates only
                    after server-side capture verification.
                  </>
                )}
              </span>
            </div>

            {/* Authoritative Order Summary */}
            {selectedPlanForPurchase && (
              <div className="checkout-order-summary-box" data-testid="authoritative-order-summary">
                <div>
                  <span className="checkout-summary-eyebrow">
                    Authoritative Membership Amount (INR)
                  </span>
                  <span className="checkout-summary-plan-title">
                    {selectedPlanForPurchase.name} ({selectedPlanForPurchase.duration}{' '}
                    {selectedPlanForPurchase.duration === 1 ? 'Month' : 'Months'} Access)
                  </span>
                  <span className="checkout-summary-method-pref">
                    Preferred Mode: <strong>{formatPaymentMethodLabel(selectedPaymentMethod)}</strong>
                  </span>
                </div>
                <div className="checkout-summary-price-col">
                  <span className="checkout-summary-amount">
                    ₹{Number(selectedPlanForPurchase.price).toLocaleString('en-IN')} INR
                  </span>
                  <span className="checkout-summary-subnote">
                    <ShieldCheck size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: '4px', color: '#34d399' }} />
                    256-bit Encrypted Razorpay Checkout
                  </span>
                </div>
              </div>
            )}

            <div className="modal-actions-row checkout-modal-actions" style={{ marginTop: '1.35rem' }}>
              <Button
                variant="ghost"
                size="md"
                onClick={() => setRenewModalOpen(false)}
                disabled={paymentProcessing}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="md"
                icon={paymentProcessing ? Loader2 : Zap}
                onClick={() => handleInitiatePayment(selectedPlanForPurchase)}
                disabled={
                  paymentProcessing ||
                  !selectedPlanForPurchase ||
                  !gatewayConfig.available ||
                  isMethodDisabled(selectedPaymentMethod)
                }
              >
                {paymentProcessing
                  ? CHECKOUT_LIFECYCLE_META[checkoutLifecycle]?.label || 'Processing...'
                  : `Continue to Razorpay · ₹${selectedPlanForPurchase?.price || 0}`}
              </Button>
            </div>
          </div>
        </Modal>

        {/* PAYMENT RECEIPT MODAL */}
        <Modal
          isOpen={receiptModalOpen}
          onClose={() => {
            setReceiptModalOpen(false);
            setSelectedReceipt(null);
          }}
          title="Official Payment Receipt"
          subtitle="Verified transaction receipt from IronForge Gym Management System."
          size="md"
        >
          {selectedReceipt && (
            <div className="receipt-view-container">
              <div className="receipt-header">
                <div>
                  <div className="receipt-brand-logo">
                    IRON<span>FORGE</span> GYM
                  </div>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    Membership & Billing Division
                  </span>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <Badge
                    variant={selectedReceipt.status === 'paid' ? 'primary' : 'warning'}
                    size="md"
                  >
                    {selectedReceipt.status.toUpperCase()}
                  </Badge>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginTop: '0.25rem' }}>
                    Ref: {selectedReceipt.receiptNumber}
                  </span>
                </div>
              </div>

              <div className="receipt-meta-grid">
                <div className="receipt-meta-item">
                  <label>Billed Athlete</label>
                  <span>{dashboardData?.member?.user?.name || user?.name}</span>
                </div>
                <div className="receipt-meta-item">
                  <label>Email Address</label>
                  <span>{dashboardData?.member?.user?.email || user?.email}</span>
                </div>
                <div className="receipt-meta-item">
                  <label>Payment Date</label>
                  <span>
                    {selectedReceipt.paymentDate
                      ? new Date(selectedReceipt.paymentDate).toLocaleString()
                      : new Date(selectedReceipt.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="receipt-meta-item">
                  <label>Payment Method</label>
                  <span>
                    {formatPaymentMethodLabel(selectedReceipt.paymentMethod)}
                  </span>
                </div>
              </div>

              <table className="receipt-summary-table">
                <thead>
                  <tr>
                    <th>Description</th>
                    <th>Term</th>
                    <th style={{ textAlign: 'right' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ fontWeight: 600, color: '#ffffff' }}>
                      {selectedReceipt.membershipPlan?.name || 'Membership Subscription Tier'}
                    </td>
                    <td>
                      {selectedReceipt.membershipPlan?.duration ? `${selectedReceipt.membershipPlan.duration} Months` : 'Standard'}
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700, color: '#ffffff' }}>
                      ₹{selectedReceipt.amount}
                    </td>
                  </tr>
                </tbody>
              </table>

              <div className="receipt-total-box">
                <span>Total Amount Paid:</span>
                <span style={{ color: '#34d399', fontSize: '1.4rem' }}>
                  ₹{selectedReceipt.amount} INR
                </span>
              </div>

              {selectedReceipt.razorpayPaymentId && (
                <div style={{ marginTop: '0.75rem', fontSize: '0.8rem', color: 'var(--text-muted)', background: 'rgba(255, 255, 255, 0.03)', padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)' }}>
                  <div><strong>Razorpay Order ID:</strong> {selectedReceipt.razorpayOrderId || 'N/A'}</div>
                  <div><strong>Gateway Payment ID:</strong> {selectedReceipt.razorpayPaymentId}</div>
                </div>
              )}

              <div className="receipt-footer-note">
                Thank you for training with IronForge! This is a computer-generated transaction receipt.
              </div>

              <div className="modal-actions-row" style={{ marginTop: '1.25rem' }}>
                <Button
                  variant="ghost"
                  size="md"
                  onClick={() => {
                    setReceiptModalOpen(false);
                    setSelectedReceipt(null);
                  }}
                >
                  Close Receipt
                </Button>
              </div>
            </div>
          )}
        </Modal>

        {/* LOG / EDIT FITNESS PROGRESS MODAL */}
        <Modal
          isOpen={progressModalOpen}
          onClose={() => setProgressModalOpen(false)}
          title={editingProgressId ? 'Edit Fitness Measurements' : 'Log Fitness Progress'}
          subtitle="Record body weight, body fat %, and circumference metrics."
          size="md"
        >
          <form onSubmit={handleSaveProgress}>
            {progressError && (
              <div
                className="auth-error-alert"
                style={{ marginBottom: '1rem' }}
              >
                <AlertCircle size={16} className="error-icon" />
                <span>{progressError}</span>
              </div>
            )}

            <div className="modal-form-grid">
              <div className="form-field">
                <label className="field-label">Weight (kg)</label>
                <input
                  type="number"
                  step="0.1"
                  min="20"
                  max="500"
                  className="field-input"
                  placeholder="e.g. 78.5"
                  value={progressForm.weight}
                  onChange={(e) =>
                    setProgressForm({ ...progressForm, weight: e.target.value })
                  }
                />
              </div>

              <div className="form-field">
                <label className="field-label">Body Fat (%)</label>
                <input
                  type="number"
                  step="0.1"
                  min="1"
                  max="75"
                  className="field-input"
                  placeholder="e.g. 18.2"
                  value={progressForm.bodyFatPercentage}
                  onChange={(e) =>
                    setProgressForm({ ...progressForm, bodyFatPercentage: e.target.value })
                  }
                />
              </div>

              <div className="form-field">
                <label className="field-label">Chest Circumference (cm)</label>
                <input
                  type="number"
                  step="0.5"
                  min="20"
                  max="250"
                  className="field-input"
                  placeholder="e.g. 102"
                  value={progressForm.chest}
                  onChange={(e) =>
                    setProgressForm({ ...progressForm, chest: e.target.value })
                  }
                />
              </div>

              <div className="form-field">
                <label className="field-label">Waist Circumference (cm)</label>
                <input
                  type="number"
                  step="0.5"
                  min="20"
                  max="250"
                  className="field-input"
                  placeholder="e.g. 84"
                  value={progressForm.waist}
                  onChange={(e) =>
                    setProgressForm({ ...progressForm, waist: e.target.value })
                  }
                />
              </div>

              <div className="form-field">
                <label className="field-label">Hips Circumference (cm)</label>
                <input
                  type="number"
                  step="0.5"
                  min="20"
                  max="250"
                  className="field-input"
                  placeholder="e.g. 96"
                  value={progressForm.hips}
                  onChange={(e) =>
                    setProgressForm({ ...progressForm, hips: e.target.value })
                  }
                />
              </div>

              <div className="form-field">
                <label className="field-label">Arms / Biceps (cm)</label>
                <input
                  type="number"
                  step="0.5"
                  min="10"
                  max="100"
                  className="field-input"
                  placeholder="e.g. 36.5"
                  value={progressForm.arms}
                  onChange={(e) =>
                    setProgressForm({ ...progressForm, arms: e.target.value })
                  }
                />
              </div>

              <div className="form-field">
                <label className="field-label">Thighs Circumference (cm)</label>
                <input
                  type="number"
                  step="0.5"
                  min="15"
                  max="150"
                  className="field-input"
                  placeholder="e.g. 58"
                  value={progressForm.thighs}
                  onChange={(e) =>
                    setProgressForm({ ...progressForm, thighs: e.target.value })
                  }
                />
              </div>

              <div className="form-field">
                <label className="field-label">Recorded Date</label>
                <input
                  type="date"
                  className="field-input"
                  value={progressForm.recordedAt}
                  onChange={(e) =>
                    setProgressForm({ ...progressForm, recordedAt: e.target.value })
                  }
                />
              </div>

              <div className="form-field modal-form-col-full">
                <label className="field-label">Notes & Observations</label>
                <textarea
                  className="field-textarea"
                  rows={3}
                  placeholder="e.g. Completed 4-week cut, energy levels high, PRs maintained."
                  value={progressForm.notes}
                  onChange={(e) =>
                    setProgressForm({ ...progressForm, notes: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="modal-actions-row">
              <Button
                type="button"
                variant="ghost"
                size="md"
                onClick={() => setProgressModalOpen(false)}
                disabled={savingProgress}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={savingProgress}
              >
                {savingProgress
                  ? 'Saving Metrics...'
                  : editingProgressId
                  ? 'Update Record'
                  : 'Save Progress Record'}
              </Button>
            </div>
          </form>
        </Modal>
      </div>
    </div>
  );
}

