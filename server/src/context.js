'use strict';

const config = require('./config');
const { HttpError } = require('./http');
const { normalizeEmail } = require('./security');

function nowISO() {
  return new Date().toISOString();
}

function addDaysISO(base, days) {
  const d = base ? new Date(base) : new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

function parseJSON(text, fallback) {
  if (text === null || text === undefined || text === '') return fallback;
  try { return JSON.parse(text); } catch (_) { return fallback; }
}

function isOperatorIdentifier(identifier) {
  return config.operatorIdentifiers.has(String(identifier || '').trim().toLowerCase());
}

function getUserByIdentifier(db, identifier) {
  const raw = String(identifier || '').trim();
  if (!raw) return null;
  if (raw.includes('@')) {
    const email = normalizeEmail(raw);
    return db.get('SELECT * FROM users WHERE email = ? COLLATE NOCASE OR account = ? COLLATE NOCASE LIMIT 1', email, email);
  }
  return db.get('SELECT * FROM users WHERE phone = ? OR account = ? LIMIT 1', raw, raw);
}

function isLegacyAdmin(user) {
  return Boolean(user && (Number(user.is_admin) === 1 || Number(user.is_super_admin) === 1));
}

function isOperatorUser(user) {
  return Boolean(user && (user.is_operator || user.isOperator || isLegacyAdmin(user)));
}

function decorateUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name || user.company_name || '',
    phone: user.phone || '',
    email: user.email || '',
    city: user.city || '',
    isOperator: isOperatorUser(user),
    projectType: user.project_type || 'relaxed',
    vipExpiresAt: user.vip_expires_at || null,
    createdAt: user.created_at
  };
}

function requireUser(ctx) {
  if (!ctx.user) throw new HttpError(401, '请先登录');
  return ctx.user;
}

function requireOperator(ctx) {
  const user = requireUser(ctx);
  if (!isOperatorUser(user)) throw new HttpError(403, '需要平台运营权限');
  return user;
}

function vipActive(user, now = Date.now()) {
  return Boolean(user && user.vip_expires_at && new Date(user.vip_expires_at).getTime() > now);
}

module.exports = {
  nowISO,
  addDaysISO,
  parseJSON,
  isOperatorIdentifier,
  getUserByIdentifier,
  isOperatorUser,
  decorateUser,
  requireUser,
  requireOperator,
  vipActive
};
