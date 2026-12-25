import crypto from 'crypto';
import Subscription from '../models/Subscription.js';
import { normBoard, normClass } from './boardClass.js';

export const getRazorpayConfig = () => {
  const keyId = (process.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_TEST_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || process.env.RAZORPAY_TEST_KEY_SECRET || '').trim();
  const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  return {
    keyId,
    keySecret,
    webhookSecret,
    configured: Boolean(keyId && keySecret),
  };
};

// Strictly disabled in production so a stray flag can never allow fake payments on a live server.
export const devMockPaymentsEnabled = () =>
  process.env.ENABLE_DEV_MOCK_PAYMENTS === 'true' && process.env.NODE_ENV !== 'production';

export const normalizeDuration = (duration) => {
  const d = String(duration || '').trim().toLowerCase();
  if (d.includes('year') || d === 'annual' || d === 'annually') return 'Yearly';
  if (d.includes('quarter') || d === '3 months') return 'Quarterly';
  return 'Monthly';
};

export const computeExpiryDate = (startDate, duration) => {
  const base = startDate ? new Date(startDate) : new Date();
  const next = new Date(base.getTime());
  const normalized = normalizeDuration(duration);
  if (normalized === 'Yearly') {
    next.setFullYear(next.getFullYear() + 1);
  } else if (normalized === 'Quarterly') {
    next.setMonth(next.getMonth() + 3);
  } else {
    next.setMonth(next.getMonth() + 1);
  }
  return next;
};

export const isAllClasses = (val) => {
  const s = String(val || '').trim().toLowerCase();
  return !s || s === 'all' || s.includes('all classes');
};

export const isAllSubjects = (val) => {
  const s = String(val || '').trim().toLowerCase();
  return !s || s === 'all' || s.includes('all subjects') || s.includes('all classes');
};

const cleanSubjectName = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const expireOverdueSubscriptions = async (userId) => {
  const now = new Date();
  const filter = { status: 'active', expiresAt: { $lte: now } };
  if (userId) filter.user = userId;
  await Subscription.updateMany(filter, { $set: { status: 'expired' } });
};

export const getActiveSubscriptions = async (userId) => {
  if (!userId) return [];
  await expireOverdueSubscriptions(userId);
  return Subscription.find({
    user: userId,
    status: 'active',
    expiresAt: { $gt: new Date() },
  }).sort({ expiresAt: -1, createdAt: -1 });
};

export const subjectMatchesTargets = (subjectInfo, targets = []) => {
  const rawName = String(subjectInfo?.subjectName || subjectInfo?.name || '').trim().toLowerCase();
  const cleanName = cleanSubjectName(rawName);
  const rawCode = String(subjectInfo?.subjectCode || subjectInfo?.code || '').trim().toLowerCase();

  return targets.some((entry) => {
    const t = String(entry || '').trim().toLowerCase();
    if (!t) return false;
    const cleanT = cleanSubjectName(t);
    if (rawName && (rawName === t || rawName.includes(t) || t.includes(rawName))) return true;
    if (cleanName && cleanT && (cleanName === cleanT || cleanName.includes(cleanT) || cleanT.includes(cleanName))) return true;
    if (rawCode && (rawCode === t || rawCode.includes(t))) return true;
    return false;
  });
};

export const subscriptionCoversSubject = (sub, subjectInfo = {}) => {
  if (!sub || sub.status !== 'active') return false;
  if (!sub.expiresAt || new Date(sub.expiresAt) <= new Date()) return false;

  // Board check (only when the subscription explicitly restricts to a board).
  const subBoard = String(sub.board || 'all').trim().toLowerCase();
  const infoBoard = subjectInfo.board ? normBoard(subjectInfo.board) : null;
  if (subBoard && subBoard !== 'all' && infoBoard && normBoard(subBoard) !== infoBoard) {
    return false;
  }

  // Class check (unless subscription covers All Classes).
  if (!isAllClasses(sub.targetClass)) {
    const subClass = sub.normalizedClass || normClass(sub.targetClass);
    const infoClass = normClass(subjectInfo.classVal ?? subjectInfo.class ?? subjectInfo.classLevel ?? subjectInfo.classId);
    if (subClass && infoClass && subClass !== infoClass) {
      return false;
    }
  }

  // Subject check (unless subscription covers All Subjects).
  if (isAllSubjects(sub.targetSubject)) {
    return true;
  }

  const id = subjectInfo.id || subjectInfo._id;
  if (id && Array.isArray(sub.subjectIds) && sub.subjectIds.some((sid) => String(sid) === String(id))) {
    return true;
  }

  const targets = Array.isArray(sub.selectedSubjects) && sub.selectedSubjects.length > 0
    ? sub.selectedSubjects
    : String(sub.targetSubject || '').split(',').map((s) => s.trim()).filter(Boolean);

  return subjectMatchesTargets(subjectInfo, targets);
};

export const buildEntitlementSummary = (subscriptions = []) => {
  const now = new Date();
  const active = subscriptions.filter((sub) => sub.status === 'active' && new Date(sub.expiresAt) > now);

  let allAccess = false;
  const activePlanIds = new Set();
  const activeSubscriptionIds = [];
  const allowedSubjectIds = new Set();
  const allowedSubjects = new Set();
  const allowedClasses = new Set();
  let latestExpiry = null;

  for (const sub of active) {
    activeSubscriptionIds.push(String(sub._id));
    if (sub.plan) activePlanIds.add(String(sub.plan));

    const exp = new Date(sub.expiresAt);
    if (!latestExpiry || exp > latestExpiry) latestExpiry = exp;

    const allCls = isAllClasses(sub.targetClass);
    const allSubj = isAllSubjects(sub.targetSubject);
    if (allCls && allSubj && (!sub.board || sub.board === 'all')) {
      allAccess = true;
    }

    if (allCls) {
      allowedClasses.add('ALL');
    } else {
      const nc = sub.normalizedClass || normClass(sub.targetClass);
      if (nc) allowedClasses.add(nc);
    }

    if (allSubj) {
      allowedSubjects.add('ALL');
    } else {
      for (const sid of sub.subjectIds || []) allowedSubjectIds.add(String(sid));
      const list = Array.isArray(sub.selectedSubjects) && sub.selectedSubjects.length > 0
        ? sub.selectedSubjects
        : String(sub.targetSubject || '').split(',').map((s) => s.trim()).filter(Boolean);
      for (const name of list) allowedSubjects.add(name);
    }
  }

  return {
    hasActiveSubscription: active.length > 0,
    allAccess,
    activePlanIds: Array.from(activePlanIds),
    activeSubscriptionIds,
    allowedSubjectIds: Array.from(allowedSubjectIds),
    allowedSubjects: Array.from(allowedSubjects),
    allowedClasses: Array.from(allowedClasses),
    expiresAt: latestExpiry ? latestExpiry.toISOString() : null,
  };
};

export const hasSubjectAccess = async (user, subjectInfo) => {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const activeSubs = await getActiveSubscriptions(user._id);
  return activeSubs.some((sub) => subscriptionCoversSubject(sub, subjectInfo));
};

export const calculateCustomBundlePrice = ({ monthlySubtotal, duration, billingSettings }) => {
  const d = normalizeDuration(duration);
  const qDisc = Number(billingSettings?.quarterlyDiscount ?? 10);
  const yDisc = Number(billingSettings?.yearlyDiscount ?? 20);
  if (d === 'Yearly') {
    const gross = monthlySubtotal * 12;
    return Math.round(gross - gross * (yDisc / 100));
  }
  if (d === 'Quarterly') {
    const gross = monthlySubtotal * 3;
    return Math.round(gross - gross * (qDisc / 100));
  }
  return Math.round(monthlySubtotal);
};

export const safeHexEqual = (expectedHex, providedHex) => {
  if (!expectedHex || !providedHex) return false;
  const a = Buffer.from(String(expectedHex), 'hex');
  const b = Buffer.from(String(providedHex), 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

export const verifyRazorpaySignature = ({ orderId, paymentId, signature, secret }) => {
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  return safeHexEqual(expected, signature);
};

export const verifyWebhookSignature = ({ rawBody, signature, secret }) => {
  if (!rawBody || !signature || !secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');
  return safeHexEqual(expected, signature);
};

export const createRazorpayOrder = async ({ amountPaise, currency = 'INR', receipt, notes = {} }) => {
  const { keyId, keySecret, configured } = getRazorpayConfig();
  if (!configured) {
    const err = new Error('Razorpay payment gateway is not configured on the server.');
    err.statusCode = 503;
    throw err;
  }

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: Math.round(amountPaise),
      currency,
      receipt: String(receipt).slice(0, 40),
      notes,
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const msg = data?.error?.description || data?.message || 'Failed to create Razorpay order';
    const err = new Error(msg);
    err.statusCode = response.status >= 400 && response.status < 500 ? 400 : 502;
    throw err;
  }

  return data;
};
