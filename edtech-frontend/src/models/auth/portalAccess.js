/* =============================================
   Study Wisely — Portal access rules

   Admin and student sessions are stored in separate slots (sessionStore.js),
   but one browser can hold both at once, so "is someone signed in?" still
   cannot decide which portal to render: an admin opening /student/dashboard/...
   would otherwise be shown the student portal under the admin's own name, and
   the student APIs would then be called with an admin account that has no
   classId or board. Both layouts route through the helpers below instead.
   ============================================= */

import { ROUTES } from '../../config/routes.js';

export const isAdminRole = (role) => String(role ?? '').trim().toLowerCase() === 'admin';

// Where the student portal must send this session, or null to render it.
export const studentPortalRedirect = ({ isAuthenticated, role }) => {
  if (!isAuthenticated) return ROUTES.LOGIN;
  if (isAdminRole(role)) return ROUTES.ADMIN_DASHBOARD;
  return null;
};

// Where the admin portal must send this session, or null to render it.
// A signed-in non-admin goes to their own dashboard rather than the admin
// login form, which they could never satisfy with the account they hold.
export const adminPortalRedirect = ({ isAuthenticated, role }) => {
  if (!isAuthenticated) return ROUTES.ADMIN_LOGIN;
  if (!isAdminRole(role)) return ROUTES.STUDENT_DASHBOARD;
  return null;
};
