const User = require('../models/User');
const Session = require('../models/Session');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { hashPassword } = require('../utils/password');
const recordAudit = require('../utils/audit');

const ROLES = ['admin', 'manager', 'cashier'];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();

const listUsers = asyncHandler(async (req, res) => {
  // Customers have their own sign-in flow and are not part of team management.
  const users = await User.find({ role: { $in: ROLES } })
    .sort({ createdAt: 1 })
    .limit(500)
    .lean();

  res.json({ success: true, data: users });
});

const createUser = asyncHandler(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = normalizeEmail(req.body?.email);
  const password = req.body?.password;
  const role = ROLES.includes(req.body?.role) ? req.body.role : 'cashier';

  if (name.length < 2 || name.length > 80) {
    throw new ApiError(400, 'Name must be between 2 and 80 characters.');
  }
  if (!EMAIL_PATTERN.test(email) || email.length > 160) {
    throw new ApiError(400, 'Please enter a valid email address.');
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw new ApiError(400, 'Password must be between 8 and 128 characters.');
  }

  const existing = await User.exists({ email });
  if (existing) {
    throw new ApiError(409, 'An account with that email already exists.');
  }

  const user = await User.create({
    name,
    email,
    passwordHash: await hashPassword(password),
    role,
  });

  await recordAudit(req, {
    action: 'user.create',
    entityType: 'User',
    entityId: user._id,
    description: `Created ${user.role} account for ${user.name} (${user.email})`,
    metadata: { role: user.role },
  });

  res.status(201).json({
    success: true,
    message: `${user.name} can now sign in as ${user.role}.`,
    data: user,
  });
});

const updateUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new ApiError(404, 'User not found.');

  const isSelf = String(user._id) === String(req.user._id);
  const nextRole = req.body?.role;
  const nextActive = req.body?.isActive;

  if (nextRole !== undefined && !ROLES.includes(nextRole)) {
    throw new ApiError(400, 'Role must be admin, manager or cashier.');
  }

  if (isSelf && ((nextRole && nextRole !== user.role) || nextActive === false)) {
    throw new ApiError(400, 'You cannot change your own role or deactivate your own account.');
  }

  const removesAdmin =
    user.role === 'admin' &&
    user.isActive &&
    ((nextRole && nextRole !== 'admin') || nextActive === false);

  if (removesAdmin) {
    const otherAdmins = await User.countDocuments({
      _id: { $ne: user._id },
      role: 'admin',
      isActive: true,
    });
    if (otherAdmins === 0) {
      throw new ApiError(400, 'At least one active administrator is required.');
    }
  }

  const previousRole = user.role;
  const previousActive = user.isActive;

  if (nextRole !== undefined) user.role = nextRole;
  if (nextActive !== undefined) user.isActive = Boolean(nextActive);

  await user.save();

  if (!user.isActive) {
    await Session.deleteMany({ user: user._id }).catch(() => {});
  }

  const changes = [];
  if (previousRole !== user.role) changes.push(`role ${previousRole} → ${user.role}`);
  if (previousActive !== user.isActive) {
    changes.push(user.isActive ? 'account reactivated' : 'account deactivated');
  }

  await recordAudit(req, {
    action: 'user.update',
    entityType: 'User',
    entityId: user._id,
    description: `${user.name} (${user.email}) updated${
      changes.length ? `: ${changes.join(', ')}` : ''
    }`,
    metadata: {
      previousRole,
      role: user.role,
      previousActive,
      isActive: user.isActive,
    },
  });

  res.json({
    success: true,
    message: 'User updated.',
    data: user,
  });
});

module.exports = { listUsers, createUser, updateUser };
