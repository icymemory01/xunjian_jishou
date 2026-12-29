'use strict';

const { HttpError, sendJson, readJson } = require('../http');
const { isPhone } = require('../security');
const {
  nowISO, decorateUser, getMembership, isAdminUser, requireUser
} = require('../context');
const { getEnterpriseMembership, cancelUserPendingInvitesAndJoins, deletePendingEnterprise } = require('../services/membership');
const v = require('../validate');

function buildOverview(db, userRow) {
  const user = decorateUser(db, userRow);
  const m = getMembership(db, userRow.id);
  const activeEnterpriseId = m && m.status === 'active' && m.enterprise_status === 'active' ? m.enterprise_id : null;

  const invitations = db.all(`
    SELECT i.id, i.note, i.created_at, e.id AS enterprise_id, e.name AS enterprise_name, e.city AS enterprise_city,
           u.name AS inviter_name
    FROM invitations i
    JOIN enterprises e ON e.id = i.enterprise_id
    JOIN users u ON u.id = i.inviter_id
    WHERE i.target_user_id = ? AND i.status = 'pending' AND e.status = 'active'
    ORDER BY i.created_at DESC
  `, userRow.id);

  const joinRequests = db.all(`
    SELECT jr.id, jr.message, jr.created_at, e.id AS enterprise_id, e.name AS enterprise_name, e.city AS enterprise_city, e.credit_code
    FROM join_requests jr JOIN enterprises e ON e.id = jr.enterprise_id
    WHERE jr.user_id = ? AND jr.status = 'pending' ORDER BY jr.created_at DESC
  `, userRow.id);

  const exitRequests = db.all(`
    SELECT er.id, er.reason, er.created_at, e.id AS enterprise_id, e.name AS enterprise_name
    FROM exit_requests er JOIN enterprises e ON e.id = er.enterprise_id
    WHERE er.user_id = ? AND er.status = 'pending' ORDER BY er.created_at DESC
  `, userRow.id);

  const latestApplication = db.get(
    'SELECT id, reason, status, review_note, created_at, reviewed_at FROM admin_applications WHERE user_id = ? ORDER BY id DESC LIMIT 1',
    userRow.id
  );

  let myProjects;
  if (activeEnterpriseId) {
    myProjects = db.all(`
      SELECT p.id, p.title, p.city, p.stage, p.risk_level, p.status, p.budget, p.deadline, p.created_at,
             e.name AS enterprise_name
      FROM projects p LEFT JOIN enterprises e ON e.id = p.enterprise_id
      WHERE p.owner_user_id = ? OR p.enterprise_id = ?
      ORDER BY p.created_at DESC LIMIT 50
    `, userRow.id, activeEnterpriseId);
  } else {
    myProjects = db.all(`
      SELECT p.id, p.title, p.city, p.stage, p.risk_level, p.status, p.budget, p.deadline, p.created_at,
             NULL AS enterprise_name
      FROM projects p WHERE p.owner_user_id = ? ORDER BY p.created_at DESC LIMIT 50
    `, userRow.id);
  }

  const myClues = db.all(`
    SELECT c.id, c.kind, c.title, c.status, c.admin_note, c.created_at, e.name AS enterprise_name
    FROM clues c LEFT JOIN enterprises e ON e.id = c.enterprise_id
    WHERE c.submitted_by = ? ORDER BY c.created_at DESC LIMIT 30
  `, userRow.id);

  let myQuotes = [];
  if (activeEnterpriseId) {
    myQuotes = db.all(`
      SELECT q.id, q.project_id, q.material_id, q.price, q.quantity, q.delivery_days, q.note, q.updated_at, q.created_at,
             p.title AS project_title, pm.name AS material_name, pm.unit AS material_unit, p.status AS project_status
      FROM quotes q
      JOIN projects p ON p.id = q.project_id
      JOIN project_materials pm ON pm.id = q.material_id
      WHERE q.enterprise_id = ? ORDER BY q.updated_at DESC, q.created_at DESC LIMIT 30
    `, activeEnterpriseId);
  }

  return {
    user,
    invitations,
    joinRequests,
    exitRequests,
    latestAdminApplication: latestApplication || null,
    myProjects,
    myClues,
    myQuotes
  };
}

function registerRoutes(router) {
  router.get('/api/account/overview', async (ctx) => {
    const user = requireUser(ctx);
    sendJson(ctx.res, 200, buildOverview(ctx.db, user));
  });

  router.post('/api/account/admin-apply', async (ctx) => {
    const { db, req, res } = ctx;
    const user = requireUser(ctx);
    const body = await readJson(req);
    if (isAdminUser(user)) throw new HttpError(409, '当前账号已经是平台管理员');
    const m = getEnterpriseMembership(db, user.id);
    if (m) throw new HttpError(409, '已关联企业的账号不能申请管理员；管理员不能加入或创建企业');
    const pending = db.get("SELECT id FROM admin_applications WHERE user_id = ? AND status = 'pending'", user.id);
    if (pending) throw new HttpError(409, '管理员申请正在审批中，请耐心等待');
    const reason = v.text(body.reason, { label: '申请说明', max: 500 });
    const now = nowISO();
    db.run("INSERT INTO admin_applications (user_id, reason, status, created_at) VALUES (?, ?, 'pending', ?)", user.id, reason, now);
    db.run("UPDATE users SET admin_request_status = 'pending', updated_at = ? WHERE id = ?", now, user.id);
    sendJson(res, 200, { ok: true, message: '管理员申请已提交，等待总管理审批' });
  });

  router.post('/api/account/enterprise/create', async (ctx) => {
    const { db, req, res } = ctx;
    const user = requireUser(ctx);
    const body = await readJson(req);
    if (isAdminUser(user)) throw new HttpError(403, '管理员账号不能创建企业');
    if (getEnterpriseMembership(db, user.id)) throw new HttpError(409, '当前账号已创建或加入企业，请先退出原企业');
    const name = v.text(body.name, { label: '企业名称', required: true, min: 2, max: 60 });
    const creditCode = v.text(body.credit_code, { label: '统一社会信用代码', required: true, max: 32 }).toUpperCase();
    if (!/^[0-9A-Z]{6,32}$/.test(creditCode)) throw new HttpError(400, '统一社会信用代码应为 6-32 位数字或字母');
    const city = v.text(body.city, { label: '所在城市', max: 30 });
    const contactName = v.text(body.contact_name, { label: '联系人', max: 30, fallback: user.name });
    const contactPhone = v.text(body.contact_phone, { label: '联系电话', max: 20, fallback: user.phone });
    if (!isPhone(contactPhone)) throw new HttpError(400, '请输入正确的 11 位联系电话');
    if (db.get('SELECT id FROM enterprises WHERE credit_code = ? COLLATE NOCASE', creditCode)) {
      throw new HttpError(409, '该统一社会信用代码已登记');
    }
    const now = nowISO();
    let enterpriseId;
    db.transaction(() => {
      cancelUserPendingInvitesAndJoins(db, user.id);
      const r = db.run(`
        INSERT INTO enterprises (name, credit_code, city, contact_name, contact_phone, status, primary_user_id, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'pending_review', ?, ?, ?, ?)
      `, name, creditCode, city, contactName, contactPhone, user.id, user.id, now, now);
      enterpriseId = r.lastInsertRowid;
      db.run(
        "INSERT INTO enterprise_members (enterprise_id, user_id, role, status, created_at) VALUES (?, ?, 'owner', 'pending_review', ?)",
        enterpriseId, user.id, now
      );
    });
    sendJson(res, 200, {
      ok: true,
      message: '企业已创建，等待平台审核；审核通过后企业功能开放',
      enterprise: { id: enterpriseId, name, creditCode, city, status: 'pending_review' }
    });
  });

  router.post('/api/account/enterprise/join', async (ctx) => {
    const { db, req, res } = ctx;
    const user = requireUser(ctx);
    const body = await readJson(req);
    if (isAdminUser(user)) throw new HttpError(403, '管理员账号不能加入企业');
    if (getEnterpriseMembership(db, user.id)) throw new HttpError(409, '请先退出当前企业后再申请加入');
    const name = v.text(body.name, { label: '企业名称', required: true, max: 60 });
    const creditCode = v.text(body.credit_code, { label: '统一社会信用代码', required: true, max: 32 }).toUpperCase();
    const message = v.text(body.message, { label: '申请说明', max: 300 });
    const enterprise = db.get(
      "SELECT * FROM enterprises WHERE name = ? AND credit_code = ? COLLATE NOCASE AND status = 'active'",
      name, creditCode
    );
    if (!enterprise) throw new HttpError(404, '未找到已通过审核且名称、信用代码均匹配的企业');
    if (db.get("SELECT id FROM invitations WHERE enterprise_id = ? AND target_user_id = ? AND status = 'pending'", enterprise.id, user.id)) {
      throw new HttpError(409, '该企业已向您发出邀请，请到个人中心接受邀请');
    }
    if (db.get("SELECT id FROM join_requests WHERE user_id = ? AND status = 'pending'", user.id)) {
      throw new HttpError(409, '您已有待审批的加入申请，请等待处理或先取消');
    }
    db.run(
      "INSERT INTO join_requests (enterprise_id, user_id, message, status, created_at) VALUES (?, ?, ?, 'pending', ?)",
      enterprise.id, user.id, message, nowISO()
    );
    sendJson(res, 200, { ok: true, message: '加入申请已提交，等待企业负责人审批' });
  });

  router.post('/api/account/enterprise/cancel', async (ctx) => {
    const { db, req, res } = ctx;
    const user = requireUser(ctx);
    const body = await readJson(req);
    const m = getEnterpriseMembership(db, user.id);
    if (!m) throw new HttpError(404, '当前账号没有关联企业');
    if (body.enterpriseId && Number(body.enterpriseId) !== m.enterprise_id) throw new HttpError(400, '企业信息不匹配');
    if (m.enterprise_created_by !== user.id || m.primary_user_id !== user.id) {
      throw new HttpError(403, '只有企业创建人（第一负责人）可以取消待审核企业注册');
    }
    if (m.enterprise_status === 'active') throw new HttpError(409, '企业已通过审核，不能取消注册；请走退出或转交流程');
    db.transaction(() => deletePendingEnterprise(db, m.enterprise_id));
    sendJson(res, 200, { ok: true, message: '已取消企业注册，账号恢复为个人身份' });
  });

  router.post('/api/account/enterprise/exit', async (ctx) => {
    const { db, req, res } = ctx;
    const user = requireUser(ctx);
    const body = await readJson(req);
    if (isAdminUser(user)) throw new HttpError(403, '管理员账号不能使用企业功能');
    const m = getMembership(db, user.id);
    if (!m || m.status !== 'active' || m.enterprise_status !== 'active') throw new HttpError(403, '企业尚未通过审核');
    if (m.primary_user_id === user.id) {
      throw new HttpError(409, '第一负责人退出前需要先把第一负责人转交给其他企业负责人');
    }
    if (db.get("SELECT id FROM exit_requests WHERE user_id = ? AND status = 'pending'", user.id)) {
      throw new HttpError(409, '您已有待审批的退出申请');
    }
    const reason = v.text(body.reason, { label: '退出说明', max: 300 });
    db.run(
      "INSERT INTO exit_requests (enterprise_id, user_id, reason, status, created_at) VALUES (?, ?, ?, 'pending', ?)",
      m.enterprise_id, user.id, reason, nowISO()
    );
    sendJson(res, 200, { ok: true, message: '退出申请已提交，等待其他企业负责人审批' });
  });

  router.post('/api/account/join-requests/:id/cancel', async (ctx) => {
    const { db, res } = ctx;
    const user = requireUser(ctx);
    const id = Number(ctx.params.id);
    const row = db.get('SELECT id FROM join_requests WHERE id = ? AND user_id = ?', id, user.id);
    if (!row) throw new HttpError(404, '加入申请不存在');
    db.run("UPDATE join_requests SET status = 'cancelled', reviewed_at = ? WHERE id = ? AND status = 'pending'", nowISO(), id);
    sendJson(res, 200, { ok: true, message: '已取消加入申请' });
  });

  router.post('/api/account/exit-requests/:id/cancel', async (ctx) => {
    const { db, res } = ctx;
    const user = requireUser(ctx);
    const id = Number(ctx.params.id);
    const row = db.get('SELECT id FROM exit_requests WHERE id = ? AND user_id = ?', id, user.id);
    if (!row) throw new HttpError(404, '退出申请不存在');
    db.run("UPDATE exit_requests SET status = 'cancelled', reviewed_at = ? WHERE id = ? AND status = 'pending'", nowISO(), id);
    sendJson(res, 200, { ok: true, message: '已取消退出申请' });
  });

  router.post('/api/account/invitations/:id/accept', async (ctx) => {
    const { db, res } = ctx;
    const user = requireUser(ctx);
    const id = Number(ctx.params.id);
    if (isAdminUser(user)) throw new HttpError(403, '管理员账号不能加入企业');
    const invite = db.get(`
      SELECT i.*, e.status AS enterprise_status, e.name AS enterprise_name
      FROM invitations i JOIN enterprises e ON e.id = i.enterprise_id WHERE i.id = ?
    `, id);
    if (!invite || invite.target_user_id !== user.id) throw new HttpError(404, '企业邀请不存在');
    if (invite.status !== 'pending') throw new HttpError(409, '该邀请已处理');
    if (invite.enterprise_status !== 'active') throw new HttpError(409, '该企业尚未通过平台审核，暂时不能加入');
    if (getEnterpriseMembership(db, user.id)) throw new HttpError(409, '请先退出当前企业后再接受新邀请');
    const now = nowISO();
    db.transaction(() => {
      db.run(
        "INSERT INTO enterprise_members (enterprise_id, user_id, role, status, created_at, joined_at) VALUES (?, ?, 'owner', 'active', ?, ?)",
        invite.enterprise_id, user.id, now, now
      );
      cancelUserPendingInvitesAndJoins(db, user.id, invite.enterprise_id);
      db.run("UPDATE invitations SET status = 'accepted', responded_at = ? WHERE id = ?", now, id);
    });
    sendJson(res, 200, { ok: true, message: `已加入「${invite.enterprise_name}」，成为企业负责人` });
  });

  router.post('/api/account/invitations/:id/reject', async (ctx) => {
    const { db, res } = ctx;
    const user = requireUser(ctx);
    const id = Number(ctx.params.id);
    const invite = db.get('SELECT * FROM invitations WHERE id = ? AND target_user_id = ?', id, user.id);
    if (!invite) throw new HttpError(404, '企业邀请不存在');
    if (invite.status !== 'pending') throw new HttpError(409, '该邀请已处理');
    db.run("UPDATE invitations SET status = 'rejected', responded_at = ? WHERE id = ?", nowISO(), id);
    sendJson(res, 200, { ok: true, message: '已拒绝企业邀请' });
  });
}

module.exports = { registerRoutes, buildOverview };
