import api from './api';

// The analytics rollup runs a dozen aggregations against Atlas, so its latency is driven by
// network round-trips rather than compute: measured anywhere from 0.4s to 7.7s for identical
// work. The global 8s API_TIMEOUT is sized for light CRUD and aborts these mid-flight, which
// surfaces as a timeout with no HTTP status. Both analytics reads get their own budget.
const ANALYTICS_TIMEOUT = 30000;

export const analyticsService = {
  getAnalyticsData: (params = {}) => api.get('/analytics', { params, timeout: ANALYTICS_TIMEOUT }),
  getEducationalInsights: (params = {}) =>
    api.get('/analytics/educational-insights', { params, timeout: ANALYTICS_TIMEOUT }),
};

export default analyticsService;
