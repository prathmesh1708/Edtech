import express from 'express';
import {
  getMySubscriptions,
  createSubscriptionOrder,
  verifySubscriptionPayment,
  cancelSubscriptionOrder,
  handleRazorpayWebhook,
  getAdminSubscriptions,
  createAdminSubscription,
  updateAdminSubscription,
  deleteAdminSubscription,
} from '../controllers/subscriptionController.js';
import { protect, adminOnly } from '../middleware/authMiddleware.js';

const router = express.Router();

// Razorpay server-to-server webhook (raw body mounted in config/bodyParsers.js).
router.post('/webhook', handleRazorpayWebhook);

// Student subscription & payment routes
router.get('/me', protect, getMySubscriptions);
router.post('/orders', protect, createSubscriptionOrder);
router.post('/verify', protect, verifySubscriptionPayment);
router.post('/orders/:orderId/cancel', protect, cancelSubscriptionOrder);

// Admin subscription management routes
router.get('/admin', ...adminOnly, getAdminSubscriptions);
router.post('/admin', ...adminOnly, createAdminSubscription);
router.put('/admin/:id', ...adminOnly, updateAdminSubscription);
router.delete('/admin/:id', ...adminOnly, deleteAdminSubscription);

export default router;
