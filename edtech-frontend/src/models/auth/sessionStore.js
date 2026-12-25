

import { isAdminRole } from './portalAccess.js';

export const PORTALS = {
  ADMIN: 'admin',
  STUDENT: 'student',
};

const KEYS = {
  [PORTALS.ADMIN]: { token: 'sw_admin_token', user: 'sw_admin_user' },
  [PORTALS.STUDENT]: { token: 'sw_student_token', user: 'sw_student_user' },
};

// The single shared pair this module replaces. Still read once, to carry a
// session from before the split over instead of signing everyone out.
const LEGACY_KEYS = { token: 'sw_token', user: 'sw_user' };

const EMPTY_SESSION = { token: null, user: null };

// Read on every call rather than captured once: tests install a stand-in, and
// a browser with storage disabled throws on access rather than on use.
const storage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

const keysFor = (portal) => KEYS[portal] ?? KEYS[PORTALS.STUDENT];

/** The portal that owns the given path. Public and student paths are the student app. */
export const portalForPath = (pathname) => {
  const path = typeof pathname === 'string' ? pathname : '';
  const isAdminPath =
    path === '/admin' || path.startsWith('/admin/') || path.startsWith('/login/admin');
  return isAdminPath ? PORTALS.ADMIN : PORTALS.STUDENT;
};

/** The portal that owns an account with the given role. */
export const portalForRole = (role) => (isAdminRole(role) ? PORTALS.ADMIN : PORTALS.STUDENT);

/** This portal's bearer token, or null. */
export const readToken = (portal) => storage()?.getItem(keysFor(portal).token) ?? null;

/**
 * This portal's session. A half-written slot (token with no readable user, or
 * the reverse) counts as no session: it could only produce requests signed by
 * someone the app cannot name.
 */
export const readSession = (portal) => {
  const store = storage();
  if (!store) return { ...EMPTY_SESSION };

  const { token: tokenKey, user: userKey } = keysFor(portal);
  const token = store.getItem(tokenKey);
  const rawUser = store.getItem(userKey);
  if (!token || !rawUser) return { ...EMPTY_SESSION };

  try {
    const user = JSON.parse(rawUser);
    if (!user || typeof user !== 'object') return { ...EMPTY_SESSION };
    return { token, user };
  } catch {
    return { ...EMPTY_SESSION };
  }
};

/** Replaces this portal's session. Leaves every other portal untouched. */
export const writeSession = (portal, user, token) => {
  const store = storage();
  if (!store) return;
  const { token: tokenKey, user: userKey } = keysFor(portal);
  store.setItem(tokenKey, token);
  store.setItem(userKey, JSON.stringify(user));
};

/** Updates the stored profile without touching the token. No-op if signed out. */
export const writeUser = (portal, user) => {
  const store = storage();
  if (!store) return;
  const { token: tokenKey, user: userKey } = keysFor(portal);
  if (!store.getItem(tokenKey)) return;
  store.setItem(userKey, JSON.stringify(user));
};

/** Signs this portal out. Leaves every other portal signed in. */
export const clearSession = (portal) => {
  const store = storage();
  if (!store) return;
  const { token: tokenKey, user: userKey } = keysFor(portal);
  store.removeItem(tokenKey);
  store.removeItem(userKey);
};

/**
 * Moves a session stored under the old shared keys into the slot its role
 * belongs to, then removes the old keys. Returns the portal it landed in, or
 * null if there was nothing usable to move. A slot that already holds a
 * session wins, since that one is current. Safe to call on every load.
 */ 
export const migrateLegacySession = () => {
  const store = storage();
  if (!store) return null;

  const token = store.getItem(LEGACY_KEYS.token);
  const rawUser = store.getItem(LEGACY_KEYS.user);
  if (!token && !rawUser) return null;

  // Whatever happens below, the shared keys must not survive: left in place
  // they are exactly the cross-portal leak this split removes.
  store.removeItem(LEGACY_KEYS.token);
  store.removeItem(LEGACY_KEYS.user);
  if (!token || !rawUser) return null;

  let user;
  try {
    user = JSON.parse(rawUser);
  } catch {
    return null;
  }
  if (!user || typeof user !== 'object') return null;

  const portal = portalForRole(user.role);
  if (readSession(portal).token) return null;

  writeSession(portal, user, token);
  return portal;
};
