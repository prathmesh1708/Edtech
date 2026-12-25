import api from './api';

export const subscriptionService = {
  // Plans & billing settings
  getPlans: (params = {}) => api.get('/subscription-plans', { params }),
  createPlan: (data) => api.post('/subscription-plans', data),
  updatePlan: (id, data) => api.put(`/subscription-plans/${id}`, data),
  deletePlan: (id) => api.delete(`/subscription-plans/${id}`),
  getSubjectPricing: () => api.get('/subscription-plans/subject-pricing'),
  updateSubjectPricing: (data) => api.post('/subscription-plans/subject-pricing', data),

  // Student subscriptions & Razorpay payments
  getMySubscriptions: () => api.get('/subscriptions/me'),
  createOrder: (data) => api.post('/subscriptions/orders', data),
  verifyPayment: (data) => api.post('/subscriptions/verify', data),
  cancelOrder: (orderId, reason) => api.post(`/subscriptions/orders/${encodeURIComponent(orderId)}/cancel`, { reason }),

  // Admin subscription management
  getAdminSubscriptions: (params = {}) => api.get('/subscriptions/admin', { params }),
  createAdminSubscription: (data) => api.post('/subscriptions/admin', data),
  updateAdminSubscription: (id, data) => api.put(`/subscriptions/admin/${id}`, data),
  deleteAdminSubscription: (id) => api.delete(`/subscriptions/admin/${id}`),
};

export default subscriptionService;
