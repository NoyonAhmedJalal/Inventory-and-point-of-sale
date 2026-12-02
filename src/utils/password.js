const crypto = require('crypto');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const KEY_LENGTH = 64;
const SALT_BYTES = 16;
const PREFIX = 'scrypt';

/**
 * Hashes a password with scrypt. The salt is stored alongside the hash so
 * verification does not need any external secret.
 */
const hashPassword = async (password) => {
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  const derived = await scrypt(String(password), salt, KEY_LENGTH);
  return `${PREFIX}$${salt}$${derived.toString('hex')}`;
};

const verifyPassword = async (password, storedHash) => {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== PREFIX) return false;

  const [, salt, hash] = parts;
  if (!salt || !hash) return false;

  const expected = Buffer.from(hash, 'hex');
  if (expected.length !== KEY_LENGTH) return false;

  const derived = await scrypt(String(password), salt, KEY_LENGTH);
  return crypto.timingSafeEqual(expected, derived);
};

module.exports = { hashPassword, verifyPassword };
