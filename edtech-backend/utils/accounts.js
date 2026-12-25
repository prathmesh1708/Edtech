import User from '../models/User.js';
import Admin from '../models/Admin.js';
import { exactText } from './regex.js';

/** The 10-digit mobile number inside what was typed (+91, spaces, dashes allowed), else null. */
export const localMobile = (phone) => {
  const digits = String(phone).replace(/\D/g, '');
  const local = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return local.length === 10 ? local : null;
};

/** Every format a number may have been stored in. */
export const phoneVariants = (phone) => {
  const digits = String(phone).replace(/\D/g, '');
  const local = localMobile(phone) || digits;
  return [...new Set([String(phone), digits, local, `+91${local}`, `91${local}`])];
};

// Emails and numbers sign people in, so one may belong to only one account of either kind.

/** True when another account (student, parent or admin) already uses this email. */
export const emailInUse = async (email, exceptId) => {
  const filter = { email: exactText(email), ...(exceptId && { _id: { $ne: exceptId } }) };
  return Boolean((await User.exists(filter)) || (await Admin.exists(filter)));
};

/** True when another account already uses this mobile number. */
export const phoneInUse = async (phone, exceptId) => {
  const filter = { phone: { $in: phoneVariants(phone) }, ...(exceptId && { _id: { $ne: exceptId } }) };
  return Boolean((await User.exists(filter)) || (await Admin.exists(filter)));
};
