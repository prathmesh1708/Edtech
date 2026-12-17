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
  perSubjectYearly: 3999
};

const DEFAULT_CYCLE_SETTINGS = {
  quarterlyDiscount: 10,
  yearlyDiscount: 20
};

export const SyllabusProvider = ({ children }) => {
  const { user } = useAuth();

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
  const [selectedPlanId, setSelectedPlanId] = useState(() => {
    return localStorage.getItem('selected_subscription_plan_id') || 'PLAN001';
  });

  // User Payment and Subscription State
  const [userSubscriptionStatus, setUserSubscriptionStatus] = useState(() => {
    return localStorage.getItem('user_payment_status') || 'ACTIVE'; // default ACTIVE for smooth preview
  });
  const [paymentMessage, setPaymentMessage] = useState('');

  // Subject Pricing rates (managed by Admin)
  const [subjectPricing, setSubjectPricing] = useState(() => {
    const saved = localStorage.getItem('admin_subject_pricing');
    return saved ? JSON.parse(saved) : DEFAULT_PRICING;
  });

  // Billing Cycle Discount Rules (managed by Admin)
  const [cycleSettings, setCycleSettings] = useState(() => {
    const saved = localStorage.getItem('admin_billing_cycle_settings');
    return saved ? JSON.parse(saved) : DEFAULT_CYCLE_SETTINGS;
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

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
        const formattedSubjects = subjectList.map(item => ({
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
          rawItem: item
        }));
        setSubjects(formattedSubjects);
      } else {
        const nc = String(selectedClass).replace(/\D+/g, '');
        const isMP = targetQueryBoard === 'state-mp' || targetQueryBoard === 'mp';
        const isUP = targetQueryBoard === 'state-up' || targetQueryBoard === 'up';

        let defaultFallbackSubjects = [];
        if (isMP) {
          defaultFallbackSubjects = [
            { id: `default-mp-math-${nc}`, name: 'Mathematics (MPBSE Ganit)', code: `MP-MATH-${nc}`, color: '#4F6EF7', icon: 'Calculator', chapters: [], chapterCount: 4, classLevel: nc, description: 'MP Board Mathematics' },
            { id: `default-mp-sci-${nc}`, name: 'Science (MPBSE Vigyan)', code: `MP-SCI-${nc}`, color: '#22C55E', icon: 'FlaskConical', chapters: [], chapterCount: 3, classLevel: nc, description: 'MP Board Science' },
            { id: `default-mp-sst-${nc}`, name: 'Social Science (MPBSE Samajik Vigyan)', code: `MP-SST-${nc}`, color: '#F59E0B', icon: 'Globe', chapters: [], chapterCount: 3, classLevel: nc, description: 'MP Board Social Science' },
            { id: `default-mp-hin-${nc}`, name: 'Hindi (MPBSE Hindi Vishesh)', code: `MP-HIN-${nc}`, color: '#8B5CF6', icon: 'BookOpen', chapters: [], chapterCount: 2, classLevel: nc, description: 'MP Board Hindi Special' },
            { id: `default-mp-eng-${nc}`, name: 'English (MPBSE English General)', code: `MP-ENG-${nc}`, color: '#EC4899', icon: 'BookOpen', chapters: [], chapterCount: 2, classLevel: nc, description: 'MP Board English General' }
          ];
        } else if (isUP) {
          defaultFallbackSubjects = [
            { id: `default-up-math-${nc}`, name: 'Mathematics (UPMSP Ganit)', code: `UP-MATH-${nc}`, color: '#4F6EF7', icon: 'Calculator', chapters: [], chapterCount: 4, classLevel: nc, description: 'UP Board Mathematics' },
            { id: `default-up-sci-${nc}`, name: 'Science (UPMSP Vigyan)', code: `UP-SCI-${nc}`, color: '#22C55E', icon: 'FlaskConical', chapters: [], chapterCount: 3, classLevel: nc, description: 'UP Board Science' },
            { id: `default-up-sst-${nc}`, name: 'Social Science (UPMSP Samajik Vigyan)', code: `UP-SST-${nc}`, color: '#F59E0B', icon: 'Globe', chapters: [], chapterCount: 3, classLevel: nc, description: 'UP Board Social Science' },
            { id: `default-up-hin-${nc}`, name: 'Hindi (UPMSP Hindi)', code: `UP-HIN-${nc}`, color: '#8B5CF6', icon: 'BookOpen', chapters: [], chapterCount: 2, classLevel: nc, description: 'UP Board Hindi' },
            { id: `default-up-eng-${nc}`, name: 'English (UPMSP English)', code: `UP-ENG-${nc}`, color: '#EC4899', icon: 'BookOpen', chapters: [], chapterCount: 2, classLevel: nc, description: 'UP Board English' }
          ];
        } else {
          defaultFallbackSubjects = [
            { id: `default-math-${nc}`, name: 'Mathematics', code: `MATH-${nc}`, color: '#4F6EF7', icon: 'Calculator', chapters: [], chapterCount: 4, classLevel: nc, description: 'Mathematics Core' },
            { id: `default-sci-${nc}`, name: 'Science', code: `SCI-${nc}`, color: '#22C55E', icon: 'FlaskConical', chapters: [], chapterCount: 3, classLevel: nc, description: 'Physics, Chemistry & Biology' },
            { id: `default-eng-${nc}`, name: 'English', code: `ENG-${nc}`, color: '#EC4899', icon: 'BookOpen', chapters: [], chapterCount: 2, classLevel: nc, description: 'English Grammar & Literature' },
            { id: `default-sst-${nc}`, name: 'Social Science', code: `SST-${nc}`, color: '#F59E0B', icon: 'Globe', chapters: [], chapterCount: 3, classLevel: nc, description: 'History & Geography' },
            { id: `default-hin-${nc}`, name: 'Hindi', code: `HIN-${nc}`, color: '#8B5CF6', icon: 'BookOpen', chapters: [], chapterCount: 2, classLevel: nc, description: 'Hindi Vyakaran' }
          ];
        }
        setSubjects(defaultFallbackSubjects);
      }
    } catch (err) {
      console.error('Error fetching subjects from backend:', err);
      setError(err.message || 'Failed to fetch syllabus data');
      const nc = String(selectedClass).replace(/\D+/g, '');
      const defaultFallbackSubjects = [
        { id: `default-math-${nc}`, name: 'Mathematics', code: `MATH-${nc}`, color: '#4F6EF7', icon: 'Calculator', chapters: [], chapterCount: 4, classLevel: nc, description: 'Mathematics Core' },
        { id: `default-sci-${nc}`, name: 'Science', code: `SCI-${nc}`, color: '#22C55E', icon: 'FlaskConical', chapters: [], chapterCount: 3, classLevel: nc, description: 'Physics, Chemistry & Biology' },
        { id: `default-eng-${nc}`, name: 'English', code: `ENG-${nc}`, color: '#EC4899', icon: 'BookOpen', chapters: [], chapterCount: 2, classLevel: nc, description: 'English Grammar & Literature' },
        { id: `default-sst-${nc}`, name: 'Social Science', code: `SST-${nc}`, color: '#F59E0B', icon: 'Globe', chapters: [], chapterCount: 3, classLevel: nc, description: 'History & Geography' },
        { id: `default-hin-${nc}`, name: 'Hindi', code: `HIN-${nc}`, color: '#8B5CF6', icon: 'BookOpen', chapters: [], chapterCount: 2, classLevel: nc, description: 'Hindi Vyakaran' }
      ];
      setSubjects(defaultFallbackSubjects);
    } finally {
      setLoading(false);
    }
  }, [selectedBoard, selectedStateBoard, selectedClass]);

  const fetchPlans = useCallback(async () => {
    setPlansLoading(true);
    try {
      const res = await subscriptionService.getPlans();
      const backendPlans = Array.isArray(res.data) ? res.data : [];
      const localRaw = localStorage.getItem('admin_subscription_plans');
      const localPlans = localRaw ? JSON.parse(localRaw) : [];
      const customPlans = Array.isArray(localPlans) ? localPlans.filter((p) => p.isCustom) : [];
      setPlans([...customPlans, ...backendPlans]);
    } catch (err) {
      console.error('Could not fetch subscription plans:', err);
      const localAdminPlans = localStorage.getItem('admin_subscription_plans');
      if (localAdminPlans) {
        setPlans(JSON.parse(localAdminPlans));
      } else {
        setPlans([]);
      }
    } finally {
      setPlansLoading(false);
    }
  }, []);

  const fetchSubjectPricing = useCallback(async () => {
    try {
      const res = await subscriptionService.getSubjectPricing();
      if (res.data) {
        setSubjectPricing(res.data);
        if (res.data.quarterlyDiscount !== undefined || res.data.yearlyDiscount !== undefined) {
          setCycleSettings({
            quarterlyDiscount: res.data.quarterlyDiscount ?? 10,
            yearlyDiscount: res.data.yearlyDiscount ?? 20,
          });
        }
        return;
      }
    } catch (err) {
      console.warn('Could not fetch subject pricing or cycles from backend:', err);
    }
    try {
      const saved = localStorage.getItem('admin_subject_pricing');
      if (saved) setSubjectPricing(JSON.parse(saved));
      const savedCycles = localStorage.getItem('admin_billing_cycle_settings');
      if (savedCycles) setCycleSettings(JSON.parse(savedCycles));
    } catch (err) {
      console.warn('Could not read local pricing fallback:', err);
    }
  }, []);

  useEffect(() => {
    fetchSubjects();
    fetchPlans();
    fetchSubjectPricing();
  }, [fetchSubjects, fetchPlans, fetchSubjectPricing]);

  const updatePricingByAdmin = useCallback((newPricing) => {
    setSubjectPricing(newPricing);
    localStorage.setItem('admin_subject_pricing', JSON.stringify(newPricing));
    try {
      subscriptionService.updateSubjectPricing(newPricing);
    } catch (e) {
      console.warn('Could not sync pricing to backend:', e.message);
    }
  }, []);

  const selectPlan = useCallback((planId) => {
    setSelectedPlanId(planId);
    localStorage.setItem('selected_subscription_plan_id', planId);
  }, []);

  const logAdminTransaction = useCallback((plan, status) => {
    const today = new Date().toISOString().split('T')[0];
    const expiryDateObj = new Date();
    expiryDateObj.setDate(expiryDateObj.getDate() + 30);
    const expiry = expiryDateObj.toISOString().split('T')[0];

    const newSubRecord = {
      id: `SUB${Math.floor(1000 + Math.random() * 9000)}`,
      studentName: user?.name || 'Mohit Admin (Student)',
      planName: plan.name || 'Custom Subject Plan',
      targetClass: plan.targetClass || `Class ${selectedClass}`,
      targetSubject: plan.targetSubject || 'All Subjects',
      purchaseDate: today,
      expiryDate: status === 'Active' ? expiry : today,
      price: plan.price || 499,
      status: status
    };

    const savedSubs = localStorage.getItem('admin_subscriptions_list');
    const existingList = savedSubs ? JSON.parse(savedSubs) : [];
    const updatedList = [newSubRecord, ...existingList];
    localStorage.setItem('admin_subscriptions_list', JSON.stringify(updatedList));

    window.dispatchEvent(new Event('admin_subscription_updated'));
  }, [user?.name, selectedClass]);

  const initiateRazorpayPayment = useCallback((plan, onCompleted) => {
    openRazorpayCheckout({
      planName: plan.name,
      amount: plan.price || 499,
      studentName: user?.name || 'Mohit Student',
      studentEmail: user?.email || 'mohit@gmail.com',
      onSuccess: (res) => {
        const planId = plan._id || plan.id;
        setSelectedPlanId(planId);
        localStorage.setItem('selected_subscription_plan_id', planId);
        setUserSubscriptionStatus('ACTIVE');
        localStorage.setItem('user_payment_status', 'ACTIVE');
        setPaymentMessage(`Payment Successful! ₹${res.amount} paid via Razorpay (ID: ${res.paymentId}). Your subscription is active and selected subjects are unlocked.`);
        logAdminTransaction(plan, 'Active');
        if (onCompleted) onCompleted(true);
      },
      onFailure: (err) => {
        setUserSubscriptionStatus('FAILED');
        localStorage.setItem('user_payment_status', 'FAILED');
        setPaymentMessage(`Payment Failed / Canceled via Razorpay (${err.reason || 'Transaction Declined'}). No subjects unlocked.`);
        logAdminTransaction(plan, 'Canceled');
        if (onCompleted) onCompleted(false);
      }
    });
  }, [user?.name, user?.email, logAdminTransaction]);

  // Create & activate custom subject-wise subscription plan with Admin Billing Cycle Rules (%)
  const createCustomPlan = useCallback((selectedSubjectNames, duration = 'Monthly') => {
    if (!selectedSubjectNames || selectedSubjectNames.length === 0) return;

    const savedCycles = localStorage.getItem('admin_billing_cycle_settings');
    const cycles = savedCycles ? JSON.parse(savedCycles) : DEFAULT_CYCLE_SETTINGS;
    const savedPricing = localStorage.getItem('admin_subject_pricing');
    const pricing = savedPricing ? JSON.parse(savedPricing) : DEFAULT_PRICING;

    const baseRate = pricing.perSubjectMonthly || 499;
    const count = selectedSubjectNames.length;
    const monthlySubtotal = selectedSubjectNames.reduce((sum, sName) => {
      const subj = subjects.find((item) => (item.name || item.subjectName) === sName);
      const p = Number(subj?.price);
      return sum + (p > 0 ? p : baseRate);
    }, 0);

    let totalPrice = 0;
    if (duration === 'Yearly') {
      const gross = monthlySubtotal * 12;
      const discount = gross * ((cycles.yearlyDiscount || 20) / 100);
      totalPrice = Math.round(gross - discount);
    } else if (duration === 'Quarterly') {
      const gross = monthlySubtotal * 3;
      const discount = gross * ((cycles.quarterlyDiscount || 10) / 100);
      totalPrice = Math.round(gross - discount);
    } else {
      totalPrice = monthlySubtotal;
    }

    const planId = `PLAN-CUSTOM-${Date.now()}`;
    const subjectListStr = selectedSubjectNames.join(', ');

    const newCustomPlan = {
      id: planId,
      _id: planId,
      name: `Custom Bundle (${count} ${count === 1 ? 'Subject' : 'Subjects'})`,
      targetClass: `Class ${selectedClass}`,
      targetSubject: subjectListStr,
      price: totalPrice,
      duration: duration,
      features: `Custom access to ${subjectListStr}, Complete Notes, Practice Papers`,
      status: 'Active',
      subscribers: 1,
      isCustom: true,
      selectedSubjectList: selectedSubjectNames
    };

    setPlans(prev => [newCustomPlan, ...prev.filter(p => !p.isCustom)]);
    const updatedPlans = [newCustomPlan, ...plans.filter(p => !p.isCustom)];
    localStorage.setItem('admin_subscription_plans', JSON.stringify(updatedPlans));

    initiateRazorpayPayment(newCustomPlan);
  }, [selectedClass, plans, subjects, initiateRazorpayPayment]);

  // Filter subjects based on selected subscription plan AND payment status
  const filteredSubjects = useMemo(() => {
    if (userSubscriptionStatus === 'FAILED') {
      return [];
    }

    const activePlan = plans.find(p => (p._id || p.id) === selectedPlanId) || plans[0];
    if (!activePlan) return subjects;

    const targetSubj = activePlan.targetSubject || 'All Subjects';

    if (targetSubj === 'All Subjects' || targetSubj.toLowerCase().includes('all subjects') || targetSubj.toLowerCase().includes('all classes')) {
      return subjects;
    }

    // Build normalized allowed target list from selectedSubjectList array or targetSubject string
    const rawAllowed = activePlan.selectedSubjectList || targetSubj.split(',').map(s => s.trim());
    const allowedList = rawAllowed.map(s => String(s).trim().toLowerCase());

    return subjects.filter(s => {
      const sName = (s.name || s.subjectName || '').toLowerCase();
      const sCode = (s.code || s.subjectCode || '').toLowerCase();
      const sRawName = (s.rawItem?.subjectName || '').toLowerCase();

      return allowedList.some(target => {
        if (!target) return false;
        const t = target.toLowerCase();

        // Exact match or substring match
        if (sName.includes(t) || t.includes(sName)) return true;
        if (sRawName && (sRawName.includes(t) || t.includes(sRawName))) return true;
        if (sCode && (sCode.includes(t) || t.includes(sCode))) return true;

        // Strip parenthetical codes e.g. "Maths (5585)" -> "maths"
        const cleanName = sName.replace(/\(.*\)/, '').trim();
        const cleanTarget = t.replace(/\(.*\)/, '').trim();
        if (cleanName.includes(cleanTarget) || cleanTarget.includes(cleanName)) return true;

        // Common subject prefix alias matching
        const tStem = cleanTarget.slice(0, 4);
        const sStem = cleanName.slice(0, 4);
        if (tStem.length >= 3 && sStem.length >= 3 && tStem === sStem) return true;

        return false;
      });
    });
  }, [subjects, plans, selectedPlanId, userSubscriptionStatus]);

  const currentPlan = useMemo(() => {
    return plans.find(p => (p._id || p.id) === selectedPlanId) || plans[0];
  }, [plans, selectedPlanId]);

  return (
    <SyllabusContext.Provider value={{
      selectedBoard,
      setSelectedBoard,
      selectedStateBoard,
      setSelectedStateBoard,
      selectedClass,
      setSelectedClass,
      subjects: filteredSubjects,
      allSubjects: subjects,
      plans,
      plansLoading,
      selectedPlanId,
      currentPlan,
      subjectPricing,
      cycleSettings,
      userSubscriptionStatus,
      paymentMessage,
      updatePricingByAdmin,
      selectPlan,
      createCustomPlan,
      initiateRazorpayPayment,
      loading,
      error,
      refreshSubjects: fetchSubjects,
      refreshPlans: fetchPlans
    }}>
      {children}
    </SyllabusContext.Provider>
  );
};
