import express from 'express';
import {
  getSubscriptionPlans,
  createSubscriptionPlan,
  updateSubscriptionPlan,
  deleteSubscriptionPlan,
  getSubjectPricing,
  updateSubjectPricing,
} from '../controllers/subscriptionPlanController.js';

import { adminOnly } from '../middleware/authMiddleware.js';

const router = express.Router();

router.get('/', getSubscriptionPlans);
router.post('/', ...adminOnly, createSubscriptionPlan);
router.put('/:id', ...adminOnly, updateSubscriptionPlan);
router.delete('/:id', ...adminOnly, deleteSubscriptionPlan);
router.get('/subject-pricing', getSubjectPricing);
router.post('/subject-pricing', ...adminOnly, updateSubjectPricing);

export default router;
