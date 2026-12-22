import mongoose from 'mongoose';
import SubscriptionPlan from '../models/SubscriptionPlan.js';
import Subscription from '../models/Subscription.js';
import BillingSettings from '../models/BillingSettings.js';

export const DEFAULT_BILLING_SETTINGS = {
  perSubjectMonthly: 499,
  perSubjectQuarterly: 1299,
  perSubjectYearly: 3999,
  quarterlyDiscount: 10,
  yearlyDiscount: 20,
};

export const getOrCreateBillingSettings = async () => {
  let doc = await BillingSettings.findOne({ key: 'default' });
  if (!doc) {
    doc = await BillingSettings.create({ key: 'default', ...DEFAULT_BILLING_SETTINGS });
  }
  return doc;
};

export const getSubscriptionPlans = async (req, res, next) => {
  try {
    const filter = req.query.all === 'true' ? {} : { status: 'Active' };
    const [plans, activeCounts] = await Promise.all([
      SubscriptionPlan.find(filter).sort({ createdAt: -1 }).lean(),
      Subscription.aggregate([
        {
          $match: {
            plan: { $ne: null },
            status: 'active',
            expiresAt: { $gt: new Date() },
          },
        },
        { $group: { _id: '$plan', count: { $sum: 1 } } },
      ]),
    ]);
    const countMap = new Map(activeCounts.map((row) => [String(row._id), row.count]));
    const enriched = plans.map((plan) => ({
      ...plan,
      subscribers: countMap.get(String(plan._id)) || 0,
    }));
    return res.json(enriched);
  } catch (err) {
    next(err);
  }
};

export const createSubscriptionPlan = async (req, res, next) => {
  try {
    const { name, targetClass, targetSubject, price, duration, features, status } = req.body;
    if (!name || price === undefined) {
      return res.status(400).json({ message: 'Plan name and price are required' });
    }
    const plan = await SubscriptionPlan.create({
      name,
      targetClass: targetClass || 'All Classes',
      targetSubject: targetSubject || 'All Subjects',
      price: Number(price) || 0,
      duration: duration || 'Monthly',
      features: features || '',
      status: status || 'Active'
    });
    res.status(201).json(plan);
  } catch (err) {
    next(err);
  }
};

export const updateSubscriptionPlan = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(404).json({ message: 'Subscription plan not found' });
    }
    const plan = await SubscriptionPlan.findById(id);
    if (!plan) {
      return res.status(404).json({ message: 'Subscription plan not found' });
    }
    const { name, targetClass, targetSubject, price, duration, features, status } = req.body;
    if (name !== undefined) plan.name = name;
    if (targetClass !== undefined) plan.targetClass = targetClass;
    if (targetSubject !== undefined) plan.targetSubject = targetSubject;
    if (price !== undefined) plan.price = Number(price) || 0;
    if (duration !== undefined) plan.duration = duration;
    if (features !== undefined) plan.features = features;
    if (status !== undefined) plan.status = status;

    res.json(await plan.save());
  } catch (err) {
    next(err);
  }
};

export const deleteSubscriptionPlan = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(404).json({ message: 'Subscription plan not found' });
    }
    const plan = await SubscriptionPlan.findByIdAndDelete(id);
    if (!plan) {
      return res.status(404).json({ message: 'Subscription plan not found' });
    }
    res.json({ message: 'Subscription plan deleted', id });
  } catch (err) {
    next(err);
  }
};

export const getSubjectPricing = async (req, res, next) => {
  try {
    const doc = await getOrCreateBillingSettings();
    res.json({
      perSubjectMonthly: doc.perSubjectMonthly,
      perSubjectQuarterly: doc.perSubjectQuarterly,
      perSubjectYearly: doc.perSubjectYearly,
      quarterlyDiscount: doc.quarterlyDiscount,
      yearlyDiscount: doc.yearlyDiscount,
    });
  } catch (err) {
    next(err);
  }
};

export const updateSubjectPricing = async (req, res, next) => {
  try {
    const { perSubjectMonthly, perSubjectQuarterly, perSubjectYearly, quarterlyDiscount, yearlyDiscount } = req.body;
    const updates = {};
    const parseNonNeg = (v) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };
    const parsePct = (v) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
    };
    if (perSubjectMonthly !== undefined) {
      const v = parseNonNeg(perSubjectMonthly);
      if (v === null) return res.status(400).json({ message: 'Invalid perSubjectMonthly value' });
      updates.perSubjectMonthly = v;
    }
    if (perSubjectQuarterly !== undefined) {
      const v = parseNonNeg(perSubjectQuarterly);
      if (v === null) return res.status(400).json({ message: 'Invalid perSubjectQuarterly value' });
      updates.perSubjectQuarterly = v;
    }
    if (perSubjectYearly !== undefined) {
      const v = parseNonNeg(perSubjectYearly);
      if (v === null) return res.status(400).json({ message: 'Invalid perSubjectYearly value' });
      updates.perSubjectYearly = v;
    }
    if (quarterlyDiscount !== undefined) {
      const v = parsePct(quarterlyDiscount);
      if (v === null) return res.status(400).json({ message: 'quarterlyDiscount must be between 0 and 100' });
      updates.quarterlyDiscount = v;
    }
    if (yearlyDiscount !== undefined) {
      const v = parsePct(yearlyDiscount);
      if (v === null) return res.status(400).json({ message: 'yearlyDiscount must be between 0 and 100' });
      updates.yearlyDiscount = v;
    }

    const doc = await BillingSettings.findOneAndUpdate(
      { key: 'default' },
      { $set: updates, $setOnInsert: { key: 'default' } },
      { returnDocument: 'after', upsert: true }
    );
    res.json({
      perSubjectMonthly: doc.perSubjectMonthly,
      perSubjectQuarterly: doc.perSubjectQuarterly,
      perSubjectYearly: doc.perSubjectYearly,
      quarterlyDiscount: doc.quarterlyDiscount,
      yearlyDiscount: doc.yearlyDiscount,
    });
  } catch (err) {
    next(err);
  }
};
