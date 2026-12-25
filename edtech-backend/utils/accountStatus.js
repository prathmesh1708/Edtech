// Statuses an admin sets to take an account's access away (deactivate, suspend, block).
// Enforced at sign-in and on every authenticated request, not just in the UI.
export const INACTIVE_STATUSES = ['Inactive', 'Suspended', 'Blocked'];

export const isInactive = (user) => INACTIVE_STATUSES.includes(user?.status);

export const ACCOUNT_INACTIVE = {
  code: 'ACCOUNT_INACTIVE',
  message: 'Your account is not active. Please contact support.',
};
