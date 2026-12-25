import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Admin from '../models/Admin.js';
import { normClass } from './syllabusController.js';
import { isInactive, ACCOUNT_INACTIVE } from '../utils/accountStatus.js';
import { localMobile, phoneVariants, emailInUse, phoneInUse } from '../utils/accounts.js';

// Helper function to generate JWT
const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: '30d',
  });
};

// The account as the app sees it. Never the password hash or device tokens.
const profileOf = (user, role = user.role) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  role,
  phone: user.phone,
  schoolName: user.schoolName,
  childName: user.childName,
  classId: user.classId,
  board: user.board,
  city: user.city,
  address: user.address,
});

// Admin accounts are created with `npm run create-admin`, never from the public form.
const SELF_SIGNUP_ROLES = ['student', 'parent'];

// @desc    Register a new user
// @route   POST /api/auth/register
// @access  Public
export const registerUser = async (req, res, next) => {
  const { name, email, password, role, phone, schoolName, childName, classId, board, address, city } = req.body;

  try {
    if (!name || !password) {
      res.status(400);
      throw new Error('Please include name and password');
    }

    const accountRole = role || 'student';
    if (!SELF_SIGNUP_ROLES.includes(accountRole)) {
      res.status(400);
      throw new Error('Sign-up is only for students and parents.');
    }

    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
    if (!cleanEmail && !cleanPhone) {
      res.status(400);
      throw new Error('Please include an email or a mobile number to sign in with');
    }

    if (cleanEmail && (await emailInUse(cleanEmail))) {
      res.status(400);
      throw new Error('This email is already registered. Log in instead?');
    }

    if (cleanPhone && (await phoneInUse(cleanPhone))) {
      res.status(400);
      throw new Error('This number is already registered. Log in instead?');
    }

    const user = await User.create({
      name,
      email: cleanEmail || undefined,
      password,
      role: accountRole,
      phone: cleanPhone || undefined,
      schoolName,
      childName,
      classId,
      board: board || 'CBSE',
      address,
      city,
    });

    res.status(201).json({ ...profileOf(user), token: generateToken(user._id) });
  } catch (error) {
    next(error);
  }
};

// @desc    Authenticate user & get token
// @route   POST /api/auth/login
// @access  Public
export const loginUser = async (req, res, next) => {
  const { password } = req.body;
  // The login form sends the email-or-mobile value as `email`; `identifier` is also accepted.
  const rawIdentifier = req.body.identifier ?? req.body.email;
  const identifier = typeof rawIdentifier === 'string' ? rawIdentifier.trim() : '';

  try {
    if (!identifier || !password) {
      res.status(400);
      throw new Error('Please include your email or mobile number and password');
    }

    // Build the lookup: email as typed or lowercased (Admin emails are not lowercased
    // on save), or a 10-digit mobile in the formats registration may have stored.
    let query = null;
    if (identifier.includes('@')) {
      query = { email: { $in: [identifier, identifier.toLowerCase()] } };
    } else {
      const digits = identifier.replace(/\D/g, '');
      const local = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
      if (local.length === 10) {
        query = { phone: { $in: [identifier, local, `+91${local}`, `91${local}`] } };
      }
    }

    // Check Admin collection first
    let user = query ? await Admin.findOne(query) : null;
    let isAdminModel = true;

    if (!user && query) {
      user = await User.findOne(query);
      isAdminModel = false;
    }

    if (user && (await user.matchPassword(password))) {
      // Checked only after the password, so account status can't be probed without it.
      if (isInactive(user)) return res.status(403).json(ACCOUNT_INACTIVE);
      res.json({
        ...profileOf(user, user.role || (isAdminModel ? 'admin' : 'student')),
        token: generateToken(user._id),
      });
    } else {
      res.status(401);
      throw new Error('Invalid email/mobile number or password');
    }
  } catch (error) {
    next(error);
  }
};

// @desc    Get user profile
// @route   GET /api/auth/profile
// @access  Private
export const getUserProfile = async (req, res, next) => {
  try {
    let user = await Admin.findById(req.user._id);
    if (!user) {
      user = await User.findById(req.user._id);
    }

    if (user) {
      res.json(profileOf(user));
    } else {
      res.status(404);
      throw new Error('User not found');
    }
  } catch (error) {
    next(error);
  }
};

// What people may change about themselves. Role, status, email verification, student id
// and the like belong to the admin, so they are never read from this request.
const SELF_EDITABLE = {
  user: ['name', 'email', 'phone', 'schoolName', 'childName', 'classId', 'board', 'city', 'address'],
  admin: ['name', 'email', 'phone'],
};

// @desc    Update the signed-in user's own profile
// @route   PUT /api/auth/profile
// @access  Private
export const updateUserProfile = async (req, res, next) => {
  try {
    const Model = req.user instanceof Admin ? Admin : User;
    const account = await Model.findById(req.user._id);
    if (!account) {
      res.status(404);
      throw new Error('User not found');
    }

    const body = req.body || {};
    const fail = (message) => {
      res.status(400);
      throw new Error(message);
    };

    for (const field of SELF_EDITABLE[Model === Admin ? 'admin' : 'user']) {
      if (body[field] === undefined) continue;
      if (body[field] !== null && typeof body[field] !== 'string') fail(`${field} must be text`);
      const value = (body[field] ?? '').trim();

      if (field === 'name') {
        if (!value) fail('Name cannot be empty');
        account.name = value;
      } else if (field === 'email') {
        const email = value.toLowerCase();
        if (email && email !== String(account.email || '').toLowerCase() && (await emailInUse(email, account._id))) {
          fail('This email is already registered to another account.');
        }
        account.email = email || undefined;
      } else if (field === 'phone') {
        if (value) {
          const local = localMobile(value);
          if (!local) fail('Please enter a valid 10-digit mobile number');
          if (await phoneInUse(value, account._id)) fail('This number is already registered to another account.');
          account.phone = local;
        } else {
          account.phone = undefined;
        }
      } else if (field === 'classId') {
        const nc = normClass(value);
        if (!nc) fail('Please choose a class from 1 to 12');
        account.classId = nc;
      } else if (field === 'board') {
        if (!value) fail('Please choose a board');
        account.board = value;
      } else {
        account[field] = value;
      }
    }

    if (!account.email && !account.phone) fail('Keep an email or a mobile number so you can still sign in.');

    await account.save();
    res.json(profileOf(account));
  } catch (error) {
    next(error);
  }
};

const FCM_DEVICE_TYPES = ['android', 'ios', 'web'];

// @desc    Save (or refresh) the FCM device token for the logged-in user
// @route   POST /api/auth/fcm-token
// @access  Private
export const saveFcmToken = async (req, res, next) => {
  try {
    const { fcmToken, deviceType = 'android' } = req.body;

    if (!fcmToken || typeof fcmToken !== 'string') {
      res.status(400);
      throw new Error('fcmToken is required');
    }
    if (!FCM_DEVICE_TYPES.includes(deviceType)) {
      res.status(400);
      throw new Error('deviceType must be one of: ' + FCM_DEVICE_TYPES.join(', '));
    }

    // A device token belongs to one account at a time: detach it from everyone first
    await Promise.all([User, Admin].map((Model) =>
      Model.updateMany({ 'fcmTokens.token': fcmToken }, { $pull: { fcmTokens: { token: fcmToken } } })
    ));

    const Model = req.user.role === 'admin' ? Admin : User;
    await Model.updateOne(
      { _id: req.user._id },
      { $push: { fcmTokens: { token: fcmToken, deviceType, updatedAt: new Date() } } }
    );

    res.json({ message: 'FCM token saved' });
  } catch (error) {
    next(error);
  }
};

// @desc    Remove an FCM device token (call on logout)
// @route   DELETE /api/auth/fcm-token
// @access  Private
export const removeFcmToken = async (req, res, next) => {
  try {
    const { fcmToken } = req.body;
    if (!fcmToken) {
      res.status(400);
      throw new Error('fcmToken is required');
    }

    const Model = req.user.role === 'admin' ? Admin : User;
    await Model.updateOne({ _id: req.user._id }, { $pull: { fcmTokens: { token: fcmToken } } });

    res.json({ message: 'FCM token removed' });
  } catch (error) {
    next(error);
  }
};

// Mobile OTP login has no SMS provider yet. The only supported mode is a LOCAL DEVELOPMENT
// one: with ENABLE_DEV_OTP=true every registered number accepts the fixed code below.
// That means anyone who knows a phone number can log in as that user, so it is refused
// outright when NODE_ENV=production, whatever the flag says. With the flag off (the
// default) both endpoints refuse too.
const DEV_OTP_CODE = '1234';
let devOtpWarned = false;
let devOtpProdWarned = false;
const devOtpEnabled = () => {
  if (process.env.ENABLE_DEV_OTP !== 'true') return false;
  if (process.env.NODE_ENV === 'production') {
    if (!devOtpProdWarned) {
      devOtpProdWarned = true;
      console.error('ENABLE_DEV_OTP=true is ignored because NODE_ENV=production: a fixed OTP would let anyone sign in to any account. Remove the flag from this server\'s .env.');
    }
    return false;
  }
  if (!devOtpWarned) {
    devOtpWarned = true;
    console.warn(`WARNING: ENABLE_DEV_OTP is on — every mobile number accepts OTP ${DEV_OTP_CODE}. Never use this in production.`);
  }
  return true;
};
const OTP_UNAVAILABLE = 'Mobile OTP login is not available yet. Please log in with your password.';

const findUserByPhone = (phone) => User.findOne({ phone: { $in: phoneVariants(phone) } });

// @desc    Send OTP to user mobile (dev mode only — no SMS is actually sent)
// @route   POST /api/auth/send-otp
// @access  Public
export const sendOTP = async (req, res, next) => {
  if (!devOtpEnabled()) return res.status(501).json({ message: OTP_UNAVAILABLE });

  try {
    const { phone } = req.body;
    if (!phone || typeof phone !== 'string') {
      res.status(400);
      throw new Error('Please enter your mobile number');
    }
    const user = await findUserByPhone(phone);
    if (!user) {
      res.status(404);
      throw new Error('No account found with this mobile number. Please sign up first.');
    }
    res.json({ success: true, message: 'OTP sent successfully to your mobile number' });
  } catch (error) {
    next(error);
  }
};

// @desc    Verify OTP & Authenticate (dev mode only — accepts the fixed code)
// @route   POST /api/auth/verify-otp
// @access  Public
export const verifyOTP = async (req, res, next) => {
  if (!devOtpEnabled()) return res.status(501).json({ message: OTP_UNAVAILABLE });

  try {
    const { phone, otp } = req.body;
    if (!phone || typeof phone !== 'string' || !otp) {
      res.status(400);
      throw new Error('Please provide both mobile number and OTP');
    }
    // Same message for "wrong code" and "unknown number" so this can't be used to probe numbers
    const user = String(otp) === DEV_OTP_CODE ? await findUserByPhone(phone) : null;
    if (!user) {
      res.status(401);
      throw new Error('Invalid OTP. Please try again.');
    }
    if (isInactive(user)) return res.status(403).json(ACCOUNT_INACTIVE);
    res.json({ ...profileOf(user), token: generateToken(user._id) });
  } catch (error) {
    next(error);
  }
};
