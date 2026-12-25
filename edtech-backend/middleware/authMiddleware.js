import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Admin from '../models/Admin.js';
import { isInactive, ACCOUNT_INACTIVE } from '../utils/accountStatus.js';

export const protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    try {
      // Get token from header
      token = req.headers.authorization.split(' ')[1];

      // Verify token
      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      // Get user from the token, checking both Admin and User collections
      let user = await Admin.findById(decoded.id).select('-password');
      if (!user) {
        user = await User.findById(decoded.id).select('-password');
      }
      req.user = user;

      if (!req.user) {
        return res.status(401).json({ message: 'Not authorized, user not found' });
      }
      // A deactivated, suspended or blocked account loses access at once, even with a
      // token issued before the admin acted. The code lets the app end the session.
      if (isInactive(req.user)) {
        return res.status(403).json(ACCOUNT_INACTIVE);
      }

      next();
    } catch (error) {
      console.error(error);
      return res.status(401).json({ message: 'Not authorized, token failed' });
    }
  } else {
    return res.status(401).json({ message: 'Not authorized, no token' });
  }
};

// Middleware to restrict access to specific roles
export const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        message: `User role '${req.user?.role || 'none'}' is not authorized to access this route`
      });
    }
    next();
  };
};

// Attaches req.user when a valid token is sent; anonymous requests continue without one.
// Used for public reads that personalise when signed in. Never falls back to a default secret.
export const optionalAuth = async (req, res, next) => {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ') && process.env.JWT_SECRET) {
    try {
      const decoded = jwt.verify(header.split(' ')[1], process.env.JWT_SECRET);
      const user = (await Admin.findById(decoded.id).select('-password')) || (await User.findById(decoded.id).select('-password'));
      if (user && !isInactive(user)) req.user = user;
    } catch {
      // invalid/expired token: treat as anonymous
    }
  }
  next();
};

// Signed-in admin only.
export const adminOnly = [protect, authorize('admin')];
