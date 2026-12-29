'use strict';

const config = require('./config');
const { parseCookies } = require('./http');
const { randomToken, sha256 } = require('./security');
const { isOperatorIdentifier, nowISO } = require('./context');

function syncOperator(db, user) {
  if (!user) return user;
  if (user.is_operator) return user;
  const legacyAdmin = Number(user.is_admin) === 1 || Number(user.is_super_admin) === 1;
  const configured = isOperatorIdentifier(user.phone) || isOperatorIdentifier(user.email) || isOperatorIdentifier(user.account);
  if (!legacyAdmin && !configured) return user;
  db.run('UPDATE users SET is_operator = 1, updated_at = ? WHERE id = ?', nowISO(), user.id);
  return { ...user, is_operator: 1 };
}

function getUserFromRequest(db, req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[config.cookieName];
  if (!token) return null;
  const tokenHash = sha256(token);
  const session = db.get('SELECT token_hash, user_id, expires_at FROM jsq_sessions WHERE token_hash = ?', tokenHash);
  if (!session) return null;
  if (Number(session.expires_at) <= Date.now()) {
    db.run('DELETE FROM jsq_sessions WHERE token_hash = ?', tokenHash);
    return null;
  }
  const user = db.get('SELECT * FROM users WHERE id = ?', session.user_id);
  if (!user) return null;
  return syncOperator(db, user);
}

function cookieHeader(token, maxAgeSeconds) {
  const parts = [
    `${config.cookieName}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (config.cookieSecure) parts.push('Secure');
  return parts.join('; ');
}

function createSession(db, req, res, user) {
  const token = randomToken();
  const tokenHash = sha256(token);
  const maxAge = config.sessionDays * 24 * 3600;
  const expiresAt = Date.now() + maxAge * 1000;
  db.run(
    'INSERT INTO jsq_sessions (token_hash, user_id, expires_at, created_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
    tokenHash, user.id, expiresAt, nowISO(),
    req.headers['x-real-ip'] || req.socket.remoteAddress || '',
    String(req.headers['user-agent'] || '').slice(0, 200)
  );
  res.setHeader('Set-Cookie', cookieHeader(token, maxAge));
}

function clearSession(db, req, res) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[config.cookieName];
  if (token) db.run('DELETE FROM jsq_sessions WHERE token_hash = ?', sha256(token));
  res.setHeader('Set-Cookie', cookieHeader('', 0));
}

function destroyUserSessions(db, userId) {
  db.run('DELETE FROM jsq_sessions WHERE user_id = ?', userId);
}

module.exports = { getUserFromRequest, syncOperator, createSession, clearSession, destroyUserSessions, cookieHeader };
