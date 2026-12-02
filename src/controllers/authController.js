const crypto = require('crypto');
const User = require('../models/User');
const Session = require('../models/Session');
const PasswordReset = require('../models/PasswordReset');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const recordAudit = require('../utils/audit');
const { hashPassword, verifyPassword } = require('../utils/password');
const { startSession, endSession } = require('../utils/session');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STAFF_ROLES = ['admin', 'manager', 'cashier'];
const RESET_TTL_MS = 30 * 60 * 1000;

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();
const normalizeName = (value) => String(value || '').trim();
const hashResetToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const validateName = (name) => {
  if (!name || name.length < 2) {
    throw new ApiError(400, 'Please enter your full name.');
  }
  if (name.length > 80) {
    throw new ApiError(400, 'Name cannot exceed 80 characters.');
  }
};

const validateEmail = (email) => {
  if (!EMAIL_PATTERN.test(email) || email.length > 160) {
    throw new ApiError(400, 'Please enter a valid email address.');
  }
};

const validatePassword = (password) => {
  if (typeof password !== 'string' || password.length < 8) {
    throw new ApiError(400, 'Password must be at least 8 characters long.');
  }
  if (password.length > 128) {
    throw new ApiError(400, 'Password cannot exceed 128 characters.');
  }
};

const safeEqual = (left, right) => {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  return (
    leftBuffer.length === rightBuffer.length &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer)
  );
};

const adminSignupConfig = () => ({
  email: normalizeEmail(process.env.ADMIN_EMAIL),
  password: String(process.env.ADMIN_PASSWORD || ''),
});

const publicUser = (user) => {
  const safeUser = user.toJSON();
  delete safeUser.passwordHash;
  return safeUser;
};

const auditFailedLogin = async (req, email, reason) => {
  await recordAudit(req, {
    action: 'auth.login_failed',
    entityType: 'User',
    description: `Failed sign-in attempt for ${email || 'an unknown address'}${reason ? ` (${reason})` : ''}`,
    metadata: { email, reason },
    actor: { name: 'Unknown', email, role: '' },
  });
};

/* =========================================================
   Customer authentication
   ========================================================= */

const registerCustomer = asyncHandler(async (req, res) => {
  const name = normalizeName(req.body?.name);
  const email = normalizeEmail(req.body?.email);
  const password = req.body?.password;

  validateName(name);
  validateEmail(email);
  validatePassword(password);

  const existing = await User.exists({ email });
  if (existing) {
    throw new ApiError(409, 'An account with that email already exists. Please sign in.');
  }

  const user = await User.create({
    name,
    email,
    passwordHash: await hashPassword(password),
    role: 'customer',
  });

  await startSession(req, res, user._id);

  await recordAudit(req, {
    action: 'auth.register',
    entityType: 'User',
    entityId: user._id,
    description: `${user.name} (${user.email}) created a customer account`,
    metadata: { role: 'customer' },
    actor: user,
  });

  res.status(201).json({
    success: true,
    message: 'Account created. You are now signed in.',
    data: publicUser(user),
  });
});

const loginCustomer = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = req.body?.password;

  if (!email || typeof password !== 'string' || !password) {
    throw new ApiError(400, 'Enter your email and password.');
  }

  const user = await User.findOne({ email }).select('+passwordHash');
  const passwordMatches = user ? await verifyPassword(password, user.passwordHash) : false;

  if (!user || !passwordMatches) {
    await auditFailedLogin(req, email);
    throw new ApiError(401, 'Invalid email or password.');
  }

  if (user.role !== 'customer') {
    await auditFailedLogin(req, email, 'staff account used customer sign-in');
    throw new ApiError(
      403,
      'This is a staff account. Please use the staff sign-in page instead.'
    );
  }

  if (!user.isActive) {
    await recordAudit(req, {
      action: 'auth.login_blocked',
      entityType: 'User',
      entityId: user._id,
      description: `Blocked sign-in attempt for deactivated account ${user.email}`,
      actor: user,
    });
    throw new ApiError(403, 'This account has been deactivated. Contact an administrator.');
  }

  user.lastLoginAt = new Date();
  await user.save({ validateBeforeSave: false });

  await startSession(req, res, user._id);

  await recordAudit(req, {
    action: 'auth.login',
    entityType: 'User',
    entityId: user._id,
    description: `${user.name} signed in to the storefront`,
    metadata: { role: user.role },
    actor: user,
  });

  res.json({
    success: true,
    message: `Welcome back, ${user.name.split(' ')[0]}.`,
    data: publicUser(user),
  });
});

/* =========================================================
   Administrator / staff authentication
   ========================================================= */

const registerAdmin = asyncHandler(async (req, res) => {
  const name = normalizeName(req.body?.name);
  const email = normalizeEmail(req.body?.email);
  const password = req.body?.password;
  const adminPassword = req.body?.adminPassword;

  validateName(name);
  validatePassword(password);

  const config = adminSignupConfig();

  if (!config.email || !config.password) {
    throw new ApiError(
      503,
      'Admin sign-up is not configured. Set ADMIN_EMAIL and ADMIN_PASSWORD in the .env file.'
    );
  }

  if (!email || !safeEqual(email, config.email)) {
    throw new ApiError(
      403,
      'Admin sign-up is only allowed with the administrator email configured in .env.'
    );
  }

  if (!adminPassword || !safeEqual(adminPassword, config.password)) {
    throw new ApiError(403, 'The administrator password is incorrect.');
  }

  const existing = await User.findOne({ email });
  if (existing) {
    throw new ApiError(
      409,
      'An account with that email already exists. Please sign in instead.'
    );
  }

  const user = await User.create({
    name,
    email,
    passwordHash: await hashPassword(password),
    role: 'admin',
  });

  await startSession(req, res, user._id);

  await recordAudit(req, {
    action: 'auth.register',
    entityType: 'User',
    entityId: user._id,
    description: `${user.name} (${user.email}) created an administrator account`,
    metadata: { role: 'admin' },
    actor: user,
  });

  res.status(201).json({
    success: true,
    message: 'Administrator account created. You are now signed in.',
    data: publicUser(user),
  });
});

const loginStaff = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = req.body?.password;

  if (!email || typeof password !== 'string' || !password) {
    throw new ApiError(400, 'Enter your email and password.');
  }

  const user = await User.findOne({ email }).select('+passwordHash');
  const passwordMatches = user ? await verifyPassword(password, user.passwordHash) : false;

  if (!user || !passwordMatches) {
    await auditFailedLogin(req, email);
    throw new ApiError(401, 'Invalid email or password.');
  }

  if (user.role === 'customer') {
    await auditFailedLogin(req, email, 'customer account used staff sign-in');
    throw new ApiError(
      403,
      'Customer accounts must sign in on the storefront. Please use the store sign-in page.'
    );
  }

  if (!user.isActive) {
    await recordAudit(req, {
      action: 'auth.login_blocked',
      entityType: 'User',
      entityId: user._id,
      description: `Blocked sign-in attempt for deactivated account ${user.email}`,
      actor: user,
    });
    throw new ApiError(403, 'This account has been deactivated. Contact an administrator.');
  }

  user.lastLoginAt = new Date();
  await user.save({ validateBeforeSave: false });

  await startSession(req, res, user._id);

  await recordAudit(req, {
    action: 'auth.login',
    entityType: 'User',
    entityId: user._id,
    description: `${user.name} signed in`,
    metadata: { role: user.role },
    actor: user,
  });

  res.json({
    success: true,
    message: `Welcome back, ${user.name.split(' ')[0]}.`,
    data: publicUser(user),
  });
});

/* =========================================================
   Shared session & profile
   ========================================================= */

const logout = asyncHandler(async (req, res) => {
  if (req.user) {
    await recordAudit(req, {
      action: 'auth.logout',
      entityType: 'User',
      entityId: req.user._id,
      description: `${req.user.name} signed out`,
      actor: req.user,
    });
  }

  await endSession(req, res);
  res.json({ success: true, message: 'You have been signed out.' });
});

const me = asyncHandler(async (req, res) => {
  res.json({ success: true, data: req.user });
});

const updateProfile = asyncHandler(async (req, res) => {
  const name = normalizeName(req.body?.name);
  const email = normalizeEmail(req.body?.email);

  if (name && (name.length < 2 || name.length > 80)) {
    throw new ApiError(400, 'Name must be between 2 and 80 characters.');
  }
  if (email && (!EMAIL_PATTERN.test(email) || email.length > 160)) {
    throw new ApiError(400, 'Please enter a valid email address.');
  }

  if (email && email !== req.user.email) {
    const existing = await User.exists({ email, _id: { $ne: req.user._id } });
    if (existing) {
      throw new ApiError(409, 'An account with that email already exists.');
    }
    req.user.email = email;
  }

  if (name) req.user.name = name;

  const phone = String(req.body?.phone ?? '').trim();
  const address = String(req.body?.address ?? '').trim();
  const city = String(req.body?.city ?? '').trim();
  const postalCode = String(req.body?.postalCode ?? '').trim();

  if (phone.length > 30) throw new ApiError(400, 'Phone cannot exceed 30 characters.');
  if (address.length > 220) throw new ApiError(400, 'Address cannot exceed 220 characters.');
  if (city.length > 80) throw new ApiError(400, 'City cannot exceed 80 characters.');
  if (postalCode.length > 20) {
    throw new ApiError(400, 'Postal code cannot exceed 20 characters.');
  }

  if (req.body?.phone !== undefined) req.user.phone = phone;
  if (req.body?.address !== undefined) req.user.address = address;
  if (req.body?.city !== undefined) req.user.city = city;
  if (req.body?.postalCode !== undefined) req.user.postalCode = postalCode;

  const currentPassword = req.body?.currentPassword;
  const newPassword = req.body?.newPassword;

  if (newPassword) {
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      throw new ApiError(400, 'New password must be at least 8 characters long.');
    }
    if (newPassword.length > 128) {
      throw new ApiError(400, 'New password cannot exceed 128 characters.');
    }

    const withHash = await User.findById(req.user._id).select('+passwordHash');
    const matches = await verifyPassword(String(currentPassword || ''), withHash.passwordHash);
    if (!matches) {
      throw new ApiError(401, 'Your current password is incorrect.');
    }

    req.user.passwordHash = await hashPassword(newPassword);
    // Sign out every other session after a password change.
    await Session.deleteMany({ user: req.user._id }).catch(() => {});
    await req.user.save();
    await startSession(req, res, req.user._id);

    await recordAudit(req, {
      action: 'auth.password_change',
      entityType: 'User',
      entityId: req.user._id,
      description: `${req.user.name} changed their password`,
      actor: req.user,
    });

    return res.json({
      success: true,
      message: 'Password updated. Other sessions have been signed out.',
      data: req.user,
    });
  }

  await req.user.save();

  await recordAudit(req, {
    action: 'user.profile',
    entityType: 'User',
    entityId: req.user._id,
    description: `${req.user.name} updated their profile`,
    metadata: { email: req.user.email },
    actor: req.user,
  });

  res.json({ success: true, message: 'Profile updated.', data: req.user });
});

/* =========================================================
   Password recovery
   ========================================================= */

/**
 * Issues a single-use password reset token. The response is intentionally
 * identical whether or not the address exists so accounts cannot be probed.
 *
 * Pass `audience: "customer"` to only look at storefront accounts; otherwise
 * only staff accounts are considered. The reset link returns the customer to
 * the storefront and staff to the dashboard.
 *
 * No SMTP provider is configured for this project, so in development the
 * reset link is returned in the response for testing. In production, plug an
 * email provider in here and remove the token from the response.
 */
const forgotPassword = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const audience = req.body?.audience === 'customer' ? 'customer' : 'staff';

  if (!email || email.length > 160) {
    throw new ApiError(400, 'Please enter a valid email address.');
  }

  const roleFilter = audience === 'customer' ? 'customer' : { $in: STAFF_ROLES };
  const user = await User.findOne({ email, isActive: true, role: roleFilter });
  let resetToken = '';
  let resetUrl = '';

  if (user) {
    await PasswordReset.deleteMany({ user: user._id });

    resetToken = crypto.randomBytes(32).toString('base64url');
    await PasswordReset.create({
      tokenHash: hashResetToken(resetToken),
      user: user._id,
      expiresAt: new Date(Date.now() + RESET_TTL_MS),
    });

    const baseUrl = String(
      process.env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:3000'}`
    ).replace(/\/$/, '');
    const resetPath = audience === 'customer' ? '/store.html' : '/';
    resetUrl = `${baseUrl}${resetPath}?resetToken=${encodeURIComponent(resetToken)}`;

    await recordAudit(req, {
      action: 'auth.password_reset_request',
      entityType: 'User',
      entityId: user._id,
      description: `Password reset requested for ${user.email}`,
      metadata: { audience },
      actor: user,
    });
  }

  const payload = {
    success: true,
    message:
      'If an account exists for that email address, a password reset link has been created.',
  };

  // Development helper: surface the link because no email provider is set up.
  if (process.env.NODE_ENV !== 'production' && resetToken) {
    payload.data = {
      resetToken,
      resetUrl,
      expiresInMinutes: Math.round(RESET_TTL_MS / 60000),
    };
  }

  res.json(payload);
});

const resetPassword = asyncHandler(async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const password = req.body?.password;

  if (!token || token.length > 300) {
    throw new ApiError(400, 'That password reset link is invalid.');
  }
  if (typeof password !== 'string' || password.length < 8) {
    throw new ApiError(400, 'Password must be at least 8 characters long.');
  }
  if (password.length > 128) {
    throw new ApiError(400, 'Password cannot exceed 128 characters.');
  }

  const reset = await PasswordReset.findOne({
    tokenHash: hashResetToken(token),
    usedAt: null,
    expiresAt: { $gt: new Date() },
  }).populate('user');

  if (!reset || !reset.user) {
    throw new ApiError(400, 'That password reset link is invalid or has expired.');
  }
  if (!reset.user.isActive) {
    throw new ApiError(403, 'This account has been deactivated. Contact an administrator.');
  }

  reset.user.passwordHash = await hashPassword(password);
  await reset.user.save();

  await Session.deleteMany({ user: reset.user._id }).catch(() => {});

  reset.usedAt = new Date();
  await reset.save();
  await PasswordReset.deleteMany({
    user: reset.user._id,
    _id: { $ne: reset._id },
  }).catch(() => {});

  await recordAudit(req, {
    action: 'auth.password_reset',
    entityType: 'User',
    entityId: reset.user._id,
    description: `${reset.user.name} reset their password with a recovery link`,
    actor: reset.user,
  });

  res.json({
    success: true,
    message: 'Your password has been reset. You can now sign in.',
  });
});

module.exports = {
  registerCustomer,
  loginCustomer,
  registerAdmin,
  loginStaff,
  // Backwards-compatible aliases. Public sign-up always creates a customer and
  // the generic login only accepts staff accounts, so neither can escalate.
  register: registerCustomer,
  login: loginStaff,
  logout,
  me,
  updateProfile,
  forgotPassword,
  resetPassword,
  ROLES: STAFF_ROLES,
};
