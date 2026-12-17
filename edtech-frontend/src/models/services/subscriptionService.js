import api from './api';

export const subscriptionService = {
  getPlans: (params = {}) => api.get('/subscription-plans', { params }),
  createPlan: (data) => api.post('/subscription-plans', data),
  updatePlan: (id, data) => api.put(`/subscription-plans/${id}`, data),
  deletePlan: (id) => api.delete(`/subscription-plans/${id}`),
  getSubjectPricing: () => api.get('/subscription-plans/subject-pricing'),
  updateSubjectPricing: (data) => api.post('/subscription-plans/subject-pricing', data)
};

export default subscriptionService;
