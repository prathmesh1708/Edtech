import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { unregisterPushToken } from '../../utils/pushNotifications';
import { isAdminRole } from '../auth/portalAccess';
import {
  portalForPath,
  portalForRole,
  readSession,
  writeSession,
  writeUser,
  clearSession,
  migrateLegacySession,
} from '../auth/sessionStore';

const AuthContext = createContext(null);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};

// A session saved before the admin and student slots were split still sits under
// the old shared keys. Move it into the slot its role belongs to once, at import,
// so the first read below already sees it and nobody is signed out by the change.
migrateLegacySession();

const EMPTY_SESSION = { token: null, user: null };

export const AuthProvider = ({ children }) => {
  // Admin and student sessions live in separate slots (see sessionStore.js), so
  // which one this provider speaks for depends on the portal being viewed. The
  // provider is mounted once, above both, and re-reads when you cross between.
  const { pathname } = useLocation();
  const portal = portalForPath(pathname);

  const [session, setSession] = useState(() => readSession(portal));
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setSession(readSession(portal));
    setLoading(false);
  }, [portal]);

  const { token, user } = session;

  // Writes follow the signed-in account's own role, so an admin who used the
  // student form still lands in the admin slot instead of the student's.
  const activePortal = user ? portalForRole(user.role) : portal;

  const value = useMemo(() => {
    const login = (userData, authToken) => {
      writeSession(portalForRole(userData?.role), userData, authToken);
      setSession({ token: authToken, user: userData });
    };

    const logout = () => {
      // Fire-and-forget, and given the token explicitly: it is gone from storage
      // by the time the request is built.
      unregisterPushToken(token);
      clearSession(activePortal);
      setSession({ ...EMPTY_SESSION });
    };

    const updateProfile = (updates) => {
      const updated = { ...user, ...updates };
      writeUser(activePortal, updated);
      setSession((prev) => ({ ...prev, user: updated }));
    };

    return {
      user,
      token,
      loading,
      portal,
      isAuthenticated: !!token && !!user,
      isAdmin: !!user && isAdminRole(user.role),
      login,
      logout,
      updateProfile,
    };
  }, [user, token, loading, portal, activePortal]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export default AuthProvider;
