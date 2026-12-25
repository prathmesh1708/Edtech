import test from 'node:test';
import assert from 'node:assert/strict';
import { ROUTES } from '../../config/routes.js';
import { isAdminRole, studentPortalRedirect, adminPortalRedirect } from './portalAccess.js';

test('isAdminRole only matches the admin role, case-insensitively', () => {
  assert.equal(isAdminRole('admin'), true);
  assert.equal(isAdminRole('Admin'), true);
  assert.equal(isAdminRole('student'), false);
  assert.equal(isAdminRole(undefined), false);
  assert.equal(isAdminRole(null), false);
});

test('student portal sends a signed-out visitor to login', () => {
  assert.equal(
    studentPortalRedirect({ isAuthenticated: false, role: undefined }),
    ROUTES.LOGIN
  );
});

test('student portal sends a signed-in admin back to the admin dashboard', () => {
  assert.equal(
    studentPortalRedirect({ isAuthenticated: true, role: 'admin' }),
    ROUTES.ADMIN_DASHBOARD
  );
});

test('student portal renders for students, parents and teachers', () => {
  for (const role of ['student', 'parent', 'teacher']) {
    assert.equal(studentPortalRedirect({ isAuthenticated: true, role }), null);
  }
});

test('admin portal sends a signed-in student to the student dashboard, not the login form', () => {
  assert.equal(
    adminPortalRedirect({ isAuthenticated: true, role: 'student' }),
    ROUTES.STUDENT_DASHBOARD
  );
});

test('admin portal sends a signed-out visitor to the admin login, and renders for admins', () => {
  assert.equal(
    adminPortalRedirect({ isAuthenticated: false, role: undefined }),
    ROUTES.ADMIN_LOGIN
  );
  assert.equal(adminPortalRedirect({ isAuthenticated: true, role: 'admin' }), null);
});
