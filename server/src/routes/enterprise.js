'use strict';

const { HttpError, sendJson, readJson } = require('../http');
const {
  nowISO, parseJSON, getMembership, enterpriseMembers, requireUser, requireActiveEnterpriseOwner,
  isAdminUser, getUserByIdentifier, isActiveEnterpriseMember
} = require('../context');
const { cancelUserPendingInvitesAndJoins, getEnterpriseMembership } = require('../services/membership');
const { priceInsights } = require('../services/pricing');
const v = require('../validate');

function ownOffers(db, enterpriseId) {
  const rows = db.all(`
    SELECT o.*, s.name AS supplier_name, s.status AS supplier_status, s.city AS supplier_city
    FROM offers o JOIN suppliers s ON s.id = o.supplier_id
    WHERE o.enterprise_id = ? ORDER BY o.updated_at DESC, o.created_at DESC
  `, enterpriseId);
  return priceInsights(db, rows.map((row) => ({
    ...row,
    images: parseJSON(row.images, [])
  })));
}

function enterpriseOverview(db, userRow) {
  const m = getMembership(db, userRow.id);
  if (!m) throw new HttpError(403, '当前账号未加入企业');
  const enterprise = db.get('SELECT * FROM enterprises WHERE id = ?', m.enterprise_id);
  if (!enterprise) throw new HttpError(404, '企业信息不存在');
  const active = m.status === 'active' && enterprise.status === 'active';
  const base = {
    active,
    membership: {
      id: m.id,
      enterpriseId: m.enterprise_id,
      status: m.status,
      role: m.role,
      primary: enterprise.primary_user_id === userRow.id,
      joinedAt: m.joined_at
    },
    enterprise: {
      id: enterprise.id,
      name: enterprise.name,
      creditCode: enterprise.credit_code,
      city: enterprise.city,
      contactName: enterprise.contact_name,
      contactPhone: enterprise.contact_phone,
      status: enterprise.status,
      creditScore: enterprise.credit_score,
      primaryUserId: enterprise.primary_user_id,
      rejectReason: enterprise.reject_reason,
      createdBy: enterprise.created_by,
      createdAt: enterprise.created_at
    },
    canManage: active && !isAdminUser(userRow)
  };
  if (!active) return base;

  const members = enterpriseMembers(db, enterprise.id).map((row) => ({
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    city: row.city,
    status: row.status,
    role: row.role,
    primary: row.id === enterprise.primary_user_id,
    joined_at: row.joined_at
  }));

  const joinRequests = db.all(`
    SELECT jr.id, jr.message, jr.created_at, u.id AS user_id, u.name, u.phone, u.email, u.city
    FROM join_requests jr JOIN users u ON u.id = jr.user_id
    WHERE jr.enterprise_id = ? AND jr.status = 'pending' ORDER BY jr.created_at ASC
  `, enterprise.id);

  const exitRequests = db.all(`
    SELECT er.id, er.reason, er.created_at, u.id AS user_id, u.name, u.phone, u.email
    FROM exit_requests er JOIN users u ON u.id = er.user_id
    WHERE er.enterprise_id = ? AND er.status = 'pending' ORDER BY er.created_at ASC
  `, enterprise.id);

  const invitations = db.all(`
    SELECT i.id, i.note, i.created_at, u.id AS target_user_id, u.name, u.phone, u.email, inviter.name AS inviter_name
    FROM invitations i
    JOIN users u ON u.id = i.target_user_id
    JOIN users inviter ON inviter.id = i.inviter_id
    WHERE i.enterprise_id = ? AND i.status = 'pending' ORDER BY i.created_at DESC
  `, enterprise.id);

  const suppliers = db.all(`
    SELECT s.*, (SELECT COUNT(*) FROM offers o WHERE o.supplier_id = s.id AND o.status IN ('pending_review','active')) AS live_offer_count
    FROM suppliers s WHERE s.enterprise_id = ? ORDER BY s.status = 'active' DESC, s.created_at DESC
  `, enterprise.id).map((row) => ({
    ...row,
    categories: parseJSON(row.categories, []),
    certifications: parseJSON(row.certifications, []),
    live_offer_count: Number(row.live_offer_count || 0)
  }));

  const offers = ownOffers(db, enterprise.id);

  const myExit = db.get("SELECT id, reason, status, created_at FROM exit_requests WHERE user_id = ? AND status = 'pending'", userRow.id) || null;

  const counts = {
    projects: Number(db.get('SELECT COUNT(*) AS c FROM projects WHERE enterprise_id = ?', enterprise.id).c),
    suppliers: suppliers.filter((s) => s.status === 'active').length,
    offers: offers.filter((o) => o.status === 'active').length,
    quotes: Number(db.get('SELECT COUNT(*) AS c FROM quotes WHERE enterprise_id = ?', enterprise.id).c),
    locks: Number(db.get('SELECT COUNT(*) AS c FROM locks WHERE enterprise_id = ?', enterprise.id).c)
  };

  return { ...base, members, joinRequests, exitRequests, invitations, suppliers, offers, counts, myExitRequest: myExit };
}

function registerRoutes(router) {
  router.get('/api/enterprise/overview', async (ctx) => {
    const user = requireUser(ctx);
    sendJson(ctx.res, 200, enterpriseOverview(ctx.db, user));
  });

  router.post('/api/enterprise/invitations', async (ctx) => {
    const { db, req, res } = ctx;
    const { user, membership } = requireActiveEnterpriseOwner(ctx);
    const body = await readJson(req);
    const identifier = v.text(body.identifier, { label: '手机号或邮箱', required: true, max: 120 });
    const note = v.text(body.note, { label: '邀请说明', max: 200 });
    const target = getUserByIdentifier(db, identifier);
    if (!target) throw new HttpError(404, '未找到该手机号或邮箱对应的账号，请对方先注册个人账号');
    if (target.id === user.id) throw new HttpError(400, '不能邀请自己');
    if (isAdminUser(target)) throw new HttpError(409, '管理员账号不能加入企业');
    if (getEnterpriseMembership(db, target.id)) throw new HttpError(409, '对方已加入其他企业，需先退出后才能接受邀请');
    if (db.get("SELECT id FROM invitations WHERE enterprise_id = ? AND target_user_id = ? AND status = 'pending'", membership.enterprise_id, target.id)) {
      throw new HttpError(409, '已向该账号发送过待处理邀请');
    }
    if (db.get("SELECT id FROM join_requests WHERE enterprise_id = ? AND user_id = ? AND status = 'pending'", membership.enterprise_id, target.id)) {
      throw new HttpError(409, '对方已提交加入申请，请直接在成员审批中处理');
    }
    db.run(
      "INSERT INTO invitations (enterprise_id, inviter_id, target_user_id, note, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)",
      membership.enterprise_id, user.id, target.id, note, nowISO()
    );
    sendJson(res, 200, { ok: true, message: `已向 ${target.name} 发送企业邀请` });
  });

  router.post('/api/enterprise/invitations/:id/cancel', async (ctx) => {
    const { db, res } = ctx;
    const { membership } = requireActiveEnterpriseOwner(ctx);
    const id = Number(ctx.params.id);
    const invite = db.get('SELECT * FROM invitations WHERE id = ? AND enterprise_id = ?', id, membership.enterprise_id);
    if (!invite) throw new HttpError(404, '邀请记录不存在');
    if (invite.status !== 'pending') throw new HttpError(409, '该邀请已处理');
    db.run("UPDATE invitations SET status = 'cancelled', responded_at = ? WHERE id = ?", nowISO(), id);
    sendJson(res, 200, { ok: true, message: '已撤回邀请' });
  });

  router.post('/api/enterprise/join-requests/:id/approve', async (ctx) => {
    const { db, res } = ctx;
    const { user, membership } = requireActiveEnterpriseOwner(ctx);
    const id = Number(ctx.params.id);
    const request = db.get('SELECT * FROM join_requests WHERE id = ? AND enterprise_id = ?', id, membership.enterprise_id);
    if (!request) throw new HttpError(404, '加入申请不存在');
    if (request.status !== 'pending') throw new HttpError(409, '该申请已处理');
    const target = db.get('SELECT * FROM users WHERE id = ?', request.user_id);
    if (!target) throw new HttpError(404, '申请人账号不存在');
    if (isAdminUser(target)) throw new HttpError(409, '管理员账号不能加入企业');
    if (getEnterpriseMembership(db, target.id)) throw new HttpError(409, '对方已加入其他企业，无法重复加入');
    const now = nowISO();
    db.transaction(() => {
      db.run(
        "INSERT INTO enterprise_members (enterprise_id, user_id, role, status, created_at, joined_at) VALUES (?, ?, 'owner', 'active', ?, ?)",
        membership.enterprise_id, target.id, now, now
      );
      cancelUserPendingInvitesAndJoins(db, target.id, membership.enterprise_id);
      db.run("UPDATE join_requests SET status = 'approved', reviewed_by = ?, reviewed_at = ? WHERE id = ?", user.id, now, id);
    });
    sendJson(res, 200, { ok: true, message: `已同意 ${target.name} 加入企业` });
  });

  router.post('/api/enterprise/join-requests/:id/reject', async (ctx) => {
    const { db, res } = ctx;
    const { user, membership } = requireActiveEnterpriseOwner(ctx);
    const id = Number(ctx.params.id);
    const request = db.get('SELECT * FROM join_requests WHERE id = ? AND enterprise_id = ?', id, membership.enterprise_id);
    if (!request) throw new HttpError(404, '加入申请不存在');
    if (request.status !== 'pending') throw new HttpError(409, '该申请已处理');
    db.run("UPDATE join_requests SET status = 'rejected', reviewed_by = ?, reviewed_at = ? WHERE id = ?", user.id, nowISO(), id);
    sendJson(res, 200, { ok: true, message: '已拒绝加入申请' });
  });

  router.post('/api/enterprise/exit-requests/:id/approve', async (ctx) => {
    const { db, res } = ctx;
    const { user, membership } = requireActiveEnterpriseOwner(ctx);
    const id = Number(ctx.params.id);
    const request = db.get('SELECT * FROM exit_requests WHERE id = ? AND enterprise_id = ?', id, membership.enterprise_id);
    if (!request) throw new HttpError(404, '退出申请不存在');
    if (request.status !== 'pending') throw new HttpError(409, '该申请已处理');
    if (request.user_id === user.id) throw new HttpError(409, '退出申请需由其他企业负责人审批');
    const enterprise = db.get('SELECT * FROM enterprises WHERE id = ?', membership.enterprise_id);
    if (enterprise.primary_user_id === request.user_id) throw new HttpError(409, '第一负责人退出前需先转交第一负责人');
    const target = db.get('SELECT * FROM enterprise_members WHERE user_id = ? AND enterprise_id = ?', request.user_id, membership.enterprise_id);
    if (!target) throw new HttpError(409, '该成员已不在企业内');
    const now = nowISO();
    db.transaction(() => {
      db.run('DELETE FROM enterprise_members WHERE id = ?', target.id);
      db.run("UPDATE exit_requests SET status = 'approved', reviewed_by = ?, reviewed_at = ? WHERE id = ?", user.id, now, id);
      db.run("UPDATE join_requests SET status = 'cancelled', reviewed_at = ? WHERE user_id = ? AND status = 'pending'", now, request.user_id);
    });
    sendJson(res, 200, { ok: true, message: '已同意退出，该成员恢复个人身份' });
  });

  router.post('/api/enterprise/exit-requests/:id/reject', async (ctx) => {
    const { db, res } = ctx;
    const { user, membership } = requireActiveEnterpriseOwner(ctx);
    const id = Number(ctx.params.id);
    const request = db.get('SELECT * FROM exit_requests WHERE id = ? AND enterprise_id = ?', id, membership.enterprise_id);
    if (!request) throw new HttpError(404, '退出申请不存在');
    if (request.status !== 'pending') throw new HttpError(409, '该申请已处理');
    if (request.user_id === user.id) throw new HttpError(409, '不能审批自己的退出申请');
    db.run("UPDATE exit_requests SET status = 'rejected', reviewed_by = ?, reviewed_at = ? WHERE id = ?", user.id, nowISO(), id);
    sendJson(res, 200, { ok: true, message: '已拒绝退出申请' });
  });

  router.post('/api/enterprise/transfer-primary', async (ctx) => {
    const { db, req, res } = ctx;
    const { user, membership } = requireActiveEnterpriseOwner(ctx);
    const body = await readJson(req);
    const targetUserId = v.number(body.userId, { label: '目标负责人', min: 1, integer: true });
    const enterprise = db.get('SELECT * FROM enterprises WHERE id = ?', membership.enterprise_id);
    if (!enterprise) throw new HttpError(404, '企业不存在');
    if (enterprise.primary_user_id !== user.id) throw new HttpError(403, '只有当前第一负责人可以转交第一负责人');
    if (targetUserId === user.id) throw new HttpError(400, '不能转交给自己');
    if (!isActiveEnterpriseMember(db, targetUserId, enterprise.id)) throw new HttpError(409, '目标账号不是本企业已生效的负责人');
    db.run('UPDATE enterprises SET primary_user_id = ?, updated_at = ? WHERE id = ?', targetUserId, nowISO(), enterprise.id);
    sendJson(res, 200, { ok: true, message: '第一负责人已转交；原第一负责人现为普通企业负责人' });
  });
}

module.exports = { registerRoutes, enterpriseOverview };
