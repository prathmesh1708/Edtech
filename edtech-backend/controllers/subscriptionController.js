import mongoose from 'mongoose';
import Subscription from '../models/Subscription.js';
import SubscriptionPlan from '../models/SubscriptionPlan.js';
import Subject from '../models/Subject.js';
import Syllabus from '../models/Syllabus.js';
import User from '../models/User.js';
import { getOrCreateBillingSettings } from './subscriptionPlanController.js';
import { normBoard, normClass, boardClassClauses, classFilterClause, getBoardRegex } from '../utils/boardClass.js';
import {
  getRazorpayConfig,
  devMockPaymentsEnabled,
  normalizeDuration,
  computeExpiryDate,
  isAllSubjects,
  expireOverdueSubscriptions,
  getActiveSubscriptions,
  buildEntitlementSummary,
  calculateCustomBundlePrice,
  createRazorpayOrder,
  verifyRazorpaySignature,
  verifyWebhookSignature,
} from '../utils/entitlements.js';

const serializeSubscription = (doc) => {
  const obj = doc.toObject ? doc.toObject() : doc;
  const userObj = obj.user && typeof obj.user === 'object' && obj.user.name ? obj.user : null;
  return {
    ...obj,
    id: String(obj._id),
    studentName: userObj?.name || obj.studentName || 'Student',
    studentEmail: userObj?.email || '',
    studentPhone: userObj?.phone || '',
    studentIdCode: userObj?.studentId || '',
    purchaseDate: obj.paidAt || obj.startsAt || obj.createdAt,
    expiryDate: obj.expiresAt,
  };
};

const activateSubscriptionDoc = async (sub, { paymentId, signature, provider }) => {
  if (sub.status === 'active') return sub;

  const now = new Date();
  // Stack duration onto an existing active subscription for the same plan/bundle so
  // extending never forfeits remaining paid days.
  let baseStart = now;
  if (sub.plan) {
    const existing = await Subscription.findOne({
      _id: { $ne: sub._id },
      user: sub.user,
      plan: sub.plan,
      status: 'active',
      expiresAt: { $gt: now },
    }).sort({ expiresAt: -1 });
    if (existing?.expiresAt && existing.expiresAt > now) {
      baseStart = existing.expiresAt;
    }
  }

  sub.status = 'active';
  sub.startsAt = now;
  sub.paidAt = now;
  sub.expiresAt = computeExpiryDate(baseStart, sub.duration);
  if (paymentId) sub.razorpayPaymentId = paymentId;
  if (signature !== undefined) sub.razorpaySignature = signature;
  if (provider) sub.paymentProvider = provider;
  sub.failureReason = null;

  await sub.save();
  return sub;
};

const buildStudentSubscriptionPayload = async (userId) => {
  await expireOverdueSubscriptions(userId);
  const allSubs = await Subscription.find({ user: userId })
    .sort({ createdAt: -1 })
    .limit(50);

  const now = new Date();
  const activeSubscriptions = allSubs
    .filter((s) => s.status === 'active' && new Date(s.expiresAt) > now)
    .map(serializeSubscription);

  const history = allSubs
    .filter((s) => s.status !== 'pending')
    .map(serializeSubscription);

  const entitlements = buildEntitlementSummary(allSubs);

  return {
    hasActiveSubscription: entitlements.hasActiveSubscription,
    activeSubscriptions,
    history,
    entitlements,
  };
};

// @desc    Get current logged-in student's active subscriptions & entitlements
// @route   GET /api/subscriptions/me
// @access  Private
export const getMySubscriptions = async (req, res, next) => {
  try {
    const payload = await buildStudentSubscriptionPayload(req.user._id);
    res.json(payload);
  } catch (err) {
    next(err);
  }
};

// Resolve custom bundle subject names/IDs against DB to compute authoritative pricing.
const resolveCustomBundle = async ({ subjectNames = [], subjectIds = [], board, classId, duration }) => {
  const billingSettings = await getOrCreateBillingSettings();
  const baseRate = Number(billingSettings.perSubjectMonthly) || 499;
  const targetBoard = board ? normBoard(board) : 'all';
  const nc = normClass(classId);

  const rawNames = Array.isArray(subjectNames)
    ? subjectNames.map((n) => String(n || '').trim()).filter(Boolean)
    : [];
  const rawIds = Array.isArray(subjectIds)
    ? subjectIds.map((id) => String(id || '').trim()).filter(Boolean)
    : [];

  if (rawNames.length === 0 && rawIds.length === 0) {
    const err = new Error('Please select at least one subject for a custom plan.');
    err.statusCode = 400;
    throw err;
  }

  // Load matching Syllabus & Subject docs for authoritative prices and canonical IDs.
  const queryBoard = targetBoard !== 'all' ? targetBoard : undefined;
  const [sylDocs, subjDocs] = await Promise.all([
    queryBoard || nc
      ? Syllabus.find({ $and: [...boardClassClauses(queryBoard, nc), { isDeleted: { $ne: true } }, { status: { $ne: 'Draft' } }] }).lean()
      : Syllabus.find({ isDeleted: { $ne: true }, status: { $ne: 'Draft' } }).lean(),
    Subject.find({
      isDeleted: false,
      status: { $ne: 'Inactive' },
      ...(queryBoard && { board: { $regex: getBoardRegex(queryBoard) } }),
      ...(nc && { $or: classFilterClause(nc) }),
    }).lean(),
  ]);

  const priceByName = new Map();
  const idByName = new Map();
  const nameById = new Map();

  for (const s of subjDocs) {
    const key = String(s.subjectName || '').trim().toLowerCase();
    if (!priceByName.has(key)) priceByName.set(key, Number(s.price) > 0 ? Number(s.price) : 0);
    if (!idByName.has(key)) idByName.set(key, String(s._id));
    nameById.set(String(s._id), String(s.subjectName || '').trim());
  }
  for (const s of sylDocs) {
    const key = String(s.subjectName || '').trim().toLowerCase();
    if (!idByName.has(key)) idByName.set(key, String(s._id));
    nameById.set(String(s._id), String(s.subjectName || '').trim());
  }

  const chosenNames = new Set();
  const chosenIds = new Set();

  for (const id of rawIds) {
    chosenIds.add(id);
    const resolvedName = nameById.get(id);
    if (resolvedName) chosenNames.add(resolvedName);
  }
  for (const name of rawNames) {
    chosenNames.add(name);
    const resolvedId = idByName.get(name.toLowerCase());
    if (resolvedId) chosenIds.add(resolvedId);
  }

  const finalNames = Array.from(chosenNames);
  const monthlySubtotal = finalNames.reduce((sum, name) => {
    const p = priceByName.get(name.toLowerCase()) || 0;
    return sum + (p > 0 ? p : baseRate);
  }, 0);

  const normalizedDuration = normalizeDuration(duration);
  const totalPrice = calculateCustomBundlePrice({
    monthlySubtotal,
    duration: normalizedDuration,
    billingSettings,
  });

  const count = finalNames.length;
  return {
    plan: null,
    planName: `Custom Bundle (${count} ${count === 1 ? 'Subject' : 'Subjects'})`,
    isCustom: true,
    board: targetBoard,
    targetClass: nc ? `Class ${nc}` : 'All Classes',
    normalizedClass: nc || null,
    targetSubject: finalNames.join(', '),
    subjectIds: Array.from(chosenIds),
    selectedSubjects: finalNames,
    duration: normalizedDuration,
    price: totalPrice,
  };
};

// @desc    Create a server-side Razorpay order (pending Subscription)
// @route   POST /api/subscriptions/orders
// @access  Private
export const createSubscriptionOrder = async (req, res, next) => {
  try {
    const { planId, isCustom, selectedSubjects, subjectIds, board, classId, duration } = req.body || {};
    let spec;

    if (planId && !isCustom) {
      if (!mongoose.isValidObjectId(planId)) {
        return res.status(404).json({ message: 'Subscription plan not found' });
      }
      const plan = await SubscriptionPlan.findById(planId);
      if (!plan || plan.status !== 'Active') {
        return res.status(404).json({ message: 'Active subscription plan not found' });
      }
      const rawTarget = plan.targetSubject || 'All Subjects';
      const parsedSubjects = isAllSubjects(rawTarget)
        ? []
        : rawTarget.split(',').map((s) => s.trim()).filter(Boolean);
      const nc = normClass(plan.targetClass);
      spec = {
        plan: plan._id,
        planName: plan.name,
        isCustom: false,
        board: 'all',
        targetClass: plan.targetClass || 'All Classes',
        normalizedClass: nc || null,
        targetSubject: rawTarget,
        subjectIds: [],
        selectedSubjects: parsedSubjects,
        duration: normalizeDuration(plan.duration),
        price: Math.max(0, Math.round(Number(plan.price) || 0)),
      };
    } else {
      spec = await resolveCustomBundle({
        subjectNames: selectedSubjects,
        subjectIds,
        board: board || req.user.board,
        classId: classId || req.user.classId,
        duration,
      });
    }

    const now = new Date();
    const estimatedExpiry = computeExpiryDate(now, spec.duration);

    // Zero-price plans activate directly without a payment gateway round-trip.
    if (spec.price === 0) {
      const sub = await Subscription.create({
        user: req.user._id,
        ...spec,
        status: 'active',
        startsAt: now,
        paidAt: now,
        expiresAt: estimatedExpiry,
        paymentProvider: 'admin',
      });
      const payload = await buildStudentSubscriptionPayload(req.user._id);
      return res.status(201).json({
        freeActivated: true,
        subscription: serializeSubscription(sub),
        ...payload,
      });
    }

    const rzpConfig = getRazorpayConfig();
    const useMock = !rzpConfig.configured && devMockPaymentsEnabled();

    if (!rzpConfig.configured && !useMock) {
      return res.status(503).json({
        message: 'Razorpay payment gateway is not configured on the server.',
        code: 'PAYMENT_NOT_CONFIGURED',
      });
    }

    const receipt = `sub_${String(req.user._id).slice(-8)}_${Date.now()}`;
    let orderId;

    if (useMock) {
      orderId = `order_mock_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    } else {
      const order = await createRazorpayOrder({
        amountPaise: spec.price * 100,
        currency: 'INR',
        receipt,
        notes: {
          userId: String(req.user._id),
          planName: spec.planName.slice(0, 200),
          targetClass: spec.targetClass,
        },
      });
      orderId = order.id;
    }

    const pendingSub = await Subscription.create({
      user: req.user._id,
      ...spec,
      status: 'pending',
      expiresAt: estimatedExpiry,
      paymentProvider: useMock ? 'dev_mock' : 'razorpay',
      razorpayOrderId: orderId,
    });

    res.status(201).json({
      subscriptionId: String(pendingSub._id),
      orderId,
      amount: spec.price,
      amountPaise: spec.price * 100,
      currency: 'INR',
      keyId: rzpConfig.keyId || null,
      planName: spec.planName,
      duration: spec.duration,
      targetClass: spec.targetClass,
      targetSubject: spec.targetSubject,
      mockMode: useMock,
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ message: err.message });
    }
    next(err);
  }
};

// @desc    Verify Razorpay payment signature & activate subscription in DB
// @route   POST /api/subscriptions/verify
// @access  Private
export const verifySubscriptionPayment = async (req, res, next) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      orderId,
      paymentId,
      signature,
    } = req.body || {};

    const finalOrderId = String(razorpay_order_id || orderId || '').trim();
    const finalPaymentId = String(razorpay_payment_id || paymentId || '').trim();
    const finalSignature = String(razorpay_signature || signature || '').trim();

    if (!finalOrderId || !finalPaymentId) {
      return res.status(400).json({ message: 'Order ID and Payment ID are required.' });
    }

    const sub = await Subscription.findOne({ razorpayOrderId: finalOrderId, user: req.user._id });
    if (!sub) {
      return res.status(404).json({ message: 'Subscription order not found for this account.' });
    }

    // Idempotent replay: if already activated, return current state cleanly.
    if (sub.status === 'active') {
      const payload = await buildStudentSubscriptionPayload(req.user._id);
      return res.json({
        success: true,
        alreadyActive: true,
        subscription: serializeSubscription(sub),
        ...payload,
      });
    }

    let valid = false;
    if (sub.paymentProvider === 'dev_mock') {
      valid = devMockPaymentsEnabled();
    } else {
      const { keySecret, configured } = getRazorpayConfig();
      if (!configured) {
        return res.status(503).json({ message: 'Razorpay secret is not configured on the server.' });
      }
      valid = verifyRazorpaySignature({
        orderId: finalOrderId,
        paymentId: finalPaymentId,
        signature: finalSignature,
        secret: keySecret,
      });
    }

    if (!valid) {
      sub.status = 'failed';
      sub.failureReason = 'Invalid payment signature';
      await sub.save();
      return res.status(400).json({
        success: false,
        message: 'Payment verification failed: invalid signature.',
      });
    }

    await activateSubscriptionDoc(sub, {
      paymentId: finalPaymentId,
      signature: finalSignature || null,
      provider: sub.paymentProvider,
    });

    const payload = await buildStudentSubscriptionPayload(req.user._id);
    res.json({
      success: true,
      subscription: serializeSubscription(sub),
      ...payload,
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: 'This payment ID has already been recorded.' });
    }
    next(err);
  }
};

// @desc    Mark a pending checkout order as canceled/failed (never touches active plans)
// @route   POST /api/subscriptions/orders/:orderId/cancel
// @access  Private
export const cancelSubscriptionOrder = async (req, res, next) => {
  try {
    const { orderId } = req.params;
    const { reason } = req.body || {};

    const sub = await Subscription.findOne({ razorpayOrderId: orderId, user: req.user._id });
    if (!sub) {
      return res.status(404).json({ message: 'Order not found.' });
    }
    if (sub.status === 'pending') {
      sub.status = 'canceled';
      sub.failureReason = reason ? String(reason).slice(0, 300) : 'Canceled by user';
      await sub.save();
    }

    const payload = await buildStudentSubscriptionPayload(req.user._id);
    res.json({ success: true, ...payload });
  } catch (err) {
    next(err);
  }
};

// @desc    Razorpay server-to-server webhook for payment capture/failure
// @route   POST /api/subscriptions/webhook
// @access  Public (HMAC signature verified)
export const handleRazorpayWebhook = async (req, res, next) => {
  try {
    const { webhookSecret } = getRazorpayConfig();
    if (!webhookSecret) {
      return res.status(503).json({ message: 'Webhook secret not configured.' });
    }

    const signature = req.headers['x-razorpay-signature'];
    const rawBody = req.body;
    if (!Buffer.isBuffer(rawBody) || !verifyWebhookSignature({ rawBody, signature, secret: webhookSecret })) {
      return res.status(400).json({ message: 'Invalid webhook signature.' });
    }

    const event = JSON.parse(rawBody.toString('utf8'));
    const paymentEntity = event?.payload?.payment?.entity;
    const orderId = paymentEntity?.order_id;
    if (!orderId) {
      return res.json({ received: true });
    }

    const sub = await Subscription.findOne({ razorpayOrderId: orderId });
    if (!sub) {
      return res.json({ received: true });
    }

    if (event.event === 'payment.captured') {
      await activateSubscriptionDoc(sub, {
        paymentId: paymentEntity.id,
        signature: null,
        provider: 'razorpay',
      });
    } else if (event.event === 'payment.failed' && sub.status === 'pending') {
      sub.status = 'failed';
      sub.failureReason = paymentEntity.error_description || 'Payment failed';
      await sub.save();
    }

    res.json({ received: true });
  } catch (err) {
    next(err);
  }
};

// @desc    List all subscriptions for Admin panel
// @route   GET /api/subscriptions/admin
// @access  Private/Admin
export const getAdminSubscriptions = async (req, res, next) => {
  try {
    await expireOverdueSubscriptions();
    const { status, search, targetClass, targetSubject, planName } = req.query;
    const filter = {};
    if (status && status !== 'All') filter.status = String(status).toLowerCase();
    if (targetClass && targetClass !== 'All' && targetClass !== 'All Classes') filter.targetClass = targetClass;
    if (targetSubject && targetSubject !== 'All' && targetSubject !== 'All Subjects') filter.targetSubject = targetSubject;
    if (planName && planName !== 'All') filter.planName = planName;

    const docs = await Subscription.find(filter)
      .populate('user', 'name email phone studentId classId board')
      .sort({ createdAt: -1 })
      .limit(500);

    let items = docs.map(serializeSubscription);
    if (search) {
      const q = String(search).toLowerCase();
      items = items.filter(
        (s) =>
          s.studentName.toLowerCase().includes(q) ||
          s.studentEmail.toLowerCase().includes(q) ||
          s.planName.toLowerCase().includes(q) ||
          String(s.razorpayPaymentId || '').toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q)
      );
    }

    res.json(items);
  } catch (err) {
    next(err);
  }
};

// @desc    Manually grant a subscription from Admin panel
// @route   POST /api/subscriptions/admin
// @access  Private/Admin
export const createAdminSubscription = async (req, res, next) => {
  try {
    const { userId, studentEmail, planId, planName, purchaseDate, expiryDate, status } = req.body || {};

    let student = null;
    if (userId && mongoose.isValidObjectId(userId)) {
      student = await User.findById(userId);
    } else if (studentEmail) {
      student = await User.findOne({ email: String(studentEmail).trim().toLowerCase() });
    }
    if (!student) {
      return res.status(400).json({ message: 'Please select a valid student account.' });
    }

    let plan = null;
    if (planId && mongoose.isValidObjectId(planId)) {
      plan = await SubscriptionPlan.findById(planId);
    } else if (planName) {
      plan = await SubscriptionPlan.findOne({ name: planName });
    }
    if (!plan) {
      return res.status(400).json({ message: 'Please select a valid subscription plan.' });
    }

    const start = purchaseDate ? new Date(purchaseDate) : new Date();
    const expiry = expiryDate ? new Date(expiryDate) : computeExpiryDate(start, plan.duration);
    const normalizedStatus = String(status || 'active').toLowerCase();
    const rawTarget = plan.targetSubject || 'All Subjects';

    const sub = await Subscription.create({
      user: student._id,
      plan: plan._id,
      planName: plan.name,
      isCustom: false,
      board: 'all',
      targetClass: plan.targetClass || 'All Classes',
      normalizedClass: normClass(plan.targetClass) || null,
      targetSubject: rawTarget,
      selectedSubjects: isAllSubjects(rawTarget) ? [] : rawTarget.split(',').map((s) => s.trim()).filter(Boolean),
      duration: normalizeDuration(plan.duration),
      price: Number(plan.price) || 0,
      status: ['pending', 'active', 'expired', 'canceled', 'failed'].includes(normalizedStatus) ? normalizedStatus : 'active',
      startsAt: start,
      paidAt: normalizedStatus === 'active' ? start : null,
      expiresAt: expiry,
      paymentProvider: 'admin',
      grantedBy: req.user._id,
    });

    const populated = await Subscription.findById(sub._id).populate('user', 'name email phone studentId classId board');
    res.status(201).json(serializeSubscription(populated));
  } catch (err) {
    next(err);
  }
};

// @desc    Update a subscription from Admin panel
// @route   PUT /api/subscriptions/admin/:id
// @access  Private/Admin
export const updateAdminSubscription = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(404).json({ message: 'Subscription not found' });
    }
    const sub = await Subscription.findById(id);
    if (!sub) {
      return res.status(404).json({ message: 'Subscription not found' });
    }

    const { planId, planName, purchaseDate, expiryDate, status } = req.body || {};
    if (planId && mongoose.isValidObjectId(planId)) {
      const plan = await SubscriptionPlan.findById(planId);
      if (plan) {
        sub.plan = plan._id;
        sub.planName = plan.name;
        sub.targetClass = plan.targetClass || 'All Classes';
        sub.normalizedClass = normClass(plan.targetClass) || null;
        sub.targetSubject = plan.targetSubject || 'All Subjects';
        sub.selectedSubjects = isAllSubjects(sub.targetSubject)
          ? []
          : sub.targetSubject.split(',').map((s) => s.trim()).filter(Boolean);
        sub.duration = normalizeDuration(plan.duration);
        sub.price = Number(plan.price) || 0;
      }
    } else if (planName) {
      sub.planName = planName;
    }

    if (purchaseDate) sub.startsAt = new Date(purchaseDate);
    if (expiryDate) sub.expiresAt = new Date(expiryDate);
    if (status) {
      const normalizedStatus = String(status).toLowerCase();
      if (['pending', 'active', 'expired', 'canceled', 'failed'].includes(normalizedStatus)) {
        sub.status = normalizedStatus;
      }
    }

    await sub.save();
    const populated = await Subscription.findById(sub._id).populate('user', 'name email phone studentId classId board');
    res.json(serializeSubscription(populated));
  } catch (err) {
    next(err);
  }
};

// @desc    Delete a subscription from Admin panel
// @route   DELETE /api/subscriptions/admin/:id
// @access  Private/Admin
export const deleteAdminSubscription = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(404).json({ message: 'Subscription not found' });
    }
    const sub = await Subscription.findByIdAndDelete(id);
    if (!sub) {
      return res.status(404).json({ message: 'Subscription not found' });
    }
    res.json({ message: 'Subscription removed', id });
  } catch (err) {
    next(err);
  }
};

export { getActiveSubscriptions };
