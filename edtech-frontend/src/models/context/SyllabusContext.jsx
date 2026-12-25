import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import syllabusService from '../services/syllabusService';
import subscriptionService from '../services/subscriptionService';
import { openRazorpayCheckout } from '../../utils/razorpayService';
import { useAuth } from './AuthContext';

const SyllabusContext = createContext(null);

export const useSyllabusState = () => {
  const context = useContext(SyllabusContext);
  if (!context) throw new Error('useSyllabusState must be used within a SyllabusProvider');
  return context;
};

const DEFAULT_PRICING = {
  perSubjectMonthly: 499,
  perSubjectQuarterly: 1299,
  perSubjectYearly: 3999,
};

const DEFAULT_CYCLE_SETTINGS = {
  quarterlyDiscount: 10,
  yearlyDiscount: 20,
};

const EMPTY_ENTITLEMENTS = {
  hasActiveSubscription: false,
  allAccess: false,
  activePlanIds: [],
  activeSubscriptionIds: [],
  allowedSubjectIds: [],
  allowedSubjects: [],
  allowedClasses: [],
  expiresAt: null,
};

const normBoardVal = (b) => {
  const s = String(b || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('cbse')) return 'cbse';
  if (s.includes('icse')) return 'icse';
  if (s.startsWith('state-')) return s;
  if (s === 'mp' || s === 'up') return `state-${s}`;
  return s;
};

const normClassVal = (c) => {
  const m = String(c ?? '').match(/\d+/);
  return m ? String(Number(m[0])) : '';
};

const cleanSubj = (v) =>
  String(v || '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const subCoversSubject = (sub, subjectInfo) => {
  if (!sub || sub.status !== 'active') return false;
  if (sub.expiresAt && new Date(sub.expiresAt) <= new Date()) return false;

  const subBoard = String(sub.board || 'all').trim().toLowerCase();
  const infoBoard = normBoardVal(subjectInfo?.board);
  if (subBoard && subBoard !== 'all' && infoBoard && normBoardVal(subBoard) !== infoBoard) {
    return false;
  }

  const tc = String(sub.targetClass || 'All Classes').trim().toLowerCase();
  const allCls = !tc || tc === 'all' || tc.includes('all classes');
  if (!allCls) {
    const subClass = sub.normalizedClass || normClassVal(sub.targetClass);
    const infoClass = normClassVal(subjectInfo?.classLevel ?? subjectInfo?.class ?? subjectInfo?.classId);
    if (subClass && infoClass && subClass !== infoClass) {
      return false;
    }
  }

  const ts = String(sub.targetSubject || 'All Subjects').trim().toLowerCase();
  if (!ts || ts === 'all' || ts.includes('all subjects') || ts.includes('all classes')) {
    return true;
  }

  const id = subjectInfo?.id || subjectInfo?._id;
  if (id && Array.isArray(sub.subjectIds) && sub.subjectIds.some((sid) => String(sid) === String(id))) {
    return true;
  }

  const targets = Array.isArray(sub.selectedSubjects) && sub.selectedSubjects.length > 0
    ? sub.selectedSubjects
    : String(sub.targetSubject || '').split(',').map((s) => s.trim()).filter(Boolean);

  const rawName = String(subjectInfo?.name || subjectInfo?.subjectName || '').trim().toLowerCase();
  const cName = cleanSubj(rawName);
  const rawCode = String(subjectInfo?.code || subjectInfo?.subjectCode || '').trim().toLowerCase();

  return targets.some((entry) => {
    const t = String(entry || '').trim().toLowerCase();
    if (!t) return false;
    const cT = cleanSubj(t);
    if (rawName && (rawName === t || rawName.includes(t) || t.includes(rawName))) return true;
    if (cName && cT && (cName === cT || cName.includes(cT) || cT.includes(cName))) return true;
    if (rawCode && (rawCode === t || rawCode.includes(t))) return true;
    return false;
  });
};

export const SyllabusProvider = ({ children }) => {
  const { user, token, isAdmin } = useAuth();

  const [selectedBoard, setSelectedBoard] = useState(() => {
    return user?.board ? user.board.toLowerCase() : 'cbse';
  });
  const [selectedStateBoard, setSelectedStateBoard] = useState(() => {
    return user?.stateBoard || 'state-mp';
  });
  // No silent '10' default: guessing a class is what surfaced Class 10 content to a
  // Class 1 student. Null means "not chosen yet" and the UI asks for it.
  const [selectedClass, setSelectedClass] = useState(() => {
    const n = String(user?.classId ?? '').match(/\d+/)?.[0];
    return n && Number(n) >= 1 && Number(n) <= 12 ? String(Number(n)) : null;
  });

  const [subjects, setSubjects] = useState([]);
  const [plans, setPlans] = useState([]);
  const [plansLoading, setPlansLoading] = useState(true);

  // Authoritative subscription state hydrated from MongoDB for the signed-in account.
  const [activeSubscriptions, setActiveSubscriptions] = useState([]);
  const [subscriptionHistory, setSubscriptionHistory] = useState([]);
  const [entitlements, setEntitlements] = useState(EMPTY_ENTITLEMENTS);
  const [subscriptionLoading, setSubscriptionLoading] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState('');
  const [paymentMessageType, setPaymentMessageType] = useState(null); // 'success' | 'error' | null
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState(null);

  // Subject Pricing rates & discount rules (loaded from backend BillingSettings)
  const [subjectPricing, setSubjectPricing] = useState(DEFAULT_PRICING);
  const [cycleSettings, setCycleSettings] = useState(DEFAULT_CYCLE_SETTINGS);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Sync board/class selection when the logged-in user changes.
  useEffect(() => {
    const n = String(user?.classId ?? '').match(/\d+/)?.[0];
    if (n && Number(n) >= 1 && Number(n) <= 12) {
      setSelectedClass(String(Number(n)));
    }
    if (user?.board) {
      const uBoard = user.board.toLowerCase();
      if (uBoard.startsWith('state-') || uBoard === 'mp' || uBoard === 'up') {
        setSelectedBoard('state');
        setSelectedStateBoard(uBoard.startsWith('state-') ? uBoard : `state-${uBoard}`);
      } else {
        setSelectedBoard(uBoard);
      }
    }
  }, [user?.classId, user?.board]);

  // Clear legacy un-scoped localStorage keys from older builds so stale status never interferes.
  useEffect(() => {
    try {
      localStorage.removeItem('user_payment_status');
      localStorage.removeItem('selected_subscription_plan_id');
      localStorage.removeItem('admin_subscription_plans');
      localStorage.removeItem('admin_subscriptions_list');
    } catch {
      // ignore storage access issues
    }
  }, []);

  const applySubscriptionPayload = useCallback((data) => {
    const active = Array.isArray(data?.activeSubscriptions) ? data.activeSubscriptions : [];
    const history = Array.isArray(data?.history) ? data.history : [];
    const nextEnt = data?.entitlements || EMPTY_ENTITLEMENTS;
    setActiveSubscriptions(active);
    setSubscriptionHistory(history);
    setEntitlements(nextEnt);
    const firstActivePlanId = active.find((s) => s.plan)?.plan || active[0]?._id || null;
    setSelectedPlanId(firstActivePlanId ? String(firstActivePlanId) : null);
  }, []);

  const fetchMySubscriptions = useCallback(async () => {
    if (!token || !user?._id) {
      setActiveSubscriptions([]);
      setSubscriptionHistory([]);
      setEntitlements(EMPTY_ENTITLEMENTS);
      setSelectedPlanId(null);
      setSubscriptionLoading(false);
      return;
    }

    setSubscriptionLoading(true);
    try {
      const res = await subscriptionService.getMySubscriptions();
      applySubscriptionPayload(res.data);
    } catch (err) {
      console.error('Could not fetch student subscriptions from backend:', err);
    } finally {
      setSubscriptionLoading(false);
    }
  }, [token, user?._id, applySubscriptionPayload]);

  // Hydrate whenever user logs in, switches accounts, or reloads. Clear banners on account change.
  useEffect(() => {
    setPaymentMessage('');
    setPaymentMessageType(null);
    fetchMySubscriptions();
  }, [user?._id, token, fetchMySubscriptions]);

  const fetchSubjects = useCallback(async () => {
    if (!selectedBoard || !selectedClass) return;
    setLoading(true);
    setError(null);
    try {
      const targetQueryBoard = selectedBoard === 'state' ? selectedStateBoard : selectedBoard;
      const res = await syllabusService.getSubjects(targetQueryBoard, selectedClass);
      let subjectList = [];
      if (Array.isArray(res.data)) {
        subjectList = res.data;
      } else if (res.data && Array.isArray(res.data.data)) {
        subjectList = res.data.data;
      }

      if (subjectList.length > 0) {
        const formattedSubjects = subjectList.map((item) => ({
          id: item._id || item.id,
          name: item.subjectName || item.name,
          code: item.subjectCode || item.code,
          description: item.description || item.desc || '',
          color: item.color || '#4F6EF7',
          icon: item.icon || 'BookOpen',
          chapters: item.chapters || [],
          chapterCount: item.chapters ? item.chapters.length : 0,
          classLevel: String(item.class ?? item.classId ?? selectedClass ?? ''),
          board: item.board || targetQueryBoard,
          price: item.price ?? 0,
          quarterlyDiscount: item.quarterlyDiscount ?? 10,
          yearlyDiscount: item.yearlyDiscount ?? 20,
          unlocked: Boolean(item.unlocked),
          rawItem: item,
        }));
        setSubjects(formattedSubjects);
      } else {
        setSubjects([]);
      }
    } catch (err) {
      console.error('Error fetching subjects from backend:', err);
      setError(err.message || 'Failed to fetch syllabus data');
      setSubjects([]);
    } finally {
      setLoading(false);
    }
  }, [selectedBoard, selectedStateBoard, selectedClass]);

  const fetchPlans = useCallback(async () => {
    setPlansLoading(true);
    try {
      const res = await subscriptionService.getPlans();
      setPlans(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Could not fetch subscription plans:', err);
      setPlans([]);
    } finally {
      setPlansLoading(false);
    }
  }, []);

  const fetchSubjectPricing = useCallback(async () => {
    try {
      const res = await subscriptionService.getSubjectPricing();
      if (res.data) {
        setSubjectPricing(res.data);
        setCycleSettings({
          quarterlyDiscount: res.data.quarterlyDiscount ?? 10,
          yearlyDiscount: res.data.yearlyDiscount ?? 20,
        });
      }
    } catch (err) {
      console.warn('Could not fetch subject pricing or cycles from backend:', err);
    }
  }, []);

  useEffect(() => {
    fetchSubjects();
  }, [fetchSubjects, activeSubscriptions.length]);

  useEffect(() => {
    fetchPlans();
    fetchSubjectPricing();
  }, [fetchPlans, fetchSubjectPricing]);

  const updatePricingByAdmin = useCallback(async (newPricing) => {
    setSubjectPricing(newPricing);
    try {
      await subscriptionService.updateSubjectPricing(newPricing);
    } catch (e) {
      console.warn('Could not sync pricing to backend:', e.message);
    }
  }, []);

  const selectPlan = useCallback((planId) => {
    setSelectedPlanId(planId);
  }, []);

  // Derive legacy status string cleanly from DB-backed active subscriptions.
  const userSubscriptionStatus = useMemo(() => {
    if (isAdmin || activeSubscriptions.length > 0 || entitlements.hasActiveSubscription) return 'ACTIVE';
    if (subscriptionLoading) return 'LOADING';
    return 'NONE';
  }, [isAdmin, activeSubscriptions.length, entitlements.hasActiveSubscription, subscriptionLoading]);

  const isSubjectUnlocked = useCallback((subjectOrId) => {
    if (isAdmin) return true;
    if (!subjectOrId) return false;
    const subjObj = typeof subjectOrId === 'object'
      ? subjectOrId
      : subjects.find((s) => String(s.id) === String(subjectOrId) || String(s._id) === String(subjectOrId));

    if (subjObj?.unlocked === true) return true;
    if (activeSubscriptions.length === 0) return false;

    const targetInfo = subjObj || { id: subjectOrId };
    return activeSubscriptions.some((sub) => subCoversSubject(sub, targetInfo));
  }, [isAdmin, activeSubscriptions, subjects]);

  const subjectsWithAccess = useMemo(() => {
    return subjects.map((s) => ({
      ...s,
      unlocked: isAdmin || s.unlocked || activeSubscriptions.some((sub) => subCoversSubject(sub, s)),
    }));
  }, [subjects, isAdmin, activeSubscriptions]);

  const startOrderCheckout = useCallback(async (orderPayload, displayPlanName, onCompleted) => {
    if (!token || !user?._id) {
      setPaymentMessageType('error');
      setPaymentMessage('Please log in to your account before making a payment.');
      if (onCompleted) onCompleted(false);
      return;
    }

    setPaymentProcessing(true);
    setPaymentMessage('');
    setPaymentMessageType(null);

    try {
      const orderRes = await subscriptionService.createOrder(orderPayload);
      const data = orderRes.data;

      if (data?.freeActivated) {
        applySubscriptionPayload(data);
        setPaymentMessageType('success');
        setPaymentMessage(`Plan activated! ${data.subscription?.planName || displayPlanName} is now active on your account.`);
        await fetchSubjects();
        await fetchPlans();
        setPaymentProcessing(false);
        if (onCompleted) onCompleted(true);
        return;
      }

      await openRazorpayCheckout({
        orderId: data.orderId,
        keyId: data.keyId,
        currency: data.currency || 'INR',
        planName: data.planName || displayPlanName,
        amount: data.amount,
        amountPaise: data.amountPaise,
        studentName: user?.name || 'Student',
        studentEmail: user?.email || '',
        studentContact: user?.phone || '',
        mockMode: Boolean(data.mockMode),
        onSuccess: async (res) => {
          try {
            const verifyRes = await subscriptionService.verifyPayment({
              razorpay_order_id: res.razorpay_order_id,
              razorpay_payment_id: res.razorpay_payment_id,
              razorpay_signature: res.razorpay_signature,
            });
            applySubscriptionPayload(verifyRes.data);
            setPaymentMessageType('success');
            setPaymentMessage(
              `Payment Verified & Saved! ₹${data.amount} paid via Razorpay (ID: ${res.razorpay_payment_id}). Your subjects are now permanently unlocked for your account.`
            );
            await fetchSubjects();
            await fetchPlans();
            if (onCompleted) onCompleted(true);
          } catch (verifyErr) {
            setPaymentMessageType('error');
            setPaymentMessage(
              verifyErr?.response?.data?.message || 'Payment verification failed on the server. Existing active plans remain unchanged.'
            );
            if (onCompleted) onCompleted(false);
          } finally {
            setPaymentProcessing(false);
          }
        },
        onFailure: async (err) => {
          try {
            await subscriptionService.cancelOrder(data.orderId, err?.reason || 'Canceled by user');
          } catch {
            // Non-blocking audit log update; existing active plans are never touched.
          }
          setPaymentMessageType('error');
          setPaymentMessage(
            `Payment canceled or failed (${err?.reason || 'Transaction Declined'}). ${
              activeSubscriptions.length > 0 ? 'Your existing active plans remain unlocked.' : 'No subjects were unlocked.'
            }`
          );
          setPaymentProcessing(false);
          if (onCompleted) onCompleted(false);
        },
      });
    } catch (err) {
      setPaymentMessageType('error');
      setPaymentMessage(err?.response?.data?.message || err?.message || 'Could not start payment checkout.');
      setPaymentProcessing(false);
      if (onCompleted) onCompleted(false);
    }
  }, [token, user, applySubscriptionPayload, fetchSubjects, fetchPlans, activeSubscriptions.length]);

  const initiateRazorpayPayment = useCallback((plan, onCompleted) => {
    if (!plan) return;
    const planId = plan._id || plan.id;
    startOrderCheckout({ planId }, plan.name || 'Subscription Plan', onCompleted);
  }, [startOrderCheckout]);

  const createCustomPlan = useCallback((selectedSubjectNames, duration = 'Monthly', onCompleted) => {
    if (!selectedSubjectNames || selectedSubjectNames.length === 0) return;
    const targetQueryBoard = selectedBoard === 'state' ? selectedStateBoard : selectedBoard;
    const subjectIds = selectedSubjectNames
      .map((name) => subjects.find((s) => (s.name || s.subjectName) === name)?.id)
      .filter(Boolean);

    startOrderCheckout(
      {
        isCustom: true,
        selectedSubjects: selectedSubjectNames,
        subjectIds,
        board: targetQueryBoard,
        classId: selectedClass,
        duration,
      },
      `Custom Bundle (${selectedSubjectNames.length} Subjects)`,
      onCompleted
    );
  }, [selectedBoard, selectedStateBoard, selectedClass, subjects, startOrderCheckout]);

  const currentPlan = useMemo(() => {
    if (!selectedPlanId) return plans[0] || null;
    return plans.find((p) => String(p._id || p.id) === String(selectedPlanId)) || plans[0] || null;
  }, [plans, selectedPlanId]);

  return (
    <SyllabusContext.Provider value={{
      selectedBoard,
      setSelectedBoard,
      selectedStateBoard,
      setSelectedStateBoard,
      selectedClass,
      setSelectedClass,
      subjects: subjectsWithAccess,
      allSubjects: subjectsWithAccess,
      plans,
      plansLoading,
      selectedPlanId,
      currentPlan,
      subjectPricing,
      cycleSettings,
      activeSubscriptions,
      subscriptionHistory,
      entitlements,
      subscriptionLoading,
      paymentProcessing,
      userSubscriptionStatus,
      paymentMessage,
      paymentMessageType,
      isSubjectUnlocked,
      updatePricingByAdmin,
      selectPlan,
      createCustomPlan,
      initiateRazorpayPayment,
      loading,
      error,
      refreshSubjects: fetchSubjects,
      refreshPlans: fetchPlans,
      refreshSubscriptions: fetchMySubscriptions,
    }}>
      {children}
    </SyllabusContext.Provider>
  );
};
