'use strict';
const crypto = require('node:crypto');

const ROLES = ['owner', 'manager', 'viewer'];

const PERMISSIONS = {
  owner: ['read', 'write', 'settings', 'users', 'admin'],
  manager: ['read', 'write'],
  viewer: ['read'],
};

function can(role, permission) {
  return (PERMISSIONS[role] || []).includes(permission);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  return 'scrypt$' + salt.toString('hex') + '$' + key.toString('hex');
}

function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  const key = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  if (expected.length !== key.length) return false;
  return crypto.timingSafeEqual(key, expected);
}

// A fixed hash used when the email is unknown, so a failed login costs the same either way.
const DUMMY_HASH = hashPassword('ratepulse-dummy-password');

function newToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

const SESSION_DAYS = 14;

function startSession(db, userId) {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  db.prepare('INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?,?,?)')
    .run(userId, tokenHash(token), expires);
  return { token: token, expires: expires };
}

function sessionUser(db, token) {
  if (!token) return null;
  const row = db.prepare(
    'SELECT u.*, b.name AS business_name, b.currency, b.tz ' +
    'FROM sessions s JOIN users u ON u.id = s.user_id JOIN businesses b ON b.id = u.business_id ' +
    "WHERE s.token_hash = ? AND s.expires_at > datetime('now')"
  ).get(tokenHash(token));
  if (!row || !row.active) return null;
  return row;
}

function endSession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
}

module.exports = {
  ROLES, PERMISSIONS, can, hashPassword, verifyPassword, DUMMY_HASH,
  startSession, sessionUser, endSession, newToken, tokenHash, SESSION_DAYS,
};
