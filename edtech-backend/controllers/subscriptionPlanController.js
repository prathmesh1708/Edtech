import mongoose from 'mongoose';
import SubscriptionPlan from '../models/SubscriptionPlan.js';

let DEFAULT_SUBJECT_PRICING = {
  perSubjectMonthly: 499,
  perSubjectQuarterly: 1299,
  perSubjectYearly: 3999,
  quarterlyDiscount: 10,
  yearlyDiscount: 20,
};

export const getSubscriptionPlans = async (req, res, next) => {
  try {
    const filter = req.query.all === 'true' ? {} : { status: 'Active' };
    const plans = await SubscriptionPlan.find(filter).sort({ createdAt: -1 });
    return res.json(plans);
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

export const getSubjectPricing = async (req, res) => {
  res.json(DEFAULT_SUBJECT_PRICING);
};

export const updateSubjectPricing = async (req, res) => {
  try {
    const { perSubjectMonthly, perSubjectQuarterly, perSubjectYearly, quarterlyDiscount, yearlyDiscount } = req.body;
    if (perSubjectMonthly !== undefined) DEFAULT_SUBJECT_PRICING.perSubjectMonthly = Number(perSubjectMonthly);
    if (perSubjectQuarterly !== undefined) DEFAULT_SUBJECT_PRICING.perSubjectQuarterly = Number(perSubjectQuarterly);
    if (perSubjectYearly !== undefined) DEFAULT_SUBJECT_PRICING.perSubjectYearly = Number(perSubjectYearly);
    if (quarterlyDiscount !== undefined) DEFAULT_SUBJECT_PRICING.quarterlyDiscount = Number(quarterlyDiscount);
    if (yearlyDiscount !== undefined) DEFAULT_SUBJECT_PRICING.yearlyDiscount = Number(yearlyDiscount);
    res.json(DEFAULT_SUBJECT_PRICING);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
