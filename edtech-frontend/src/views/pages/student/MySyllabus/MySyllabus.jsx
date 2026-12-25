import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  ShieldCheck,
  Zap,
  CheckSquare,
  Square,
  CreditCard,
  Lock,
  XCircle,
  Calendar,
} from 'lucide-react';
import { BOARDS, CLASSES, STATE_BOARDS, resolveBoardInfo } from '../../../../config/constants';
import { ROUTES, generateRoute } from '../../../../config/routes';
import useSyllabusController from '../../../../controllers/useSyllabusController';
import Badge from '../../../components/common/Badge/Badge';
import Button from '../../../components/common/Button/Button';
import CustomSelect from '../../../components/common/CustomSelect/CustomSelect';
import styles from './MySyllabus.module.css';

const formatExpiryDate = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const MySyllabus = () => {
  const navigate = useNavigate();
  const {
    subjects,
    allSubjects,
    plans,
    plansLoading,
    loading,
    selectedBoard,
    selectedStateBoard,
    selectedClass,
    activeSubscriptions,
    subscriptionLoading,
    paymentProcessing,
    paymentMessage,
    paymentMessageType,
    isSubjectUnlocked,
    subjectPricing,
    cycleSettings,
    selectBoard,
    selectStateBoard,
    selectClass,
    createCustomPlan,
    initiateRazorpayPayment,
    refreshSubjects,
    refreshSubscriptions,
  } = useSyllabusController();

  const [customSelectedSubjects, setCustomSelectedSubjects] = useState([]);
  const [customDuration, setCustomDuration] = useState('Monthly');
  const [subjectDropdownOpen, setSubjectDropdownOpen] = useState(false);
  const [isBuilderExpanded, setIsBuilderExpanded] = useState(false);

  const handleSubjectToggle = (subjName) => {
    setIsBuilderExpanded(true);
    setCustomSelectedSubjects((prev) =>
      prev.includes(subjName) ? prev.filter((s) => s !== subjName) : [...prev, subjName]
    );
  };

  const handleSelectAllSubjects = () => {
    setIsBuilderExpanded(true);
    const allNames = (allSubjects || subjects || []).map((s) => s.name || s.subjectName);
    setCustomSelectedSubjects(allNames);
  };

  const handleSubjectDropdownSelect = (e) => {
    const val = e.target.value;
    if (!val) return;
    setIsBuilderExpanded(true);
    if (val === 'ALL') {
      handleSelectAllSubjects();
    } else if (!customSelectedSubjects.includes(val)) {
      setCustomSelectedSubjects((prev) => [...prev, val]);
    }
  };

  const handleSubjectRemove = (subjName) => {
    setCustomSelectedSubjects((prev) => prev.filter((s) => s !== subjName));
  };

  const baseMonthlyPrice = subjectPricing?.perSubjectMonthly || 499;
  const qDiscount = cycleSettings?.quarterlyDiscount || 10;
  const yDiscount = cycleSettings?.yearlyDiscount || 20;

  const availableSubjectList = allSubjects && allSubjects.length > 0 ? allSubjects : subjects;
  const monthlySubtotal = (customSelectedSubjects || []).reduce((sum, sName) => {
    const subj = availableSubjectList.find((item) => (item.name || item.subjectName) === sName);
    const p = Number(subj?.price);
    return sum + (p > 0 ? p : baseMonthlyPrice);
  }, 0);

  let grossPrice = 0;
  let calculatedTotalPrice = 0;
  let savingsAmount = 0;
  let activeDiscountLabel = '';

  if (customDuration === 'Yearly') {
    grossPrice = monthlySubtotal * 12;
    const discAmount = grossPrice * (yDiscount / 100);
    calculatedTotalPrice = Math.round(grossPrice - discAmount);
    savingsAmount = Math.round(discAmount);
    activeDiscountLabel = `${yDiscount}% Admin Yearly Discount`;
  } else if (customDuration === 'Quarterly') {
    grossPrice = monthlySubtotal * 3;
    const discAmount = grossPrice * (qDiscount / 100);
    calculatedTotalPrice = Math.round(grossPrice - discAmount);
    savingsAmount = Math.round(discAmount);
    activeDiscountLabel = `${qDiscount}% Admin Quarterly Discount`;
  } else {
    grossPrice = monthlySubtotal;
    calculatedTotalPrice = grossPrice;
    savingsAmount = 0;
    activeDiscountLabel = 'Standard Monthly Rate';
  }

  const handleActivateCustomPlan = () => {
    if (customSelectedSubjects.length === 0 || paymentProcessing) return;
    createCustomPlan(customSelectedSubjects, customDuration);
  };

  const handleSubjectClick = (subj) => {
    const unlocked = isSubjectUnlocked(subj);
    if (!unlocked) {
      const plansSection = document.getElementById('subscription-plans-section');
      if (plansSection) {
        plansSection.scrollIntoView({ behavior: 'smooth' });
      }
      return;
    }
    navigate(generateRoute(ROUTES.SUBJECT_DETAIL, { subjectId: subj.id || subj._id }));
  };

  const handleRefreshAll = () => {
    refreshSubjects();
    refreshSubscriptions();
  };

  const selectedBoardObj = selectedBoard === 'state'
    ? resolveBoardInfo(selectedStateBoard)
    : (BOARDS.find((b) => b.id === selectedBoard) || { name: selectedBoard?.toUpperCase() });
  const selectedClassObj = CLASSES.find((c) => String(c.id) === String(selectedClass))
    || { name: selectedClass ? `Class ${selectedClass}` : 'No class selected' };

  const unlockedCount = subjects.filter((s) => isSubjectUnlocked(s)).length;

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.headerTop}>
          <div>
            <h2 className={styles.headerTitle}>Syllabus & Subscription Hub</h2>
            <p className={styles.headerSubtitle}>
              {selectedClass
                ? <>Showing <strong>{selectedBoardObj.name}</strong> · <strong>{selectedClassObj.name}</strong>. Your active subscriptions stay linked to your account across every login and device.</>
                : <>Select your <strong>class</strong> below to load your syllabus.</>}
            </p>
          </div>
          <button onClick={handleRefreshAll} className={styles.refreshButton}>
            <RefreshCw size={14} className={loading || subscriptionLoading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        <div className={styles.filterRow}>
          <div className={styles.filterGroup}>
            <CustomSelect label="BOARD" value={selectedBoard} options={BOARDS} onChange={(val) => selectBoard(val)} />
          </div>
          <div className={styles.filterGroup}>
            <CustomSelect label="CLASS" value={selectedClass} options={CLASSES.map((c) => ({ id: String(c.id), name: c.name }))} onChange={(val) => selectClass(val)} />
          </div>
          {selectedBoard === 'state' && (
            <div className={`${styles.filterGroup} ${styles.filterGroupStateBoard}`}>
              <CustomSelect label="STATE BOARD" value={selectedStateBoard} options={STATE_BOARDS} searchable={true} placeholder="Select State Board" onChange={(val) => selectStateBoard(val)} />
            </div>
          )}
        </div>
      </div>

      {paymentMessage && (
        <div className={`${styles.paymentBanner} ${paymentMessageType === 'success' ? styles.paymentBannerSuccess : styles.paymentBannerError}`}>
          {paymentMessageType === 'success' ? (
            <CheckCircle2 size={24} color="#16A34A" style={{ flexShrink: 0 }} />
          ) : (
            <XCircle size={24} color="#DC2626" style={{ flexShrink: 0 }} />
          )}
          <div style={{ flex: 1 }}>
            <h4 className={styles.paymentBannerTitle} style={{ color: paymentMessageType === 'success' ? '#14532D' : '#7F1D1D' }}>
              {paymentMessageType === 'success' ? 'Razorpay Payment Verified & Saved' : 'Razorpay Payment Failed / Canceled'}
            </h4>
            <p className={styles.paymentBannerText} style={{ color: paymentMessageType === 'success' ? '#166534' : '#991B1B' }}>
              {paymentMessage}
            </p>
          </div>
        </div>
      )}

      {!subscriptionLoading && activeSubscriptions.length > 0 && (
        <div
          style={{
            background: 'rgba(34, 197, 94, 0.08)',
            border: '1px solid rgba(34, 197, 94, 0.3)',
            borderRadius: 'var(--radius-xl)',
            padding: '16px 20px',
            marginBottom: 'var(--space-6)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', color: '#15803D', fontWeight: 800, fontSize: 'var(--text-sm)' }}>
            <CheckCircle2 size={18} />
            Active Subscriptions on Your Account ({activeSubscriptions.length})
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {activeSubscriptions.map((sub) => (
              <div
                key={sub._id || sub.id}
                style={{
                  background: 'var(--color-surface)',
                  border: '1px solid rgba(34, 197, 94, 0.25)',
                  borderRadius: '10px',
                  padding: '8px 12px',
                  fontSize: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                }}
              >
                <span style={{ fontWeight: 800, color: 'var(--color-text-primary)' }}>{sub.planName}</span>
                <span style={{ color: 'var(--color-text-secondary)' }}>
                  {sub.targetClass || 'All Classes'} · {sub.targetSubject || 'All Subjects'}
                </span>
                <span style={{ color: '#15803D', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Calendar size={11} /> Valid till {formatExpiryDate(sub.expiresAt)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={`${styles.builderCard} ${isBuilderExpanded ? styles.builderCardExpanded : styles.builderCardCollapsed}`}>
        <div
          className={styles.builderTop}
          onClick={() => setIsBuilderExpanded(!isBuilderExpanded)}
          role="button"
          tabIndex={0}
        >
          <div className={styles.builderInfo}>
            <div className={styles.builderBadgeRow}>
              <span className={styles.customBadge}>CUSTOM PLAN BUILDER</span>
              <span className={styles.builderSubText}>₹{baseMonthlyPrice}/mo • {selectedClassObj.name}</span>
            </div>
            <h3 className={styles.builderTitle}>Build Custom Subject Plan</h3>
            {isBuilderExpanded && (
              <p className={styles.builderDesc}>Select specific subjects. Base: <b>₹{baseMonthlyPrice}/mo</b>. Discounts: <b>{qDiscount}% OFF Quarterly</b> & <b>{yDiscount}% OFF Yearly</b>.</p>
            )}
          </div>

          <div className={styles.builderRightSummary}>
            {customSelectedSubjects.length > 0 && (
              <div className={styles.priceMiniPill}>
                <span className={styles.priceNet}>₹{calculatedTotalPrice}</span>
                <span className={styles.priceCount}>({customSelectedSubjects.length} sub)</span>
              </div>
            )}
            <button
              type="button"
              className={styles.builderToggleBtn}
              onClick={(e) => { e.stopPropagation(); setIsBuilderExpanded(!isBuilderExpanded); }}
            >
              {isBuilderExpanded ? (
                <>Collapse <ChevronUp size={14} /></>
              ) : (
                <>{customSelectedSubjects.length > 0 ? 'Edit Plan' : 'Customize'} <ChevronDown size={14} /></>
              )}
            </button>
          </div>
        </div>

        {isBuilderExpanded && (
          <div className={styles.builderBody}>
            <div className={styles.priceBox}>
              <span className={styles.priceBoxLabel}>CALCULATED TOTAL PRICE</span>
              <div className={styles.priceRow}>
                {savingsAmount > 0 && <span className={styles.priceGross}>₹{grossPrice}</span>}
                <span className={styles.priceNet}>₹{calculatedTotalPrice}</span>
              </div>
              {savingsAmount > 0 ? (
                <span className={styles.priceSavings}>SAVE ₹{savingsAmount} ({activeDiscountLabel})</span>
              ) : (
                <span className={styles.priceStandard}>{customSelectedSubjects.length} {customSelectedSubjects.length === 1 ? 'subject' : 'subjects'} (Standard Rate)</span>
              )}
            </div>

            <div className={styles.builderForm}>
              <div className={styles.formField}>
                <label className={styles.fieldLabel}>1. Select Subject:</label>
                <select className={styles.subjectSelect} value="" onChange={handleSubjectDropdownSelect}>
                  <option value="" disabled style={{ background: '#1E1B4B', color: '#FFFFFF' }}>-- Click to Select Subject --</option>
                  <option value="ALL" style={{ background: '#1E1B4B', color: '#86EFAC' }}>Select All Available Subjects ({availableSubjectList.length})</option>
                  {availableSubjectList.map((subj) => {
                    const sName = subj.name || subj.subjectName;
                    return (
                      <option key={subj.id || subj._id || sName} value={sName} style={{ background: '#1E1B4B', color: '#FFFFFF' }}>
                        {sName} ({subj.code || subj.subjectCode || selectedClassObj.name})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className={styles.formField}>
                <label className={styles.fieldLabel}>2. Billing Cycle:</label>
                <div className={styles.billingCycles}>
                  {[
                    { id: 'Monthly', label: 'Monthly', badge: 'Base' },
                    { id: 'Quarterly', label: 'Quarterly', badge: `${qDiscount}% OFF` },
                    { id: 'Yearly', label: 'Yearly', badge: `${yDiscount}% OFF` },
                  ].map((cycle) => (
                    <button
                      key={cycle.id}
                      type="button"
                      onClick={() => setCustomDuration(cycle.id)}
                      className={`${styles.cycleBtn} ${customDuration === cycle.id ? styles.cycleBtnActive : ''}`}
                    >
                      <span>{cycle.label}</span>
                      <span className={styles.cycleBadge}>{cycle.badge}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className={styles.activateBtnWrap}>
                <button
                  type="button"
                  disabled={customSelectedSubjects.length === 0 || paymentProcessing}
                  onClick={handleActivateCustomPlan}
                  className={`${styles.activateBtn} ${customSelectedSubjects.length > 0 && !paymentProcessing ? styles.activateBtnEnabled : styles.activateBtnDisabled}`}
                >
                  <CreditCard size={15} />
                  {paymentProcessing
                    ? 'Processing...'
                    : customSelectedSubjects.length > 0
                      ? `Pay ₹${calculatedTotalPrice} via Razorpay`
                      : 'Select at least 1 subject'}
                </button>
              </div>
            </div>

            <div className={styles.selectedContainer}>
              <div className={styles.selectedHeader}>
                <span className={styles.selectedHeading}>SELECTED SUBJECTS ({customSelectedSubjects.length}):</span>
                <button type="button" onClick={() => setSubjectDropdownOpen(!subjectDropdownOpen)} className={styles.toggleCheckboxBtn}>
                  {subjectDropdownOpen ? 'Hide Checkboxes' : 'Toggle Checkboxes'}
                </button>
              </div>

              <div className={styles.selectedPills}>
                {customSelectedSubjects.length === 0 ? (
                  <span className={styles.emptyPillsText}>No subjects selected yet. Choose subjects from the dropdown above.</span>
                ) : (
                  customSelectedSubjects.map((sName) => (
                    <span key={sName} className={styles.subjectChip}>
                      <CheckCircle2 size={12} color="#86EFAC" />
                      {sName}
                      <span onClick={(e) => { e.stopPropagation(); handleSubjectRemove(sName); }} className={styles.removeChipBtn}>×</span>
                    </span>
                  ))
                )}
              </div>

              {subjectDropdownOpen && (
                <div className={styles.checkboxesGrid}>
                  {availableSubjectList.map((subj) => {
                    const sName = subj.name || subj.subjectName;
                    const checked = customSelectedSubjects.includes(sName);
                    return (
                      <div
                        key={subj.id || subj._id || sName}
                        onClick={() => handleSubjectToggle(sName)}
                        className={`${styles.checkboxCard} ${checked ? styles.checkboxCardActive : ''}`}
                      >
                        {checked ? <CheckSquare size={14} color="#86EFAC" /> : <Square size={14} color="rgba(255, 255, 255, 0.6)" />}
                        <span style={{ color: '#FFFFFF' }}>{sName}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className={styles.builderCollapseRow}>
              <button
                type="button"
                className={styles.builderBottomCollapseBtn}
                onClick={() => setIsBuilderExpanded(false)}
              >
                <ChevronUp size={14} /> Close Custom Plan Builder
              </button>
            </div>
          </div>
        )}
      </div>

      <div id="subscription-plans-section" style={{ marginBottom: 'var(--space-8)' }}>
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>
            <ShieldCheck size={20} color="var(--color-primary)" />
            Preset Subscription Plans
          </h3>
          <span className={styles.sectionSubtitle}>Click to pay & activate plan via Razorpay</span>
        </div>

        {plansLoading && (
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            Loading subscription plans...
          </p>
        )}
        {!plansLoading && (!plans || plans.length === 0) && (
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
            No subscription plans are available right now.
          </p>
        )}

        <div className={styles.planGrid}>
          {!plansLoading && plans && plans.map((plan) => {
            const planId = String(plan._id || plan.id);
            const activeSubForPlan = activeSubscriptions.find((s) => String(s.plan || '') === planId);
            const isPlanActive = Boolean(activeSubForPlan);
            const durationLower = (plan.duration || 'Monthly').toLowerCase();

            return (
              <div
                key={planId}
                className={styles.planCard}
                style={{
                  borderColor: isPlanActive ? 'var(--color-success)' : 'var(--color-border-light)',
                  boxShadow: isPlanActive ? '0 8px 24px rgba(34, 197, 94, 0.16)' : 'var(--shadow-sm)',
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <Badge variant={durationLower.includes('year') ? 'primary' : durationLower.includes('quarter') ? 'warning' : 'neutral'} size="sm">
                      {(plan.duration || 'Monthly').toUpperCase()}
                    </Badge>
                    {isPlanActive && (
                      <Badge variant="success" size="sm" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <CheckCircle2 size={12} /> ACTIVE
                      </Badge>
                    )}
                  </div>

                  <h4 style={{ fontSize: 'var(--text-base)', fontWeight: '800', marginBottom: '8px', color: 'var(--color-text-primary)' }}>{plan.name}</h4>

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '16px' }}>
                    <span style={{ fontSize: '11px', background: 'rgba(56, 189, 248, 0.12)', color: 'var(--color-accent)', padding: '2px 8px', borderRadius: '4px', fontWeight: '600' }}>
                      {plan.targetClass || 'All Classes'}
                    </span>
                    <span style={{ fontSize: '11px', background: 'rgba(34, 197, 94, 0.12)', color: 'var(--color-success)', padding: '2px 8px', borderRadius: '4px', fontWeight: '600' }}>
                      {plan.targetSubject || 'All Subjects'}
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px', marginBottom: '16px' }}>
                    <span style={{ fontSize: '24px', fontWeight: '800', color: 'var(--color-text-primary)' }}>₹{plan.price}</span>
                    <span style={{ fontSize: '12px', color: 'var(--color-text-tertiary)' }}>/ {durationLower}</span>
                  </div>

                  <div style={{ background: 'var(--color-bg)', padding: '8px 12px', borderRadius: '8px', marginBottom: '16px', fontSize: '12px', color: 'var(--color-text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Active Members:</span>
                    <b>{plan.subscribers ?? 0}</b>
                  </div>

                  {isPlanActive && (
                    <div style={{ fontSize: '12px', color: '#15803D', fontWeight: 600, marginBottom: '12px' }}>
                      Valid till {formatExpiryDate(activeSubForPlan.expiresAt)}
                    </div>
                  )}

                  {plan.features && (
                    <div style={{ marginBottom: '16px' }}>
                      <span style={{ fontSize: '10px', textTransform: 'uppercase', color: 'var(--color-text-tertiary)', fontWeight: '700', letterSpacing: '0.5px' }}>INCLUDED FEATURES:</span>
                      <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0 0', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {String(plan.features).split(',').map((feat, idx) => (
                          <li key={idx} style={{ fontSize: '12px', color: 'var(--color-text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <Zap size={13} color="var(--color-success)" />
                            <span>{feat.trim()}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <Button
                  variant={isPlanActive ? 'primary' : 'outline'}
                  size="sm"
                  disabled={paymentProcessing}
                  style={{ width: '100%', marginTop: '12px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                  onClick={() => initiateRazorpayPayment(plan)}
                >
                  <CreditCard size={14} />
                  {paymentProcessing
                    ? 'Processing...'
                    : isPlanActive
                      ? 'Active Plan (Pay to Extend)'
                      : `Pay ₹${plan.price} via Razorpay`}
                </Button>
              </div>
            );
          })}
        </div>
      </div>

      <div className={styles.sectionHeader}>
        <div>
          <h3 className={styles.sectionTitle}>
            Your Subjects ({selectedBoardObj.name} - {selectedClassObj.name})
          </h3>
          <span style={{ fontSize: '12px', color: unlockedCount > 0 ? 'var(--color-success)' : 'var(--color-text-secondary)', fontWeight: '600' }}>
            {subscriptionLoading
              ? 'Checking your subscriptions...'
              : `${unlockedCount} of ${subjects.length} subjects unlocked on your account`}
          </span>
        </div>
        <span className={styles.sectionSubtitle}>
          {subjects.length} Total Subjects
        </span>
      </div>

      {loading || subscriptionLoading ? (
        <div style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>Loading syllabus and subscription status...</div>
      ) : subjects.length > 0 ? (
        <div className={styles.subjectsGrid}>
          {subjects.map((subj) => {
            const unlocked = isSubjectUnlocked(subj);
            return (
              <div
                key={subj.id || subj._id}
                className={styles.subjectCard}
                onClick={() => handleSubjectClick(subj)}
              >
                <div className={styles.subjectInfo}>
                  <div
                    className={styles.subjectIconWrap}
                    style={{ background: `${subj.color || '#1A73E8'}14`, color: subj.color || '#1A73E8' }}
                  >
                    <BookOpen size={20} />
                  </div>
                  <div>
                    <h4 className={styles.subjectName}>{subj.name || subj.subjectName}</h4>
                    <span className={styles.subjectCount}>
                      {subj.chapterCount || 0} {subj.chapterCount === 1 ? 'Chapter' : 'Chapters'}
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {unlocked ? (
                    <>
                      <Badge variant="success" size="sm">Unlocked</Badge>
                      <ChevronRight size={18} color="#94A3B8" />
                    </>
                  ) : (
                    <>
                      <div className={styles.lockTag}>
                        <Lock size={12} />
                        <span>Locked</span>
                      </div>
                      <Lock size={18} color="#DC2626" />
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className={styles.emptyState}>
          <AlertCircle size={36} color="var(--color-text-tertiary)" style={{ marginBottom: '12px' }} />
          <h4 style={{ fontWeight: '600', marginBottom: '4px' }}>No Subjects Found</h4>
          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', maxWidth: '440px', margin: '0 auto 16px auto' }}>
            No subjects are configured yet for {selectedBoardObj.name} {selectedClassObj.name}.
          </p>
        </div>
      )}
    </div>
  );
};

export default MySyllabus;
