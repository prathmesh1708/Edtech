import axios from 'axios';
import { API_BASE_URL, API_TIMEOUT } from '../../config/constants';
import { PORTALS, portalForPath, clearSession, readToken } from '../auth/sessionStore';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: API_TIMEOUT,
  headers: { 'Content-Type': 'application/json' },
});

// The portal this request belongs to. Read per request, from the page making it,
// so the admin console sends the admin's token and the student app the student's
// even while both are signed in to the same browser.
const currentPortal = () => portalForPath(window.location.pathname);

// Request interceptor — inject this portal's auth token
api.interceptors.request.use(
  (config) => {
    const token = readToken(currentPortal());
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor — handle errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    // A 401 from a sign-in request means wrong credentials, not an expired session:
    // let the form show the error instead of reloading the login page.
    const isAuthAttempt = /\/auth\/(login|register|verify-otp)$/.test(error.config?.url || '');
    if (error.response?.status === 401 && !isAuthAttempt) {
      // Only the portal whose token was rejected is signed out; a session held in
      // the other portal is someone else's and stays as it is.
      const portal = currentPortal();
      clearSession(portal);
      window.location.href = portal === PORTALS.ADMIN ? '/login/admin' : '/login';
    }
    return Promise.reject(error);
  }
);

export default api;
