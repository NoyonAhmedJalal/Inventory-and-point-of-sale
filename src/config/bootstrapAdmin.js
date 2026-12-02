const User = require('../models/User');
const { hashPassword } = require('../utils/password');

/**
 * Creates the administrator from ADMIN_EMAIL / ADMIN_PASSWORD the first time
 * the app runs against an empty users collection. Existing accounts are never
 * modified, so restarting the server cannot reset a changed password.
 */
const ensureInitialAdmin = async () => {
  const total = await User.estimatedDocumentCount();
  if (total > 0) return;

  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || '');

  if (!email || !password) {
    console.warn(
      '[auth] no users exist yet; the first account created from the sign-up page will become the administrator'
    );
    return;
  }

  if (password.length < 8) {
    console.warn('[auth] ADMIN_PASSWORD must be at least 8 characters; skipping admin bootstrap');
    return;
  }

  await User.create({
    name: 'Administrator',
    email,
    passwordHash: await hashPassword(password),
    role: 'admin',
  });

  console.log(`[auth] created initial administrator account: ${email}`);
};

module.exports = ensureInitialAdmin;
