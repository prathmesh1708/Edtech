import { useCallback, useState } from 'react';
import { useSyllabusState } from '../models/context/SyllabusContext';
import syllabusService from '../models/services/syllabusService';

const useSyllabusController = () => {
  const {
    selectedBoard,
    setSelectedBoard,
    selectedStateBoard,
    setSelectedStateBoard,
    selectedClass,
    setSelectedClass,
    subjects,
    allSubjects,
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
    loading: stateLoading,
    refreshSubjects,
    refreshPlans,
    refreshSubscriptions,
  } = useSyllabusState();

  const [currentSubject, setCurrentSubject] = useState(null);
  const [chapters, setChapters] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [loading, setLoading] = useState(false);
  const [chapterError, setChapterError] = useState(null);
  const [subscriptionRequired, setSubscriptionRequired] = useState(false);

  const selectBoard = useCallback((board) => {
    setSelectedBoard(board);
  }, [setSelectedBoard]);

  const selectStateBoard = useCallback((stateBoard) => {
    setSelectedStateBoard(stateBoard);
  }, [setSelectedStateBoard]);

  const selectClass = useCallback((cls) => {
    setSelectedClass(cls);
  }, [setSelectedClass]);

  const fetchChapters = useCallback(async (subjectId) => {
    if (!subjectId) return;
    setLoading(true);
    setChapterError(null);
    setSubscriptionRequired(false);
    try {
      const res = await syllabusService.getSyllabusById(subjectId);
      if (res.data) {
        const item = res.data;
        const localSubj = (allSubjects || subjects).find(
          (s) => s.id === subjectId || s._id === subjectId || s.name?.toLowerCase() === subjectId?.toLowerCase()
        );
        const sName = item.subjectName || localSubj?.name || 'Subject';
        setCurrentSubject({
          id: item._id || subjectId,
          name: sName,
          code: item.subjectCode || localSubj?.code || 'SUB-101',
          board: item.board || localSubj?.board,
          class: item.class || localSubj?.classLevel,
          classLevel: String(item.class ?? localSubj?.classLevel ?? ''),
          description: item.description || localSubj?.description || '',
          color: item.color || localSubj?.color || '#4F6EF7',
          icon: item.icon || localSubj?.icon || 'BookOpen',
          price: item.price ?? localSubj?.price ?? 0,
          unlocked: Boolean(item.unlocked),
          rawItem: item,
        });
        setMaterials(Array.isArray(item.materials) ? item.materials : []);

        const fetchedChapters = (item.chapters || []).map((ch, i) => ({
          id: ch._id || `ch-${i + 1}`,
          title: ch.title,
          description: ch.description || '',
          progress: ch.progress || 0,
          topics: ch.topics || [],
          resources: ch.resources || [],
        }));

        setChapters(fetchedChapters);
      }
    } catch (error) {
      console.error('Error fetching chapters for subject:', error);
      setCurrentSubject(null);
      setChapters([]);
      setMaterials([]);
      if (error?.response?.status === 403 && error?.response?.data?.code === 'SUBSCRIPTION_REQUIRED') {
        setSubscriptionRequired(true);
        setChapterError(error.response.data.message || 'An active subscription is required to access this subject.');
      } else {
        setChapterError(
          error?.response?.status === 404
            ? 'This syllabus is not available yet for your board and class.'
            : 'Could not load chapters. Please retry.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, [subjects, allSubjects]);

  return {
    selectedBoard,
    selectedStateBoard,
    setSelectedStateBoard,
    selectedClass,
    subjects,
    allSubjects,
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
    subscriptionRequired,
    updatePricingByAdmin,
    selectPlan,
    createCustomPlan,
    initiateRazorpayPayment,
    loading: loading || stateLoading,
    currentSubject,
    chapters,
    materials,
    selectBoard,
    selectStateBoard,
    selectClass,
    fetchChapters,
    chapterError,
    refreshSubjects,
    refreshPlans,
    refreshSubscriptions,
  };
};

export default useSyllabusController;
