const crypto = require('crypto');
const Session = require('../models/Session');

const SESSION_COOKIE = 'stockflow_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const parseCookies = (header = '') => {
  const cookies = {};

  for (const part of String(header).split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;

    const name = part.slice(0, separator).trim();
    if (!name) continue;

    const rawValue = part.slice(separator + 1).trim();
    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }

  return cookies;
};

const getSessionToken = (req) => parseCookies(req.headers.cookie)[SESSION_COOKIE] || null;

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: SESSION_TTL_MS,
});

const startSession = async (req, res, userId) => {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await Session.create({
    tokenHash: hashToken(token),
    user: userId,
    expiresAt,
    userAgent: String(req.get('user-agent') || '').slice(0, 220),
    ip: String(req.ip || '').slice(0, 60),
  });

  res.cookie(SESSION_COOKIE, token, cookieOptions());
  return token;
};

const endSession = async (req, res) => {
  const token = getSessionToken(req);

  if (token) {
    await Session.deleteOne({ tokenHash: hashToken(token) }).catch(() => {});
  }

  const { maxAge, ...clearOptions } = cookieOptions();
  res.clearCookie(SESSION_COOKIE, clearOptions);
};

module.exports = {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  hashToken,
  getSessionToken,
  startSession,
  endSession,
};
