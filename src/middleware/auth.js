const Session = require('../models/Session');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getSessionToken, hashToken, SESSION_COOKIE } = require('../utils/session');

const clearSessionCookie = (res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
};

/**
 * Loads the signed-in user from the session cookie and exposes it as
 * `req.user`. Every protected API route runs through this middleware.
 */
const requireAuth = asyncHandler(async (req, res, next) => {
  const token = getSessionToken(req);

  if (!token) {
    throw new ApiError(401, 'Please sign in to continue.');
  }

  const session = await Session.findOne({
    tokenHash: hashToken(token),
    expiresAt: { $gt: new Date() },
  }).populate('user');

  if (!session || !session.user) {
    clearSessionCookie(res);
    throw new ApiError(401, 'Your session has expired. Please sign in again.');
  }

  if (!session.user.isActive) {
    await Session.deleteMany({ user: session.user._id }).catch(() => {});
    clearSessionCookie(res);
    throw new ApiError(403, 'This account has been deactivated. Contact an administrator.');
  }

  req.user = session.user;
  req.authSession = session;
  next();
});

/**
 * Loads the signed-in user when a valid session exists, but never blocks the
 * request. Used by endpoints such as logout where we still want to record who
 * performed the action.
 */
const optionalAuth = asyncHandler(async (req, res, next) => {
  const token = getSessionToken(req);
  if (!token) return next();

  const session = await Session.findOne({
    tokenHash: hashToken(token),
    expiresAt: { $gt: new Date() },
  }).populate('user');

  if (session?.user?.isActive) {
    req.user = session.user;
    req.authSession = session;
  }

  return next();
});

/**
 * Restricts a route to one or more roles. Must run after requireAuth.
 */
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) {
    return next(new ApiError(401, 'Please sign in to continue.'));
  }

  if (!roles.includes(req.user.role)) {
    return next(
      new ApiError(403, 'You do not have permission to perform this action.')
    );
  }

  return next();
};

module.exports = { requireAuth, requireRole, optionalAuth };
