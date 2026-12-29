'use strict';

const config = require('./config');
const { HttpError } = require('./http');
const { normalizeEmail } = require('./security');

function nowISO() {
  return new Date().toISOString();
}

function parseJSON(text, fallback) {
  if (text === null || text === undefined || text === '') return fallback;
  try { return JSON.parse(text); } catch (_) { return fallback; }
}

function isSuperIdentifier(identifier) {
  return config.superAdminIdentifiers.has(String(identifier || '').trim().toLowerCase());
}

function getUserByIdentifier(db, identifier) {
  const raw = String(identifier || '').trim();
  if (!raw) return null;
  if (raw.includes('@')) return db.get('SELECT * FROM users WHERE email = ? COLLATE NOCASE', normalizeEmail(raw));
  return db.get('SELECT * FROM users WHERE phone = ?', raw);
}

function getMembership(db, userId) {
  return db.get(`
    SELECT em.id, em.enterprise_id, em.user_id, em.role, em.status, em.created_at AS member_created_at,
           em.joined_at, e.name AS enterprise_name, e.credit_code AS enterprise_credit_code,
           e.city AS enterprise_city, e.status AS enterprise_status, e.credit_score AS enterprise_score,
           e.primary_user_id, e.reject_reason AS enterprise_reject_reason, e.created_by AS enterprise_created_by
    FROM enterprise_members em
    JOIN enterprises e ON e.id = em.enterprise_id
    WHERE em.user_id = ?
  `, userId);
}

function membershipView(m, userId) {
  if (!m) return { membership: null, enterprise: null };
  const active = m.status === 'active' && m.enterprise_status === 'active';
  return {
    membership: {
      id: m.id,
      enterpriseId: m.enterprise_id,
      status: m.status,
      role: m.role,
      active,
      primary: m.primary_user_id === userId,
      joinedAt: m.joined_at
    },
    enterprise: {
      id: m.enterprise_id,
      name: m.enterprise_name,
      creditCode: m.enterprise_credit_code,
      city: m.enterprise_city,
      status: m.enterprise_status,
      creditScore: m.enterprise_score,
      primaryUserId: m.primary_user_id,
      rejectReason: m.enterprise_reject_reason,
      createdBy: m.enterprise_created_by
    }
  };
}

function userRole(db, row) {
  if (!row) return 'guest';
  if (row.is_super_admin) return 'super_admin';
  if (row.is_admin) return 'platform_admin';
  const m = getMembership(db, row.id);
  if (m && m.status === 'active' && m.enterprise_status === 'active') return 'enterprise_owner';
  return 'individual';
}

function decorateUser(db, row) {
  if (!row) return null;
  const m = getMembership(db, row.id);
  const { membership, enterprise } = membershipView(m, row.id);
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    city: row.city,
    role: userRole(db, row),
    isAdmin: Boolean(row.is_admin),
    isSuperAdmin: Boolean(row.is_super_admin),
    adminRequestStatus: row.admin_request_status,
    createdAt: row.created_at,
    membership,
    enterprise
  };
}

function isActiveEnterpriseMember(db, userId, enterpriseId) {
  const m = getMembership(db, userId);
  return Boolean(m && m.enterprise_id === enterpriseId && m.status === 'active' && m.enterprise_status === 'active');
}

function isAdminUser(user) {
  return Boolean(user && (user.is_admin || user.is_super_admin));
}

function requireUser(ctx) {
  if (!ctx.user) throw new HttpError(401, '请先登录');
  return ctx.user;
}

function requireAdmin(ctx) {
  const user = requireUser(ctx);
  if (!isAdminUser(user)) throw new HttpError(403, '需要平台管理员权限');
  return user;
}

function requireSuperAdmin(ctx) {
  const user = requireUser(ctx);
  if (!user.is_super_admin) throw new HttpError(403, '需要总管理权限');
  return user;
}

function requireActiveEnterpriseOwner(ctx) {
  const user = requireUser(ctx);
  if (isAdminUser(user)) throw new HttpError(403, '管理员账号不能使用企业功能');
  const m = getMembership(ctx.db, user.id);
  if (!m) throw new HttpError(403, '当前账号未加入企业');
  if (m.status !== 'active' || m.enterprise_status !== 'active') {
    throw new HttpError(403, '企业尚未通过平台审核，企业功能暂不可用');
  }
  return { user, membership: m };
}

function enterpriseMembers(db, enterpriseId) {
  return db.all(`
    SELECT u.id, u.name, u.phone, u.email, u.city, em.status, em.role, em.joined_at, em.created_at AS member_created_at
    FROM enterprise_members em
    JOIN users u ON u.id = em.user_id
    WHERE em.enterprise_id = ?
    ORDER BY em.created_at ASC
  `, enterpriseId);
}

function projectOwnerAccess(db, project, user) {
  if (!user || !project) return false;
  if (project.enterprise_id) return isActiveEnterpriseMember(db, user.id, project.enterprise_id);
  return project.owner_user_id === user.id;
}

function canViewProject(db, project, user) {
  if (!user || !project) return false;
  if (project.status === 'active') return true;
  if (isAdminUser(user)) return true;
  return projectOwnerAccess(db, project, user);
}

function bookkeepingColumns() {
  return ['created_at', 'updated_at'];
}

module.exports = {
  nowISO,
  parseJSON,
  isSuperIdentifier,
  getUserByIdentifier,
  getMembership,
  membershipView,
  userRole,
  decorateUser,
  isActiveEnterpriseMember,
  isAdminUser,
  requireUser,
  requireAdmin,
  requireSuperAdmin,
  requireActiveEnterpriseOwner,
  enterpriseMembers,
  projectOwnerAccess,
  canViewProject,
  bookkeepingColumns
};
