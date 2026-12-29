'use strict';

const { HttpError, sendJson, readJson } = require('../http');
const {
  nowISO, parseJSON, requireAdmin, requireSuperAdmin, getMembership
} = require('../context');
const { destroyUserSessions } = require('../session');
const { serializeRecord, KIND_LABELS } = require('../services/credit');
const { priceInsights } = require('../services/pricing');
const { cancelUserPendingInvitesAndJoins } = require('../services/membership');
const { publicFile } = require('../services/files');
const { safeFetchText, parseAnnouncementHtml } = require('../services/fetch-page');
const { limiters } = require('../security');
const v = require('../validate');

function adminOverview(db, user) {
  const pendingProjects = db.all(`
    SELECT p.*, u.name AS creator_name, e.name AS enterprise_name
    FROM projects p JOIN users u ON u.id = p.owner_user_id LEFT JOIN enterprises e ON e.id = p.enterprise_id
    WHERE p.status = 'pending_review' ORDER BY p.created_at ASC
  `);
  const projectIds = pendingProjects.map((p) => p.id);
  const materialMap = new Map();
  if (projectIds.length) {
    const marks = projectIds.map(() => '?').join(',');
    const mats = db.all(`SELECT * FROM project_materials WHERE project_id IN (${marks}) ORDER BY sort_order ASC, id ASC`, ...projectIds);
    for (const mat of mats) {
      const qty = Number(mat.quantity) || 0;
      const locked = Math.min(Number(mat.locked_quantity) || 0, qty);
      const view = { ...mat, locked_quantity: locked, remaining_quantity: Math.max(0, qty - locked), progress: qty > 0 ? Math.round((locked / qty) * 100) : 0 };
      if (!materialMap.has(mat.project_id)) materialMap.set(mat.project_id, []);
      materialMap.get(mat.project_id).push(view);
    }
  }
  const projects = pendingProjects.map((p) => {
    let bidFile = null;
    if (p.bid_file_id) {
      const f = db.get('SELECT * FROM files WHERE id = ?', p.bid_file_id);
      if (f) bidFile = publicFile(f);
    }
    return { ...p, materials: materialMap.get(p.id) || [], bid_file: bidFile };
  });

  const enterprises = db.all(`
    SELECT e.*, u.name AS creator_name, u.phone AS creator_phone, u.email AS creator_email,
           pu.name AS primary_name,
           (SELECT COUNT(*) FROM enterprise_members em WHERE em.enterprise_id = e.id) AS member_count
    FROM enterprises e
    JOIN users u ON u.id = e.created_by
    LEFT JOIN users pu ON pu.id = e.primary_user_id
    WHERE e.status = 'pending_review' ORDER BY e.created_at ASC
  `);

  const suppliers = db.all(`
    SELECT s.*, e.name AS enterprise_name FROM suppliers s JOIN enterprises e ON e.id = s.enterprise_id
    WHERE s.status = 'pending_review' ORDER BY s.created_at ASC
  `).map((s) => ({ ...s, categories: parseJSON(s.categories, []), certifications: parseJSON(s.certifications, []) }));

  const offers = priceInsights(db, db.all(`
    SELECT o.*, s.name AS supplier_name, s.city AS supplier_city, s.status AS supplier_status, e.name AS enterprise_name
    FROM offers o JOIN suppliers s ON s.id = o.supplier_id JOIN enterprises e ON e.id = o.enterprise_id
    WHERE o.status = 'pending_review' ORDER BY o.created_at ASC
  `).map((o) => ({ ...o, images: parseJSON(o.images, []), price_reference: null, price_warning: '' })));

  const clues = db.all(`
    SELECT c.*, e.name AS enterprise_name, u.name AS submitter_name
    FROM clues c LEFT JOIN enterprises e ON e.id = c.enterprise_id JOIN users u ON u.id = c.submitted_by
    WHERE c.status = 'pending' ORDER BY c.created_at ASC
  `);

  const activeEnterprises = db.all("SELECT id, name, city FROM enterprises WHERE status = 'active' ORDER BY name ASC");

  const announcements = db.all(`
    SELECT id, title, source_name, source_url, published_at, summary, created_at FROM announcements
    WHERE status = 'archived' ORDER BY created_at DESC LIMIT 10
  `).map((a) => ({ ...a, status: 'archived' }));

  const creditRecords = db.all(`
    SELECT cr.*, e.name AS enterprise_name FROM credit_records cr JOIN enterprises e ON e.id = cr.enterprise_id
    ORDER BY cr.created_at DESC LIMIT 15
  `).map((r) => ({ ...serializeRecord(r), enterprise_name: r.enterprise_name }));

  const counts = {
    projects: projects.length,
    enterprises: enterprises.length,
    suppliers: suppliers.length,
    offers: offers.length,
    clues: clues.length,
    activeEnterprises: activeEnterprises.length,
    activeProjects: Number(db.get("SELECT COUNT(*) AS c FROM projects WHERE status = 'active'").c),
    activeOffers: Number(db.get("SELECT COUNT(*) AS c FROM offers WHERE status = 'active'").c)
  };

  const result = {
    counts,
    pending: { projects, enterprises, suppliers, offers, clues },
    activeEnterprises,
    announcements,
    creditRecords,
    kindLabels: KIND_LABELS,
    isSuper: Boolean(user.is_super_admin)
  };

  if (user.is_super_admin) {
    result.adminApplications = db.all(`
      SELECT a.id, a.user_id, a.reason, a.status, a.created_at, u.name, u.phone, u.email, u.city
      FROM admin_applications a JOIN users u ON u.id = a.user_id
      WHERE a.status = 'pending' ORDER BY a.created_at ASC
    `);
    result.admins = db.all(`
      SELECT id, name, phone, email, city, is_admin, is_super_admin, admin_request_status, created_at
      FROM users WHERE is_admin = 1 ORDER BY is_super_admin DESC, id ASC
    `);
    counts.adminApplications = result.adminApplications.length;
  } else {
    result.adminApplications = [];
    result.admins = [];
  }
  return result;
}

function guardLimit(limiter, key, limit, windowMs, message) {
  if (!limiters[limiter].consume(key, limit, windowMs)) throw new HttpError(429, message || '操作过于频繁，请稍后再试');
}

function registerRoutes(router) {
  router.get('/api/admin/overview', async (ctx) => {
    const user = requireAdmin(ctx);
    sendJson(ctx.res, 200, adminOverview(ctx.db, user));
  });

  router.post('/api/admin/projects/:id/approve', async (ctx) => {
    const user = requireAdmin(ctx);
    const { db, res } = ctx;
    const id = Number(ctx.params.id);
    const row = db.get('SELECT * FROM projects WHERE id = ?', id);
    if (!row) throw new HttpError(404, '项目不存在');
    if (row.status !== 'pending_review') throw new HttpError(409, '该项目不在待核验状态');
    const now = nowISO();
    db.run("UPDATE projects SET status = 'active', reject_reason = '', reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?", user.id, now, now, id);
    sendJson(res, 200, { ok: true, message: '项目已通过人工核验并上线' });
  });

  router.post('/api/admin/projects/:id/reject', async (ctx) => {
    const user = requireAdmin(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const id = Number(ctx.params.id);
    const row = db.get('SELECT * FROM projects WHERE id = ?', id);
    if (!row) throw new HttpError(404, '项目不存在');
    if (row.status !== 'pending_review') throw new HttpError(409, '该项目不在待核验状态');
    const reason = v.text(body.reason, { label: '驳回原因', required: true, min: 2, max: 300 });
    const now = nowISO();
    db.run("UPDATE projects SET status = 'rejected', reject_reason = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?", reason, user.id, now, now, id);
    sendJson(res, 200, { ok: true, message: '项目已驳回，发布方可修改后重新提交' });
  });

  router.post('/api/admin/enterprises/:id/approve', async (ctx) => {
    const user = requireAdmin(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const id = Number(ctx.params.id);
    const row = db.get('SELECT * FROM enterprises WHERE id = ?', id);
    if (!row) throw new HttpError(404, '企业不存在');
    if (row.status !== 'pending_review') throw new HttpError(409, '该企业不在待审核状态');
    const creditScore = v.number(body.credit_score, { label: '信用基准分', min: 0, max: 100, integer: true, required: false, fallback: 60 });
    const now = nowISO();
    db.transaction(() => {
      db.run("UPDATE enterprises SET status = 'active', credit_score = ?, reject_reason = '', reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?",
        creditScore, user.id, now, now, id);
      db.run("UPDATE enterprise_members SET status = 'active', joined_at = COALESCE(joined_at, ?) WHERE enterprise_id = ? AND status = 'pending_review'", now, id);
    });
    sendJson(res, 200, { ok: true, message: '企业已通过审核，企业功能与信用档案已开放' });
  });

  router.post('/api/admin/enterprises/:id/reject', async (ctx) => {
    const user = requireAdmin(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const id = Number(ctx.params.id);
    const row = db.get('SELECT * FROM enterprises WHERE id = ?', id);
    if (!row) throw new HttpError(404, '企业不存在');
    if (row.status !== 'pending_review') throw new HttpError(409, '该企业不在待审核状态');
    const reason = v.text(body.reason, { label: '驳回原因', required: true, min: 2, max: 300 });
    const now = nowISO();
    db.transaction(() => {
      db.run("UPDATE enterprises SET status = 'rejected', reject_reason = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?", reason, user.id, now, now, id);
      db.run("UPDATE enterprise_members SET status = 'rejected' WHERE enterprise_id = ? AND status = 'pending_review'", id);
    });
    sendJson(res, 200, { ok: true, message: '企业注册已驳回；创建人可取消后重新创建' });
  });

  router.post('/api/admin/suppliers/:id/approve', async (ctx) => {
    const user = requireAdmin(ctx);
    const { db, res } = ctx;
    const id = Number(ctx.params.id);
    const row = db.get('SELECT * FROM suppliers WHERE id = ?', id);
    if (!row) throw new HttpError(404, '供应商不存在');
    if (row.status !== 'pending_review') throw new HttpError(409, '该供应商不在待核验状态');
    const now = nowISO();
    db.run("UPDATE suppliers SET status = 'active', reject_reason = '', reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?", user.id, now, now, id);
    sendJson(res, 200, { ok: true, message: '供应商已通过人工核验' });
  });

  router.post('/api/admin/suppliers/:id/reject', async (ctx) => {
    const user = requireAdmin(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const id = Number(ctx.params.id);
    const row = db.get('SELECT * FROM suppliers WHERE id = ?', id);
    if (!row) throw new HttpError(404, '供应商不存在');
    if (row.status !== 'pending_review') throw new HttpError(409, '该供应商不在待核验状态');
    const reason = v.text(body.reason, { label: '驳回原因', required: true, min: 2, max: 300 });
    const now = nowISO();
    db.run("UPDATE suppliers SET status = 'rejected', reject_reason = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?", reason, user.id, now, now, id);
    sendJson(res, 200, { ok: true, message: '供应商核验已驳回' });
  });

  router.post('/api/admin/offers/:id/approve', async (ctx) => {
    const user = requireAdmin(ctx);
    const { db, res } = ctx;
    const id = Number(ctx.params.id);
    const row = db.get('SELECT * FROM offers WHERE id = ?', id);
    if (!row) throw new HttpError(404, '货源不存在');
    if (row.status !== 'pending_review') throw new HttpError(409, '该货源不在待核验状态');
    const supplier = db.get('SELECT * FROM suppliers WHERE id = ?', row.supplier_id);
    if (!supplier || supplier.status !== 'active') throw new HttpError(409, '供应商尚未通过核验，暂不能上线货源');
    const now = nowISO();
    try {
      db.run("UPDATE offers SET status = 'active', reject_reason = '', reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?", user.id, now, now, id);
    } catch (err) {
      if (/UNIQUE|constraint/i.test(String(err.message))) throw new HttpError(409, '同供应商同材料规格已有其他待核验或已上线货源，暂不能上线');
      throw err;
    }
    sendJson(res, 200, { ok: true, message: '货源已通过核验并上线' });
  });

  router.post('/api/admin/offers/:id/reject', async (ctx) => {
    const user = requireAdmin(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const id = Number(ctx.params.id);
    const row = db.get('SELECT * FROM offers WHERE id = ?', id);
    if (!row) throw new HttpError(404, '货源不存在');
    if (row.status !== 'pending_review') throw new HttpError(409, '该货源不在待核验状态');
    const reason = v.text(body.reason, { label: '驳回原因', required: true, min: 2, max: 300 });
    const now = nowISO();
    db.run("UPDATE offers SET status = 'rejected', reject_reason = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?", reason, user.id, now, now, id);
    sendJson(res, 200, { ok: true, message: '货源核验已驳回' });
  });

  router.post('/api/admin/clues/:id/accept', async (ctx) => {
    const user = requireAdmin(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const id = Number(ctx.params.id);
    const clue = db.get('SELECT * FROM clues WHERE id = ?', id);
    if (!clue) throw new HttpError(404, '线索不存在');
    if (clue.status !== 'pending') throw new HttpError(409, '该线索已处理');
    const note = v.text(body.admin_note, { label: '处理说明', max: 500 });
    let creditKind = '';
    if (body.credit_kind !== undefined && body.credit_kind !== null && body.credit_kind !== '') {
      creditKind = v.oneOf(body.credit_kind, Object.keys(KIND_LABELS), { label: '信用记录类型' });
    }
    if (creditKind && !clue.enterprise_id) throw new HttpError(400, '该线索未关联企业，不能生成信用记录');
    const creditTitle = creditKind ? v.text(body.credit_title, { label: '信用记录标题', required: true, min: 2, max: 160, fallback: clue.title }) : '';
    const creditSummary = creditKind ? v.text(body.credit_summary, { label: '信用记录摘要', max: 2000, fallback: clue.detail }) : '';
    const now = nowISO();
    let creditId = null;
    db.transaction(() => {
      db.run("UPDATE clues SET status = 'accepted', admin_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?", note, user.id, now, id);
      if (creditKind) {
        const r = db.run(`
          INSERT INTO credit_records (enterprise_id, kind, title, summary, source_name, source_url, published_at, valid_until, clue_id, created_by, created_at, reviewed_by, reviewed_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?)
        `, clue.enterprise_id, creditKind, creditTitle, creditSummary,
        clue.kind === 'report' ? '用户举报（平台已核验）' : '用户更新线索（平台已核验）', clue.source_url,
        String(now).slice(0, 10), clue.id, user.id, now, user.id, now);
        creditId = r.lastInsertRowid;
      }
    });
    sendJson(res, 200, { ok: true, credit_record_id: creditId, message: creditId ? '线索已采纳并生成信用记录' : '线索已采纳归档（未生成信用记录）' });
  });

  router.post('/api/admin/clues/:id/reject', async (ctx) => {
    const user = requireAdmin(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const id = Number(ctx.params.id);
    const clue = db.get('SELECT * FROM clues WHERE id = ?', id);
    if (!clue) throw new HttpError(404, '线索不存在');
    if (clue.status !== 'pending') throw new HttpError(409, '该线索已处理');
    const note = v.text(body.admin_note, { label: '处理说明', max: 500, fallback: '经核验暂不采纳' });
    const now = nowISO();
    db.run("UPDATE clues SET status = 'rejected', admin_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?", note, user.id, now, id);
    sendJson(res, 200, { ok: true, message: '线索已驳回' });
  });

  router.post('/api/admin/credit-records', async (ctx) => {
    const user = requireAdmin(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const enterpriseId = v.number(body.enterprise_id, { label: '企业', min: 1, integer: true });
    const enterprise = db.get('SELECT * FROM enterprises WHERE id = ?', enterpriseId);
    if (!enterprise) throw new HttpError(404, '企业不存在');
    const kind = v.oneOf(body.kind, Object.keys(KIND_LABELS), { label: '信用记录类型' });
    const title = v.text(body.title, { label: '标题', required: true, min: 2, max: 160 });
    const summary = v.text(body.summary, { label: '摘要', max: 2000 });
    const sourceName = v.text(body.source_name, { label: '来源名称', max: 120 });
    const sourceUrl = v.text(body.source_url, { label: '来源链接', max: 500 });
    if (sourceUrl) {
      let parsed;
      try { parsed = new URL(sourceUrl); } catch (_) { throw new HttpError(400, '来源链接格式不正确'); }
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(400, '来源链接仅支持 http / https');
    }
    const publishedAt = v.todayOrEmpty(body.published_at);
    const validUntil = v.todayOrEmpty(body.valid_until);
    const now = nowISO();
    const result = db.run(`
      INSERT INTO credit_records (enterprise_id, kind, title, summary, source_name, source_url, published_at, valid_until, created_by, created_at, reviewed_by, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, enterpriseId, kind, title, summary, sourceName, sourceUrl, publishedAt, validUntil, user.id, now, user.id, now);
    sendJson(res, 200, { ok: true, id: result.lastInsertRowid, message: '信用记录已录入' });
  });

  router.post('/api/admin/announcements/fetch', async (ctx) => {
    const user = requireAdmin(ctx);
    const { req, res, db } = ctx;
    guardLimit('fetchUrl', `fetch:u${user.id}`, 10, 10 * 60 * 1000, '公告抓取过于频繁，请稍后再试');
    const body = await readJson(req);
    const url = v.text(body.url, { label: '公告链接', required: true, max: 500 });
    let parsedUrl;
    try { parsedUrl = new URL(url); } catch (_) { throw new HttpError(400, '链接格式不正确'); }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new HttpError(400, '公告链接仅支持 http / https');
    const fetched = await safeFetchText(url);
    const draft = parseAnnouncementHtml(fetched.text, fetched.url);
    // 关联企业可选；不改变公告本身
    void db;
    sendJson(res, 200, { ...draft, note: draft.content ? '已解析公开内容，请人工核对来源、日期与正文后再归档' : '未能解析正文，请手动粘贴公告内容' });
  });

  router.post('/api/admin/announcements', async (ctx) => {
    const user = requireAdmin(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const title = v.text(body.title, { label: '公告标题', required: true, min: 4, max: 200 });
    const sourceName = v.text(body.source_name, { label: '来源名称', max: 120 });
    const sourceUrl = v.text(body.source_url, { label: '来源链接', max: 500 });
    if (sourceUrl) {
      let parsed;
      try { parsed = new URL(sourceUrl); } catch (_) { throw new HttpError(400, '来源链接格式不正确'); }
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(400, '来源链接仅支持 http / https');
    }
    const publishedAt = v.todayOrEmpty(body.published_at);
    const summary = v.text(body.summary, { label: '摘要', max: 500 });
    const content = v.text(body.content, { label: '公告正文', max: 20000 });
    const now = nowISO();
    const result = db.run(`
      INSERT INTO announcements (title, source_name, source_url, published_at, summary, content, status, created_by, created_at, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, 'archived', ?, ?, ?)
    `, title, sourceName, sourceUrl, publishedAt, summary, content, user.id, now, now);
    sendJson(res, 200, { ok: true, id: result.lastInsertRowid, message: '公告已归档；仅归档公开信息，原文以来源链接为准' });
  });

  router.get('/api/admin/admins', async (ctx) => {
    requireSuperAdmin(ctx);
    const { db, res } = ctx;
    const applications = db.all(`
      SELECT a.id, a.user_id, a.reason, a.status, a.created_at, u.name, u.phone, u.email, u.city
      FROM admin_applications a JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 50
    `);
    const admins = db.all(`
      SELECT id, name, phone, email, city, is_admin, is_super_admin, admin_request_status, created_at
      FROM users WHERE is_admin = 1 OR admin_request_status = 'revoked' ORDER BY is_super_admin DESC, id ASC
    `);
    sendJson(res, 200, { applications, admins });
  });

  router.post('/api/admin/admin-applications/:id/approve', async (ctx) => {
    const user = requireSuperAdmin(ctx);
    const { db, res } = ctx;
    const id = Number(ctx.params.id);
    const app = db.get('SELECT * FROM admin_applications WHERE id = ?', id);
    if (!app) throw new HttpError(404, '管理员申请不存在');
    if (app.status !== 'pending') throw new HttpError(409, '该申请已处理');
    const target = db.get('SELECT * FROM users WHERE id = ?', app.user_id);
    if (!target) throw new HttpError(404, '申请人账号不存在');
    if (getMembership(db, target.id)) throw new HttpError(409, '申请人已关联企业，管理员不能加入或创建企业，暂不能通过');
    const now = nowISO();
    db.transaction(() => {
      db.run('UPDATE users SET is_admin = 1, admin_request_status = ?, updated_at = ? WHERE id = ?', 'approved', now, target.id);
      db.run("UPDATE admin_applications SET status = 'approved', reviewed_by = ?, reviewed_at = ? WHERE id = ?", user.id, now, id);
      cancelUserPendingInvitesAndJoins(db, target.id);
    });
    sendJson(res, 200, { ok: true, message: `已批准 ${target.name} 成为平台管理员` });
  });

  router.post('/api/admin/admin-applications/:id/reject', async (ctx) => {
    const user = requireSuperAdmin(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const id = Number(ctx.params.id);
    const app = db.get('SELECT * FROM admin_applications WHERE id = ?', id);
    if (!app) throw new HttpError(404, '管理员申请不存在');
    if (app.status !== 'pending') throw new HttpError(409, '该申请已处理');
    const note = v.text(body.note, { label: '驳回说明', max: 500, fallback: '暂不通过' });
    const now = nowISO();
    db.transaction(() => {
      db.run("UPDATE users SET admin_request_status = 'rejected', updated_at = ? WHERE id = ?", now, app.user_id);
      db.run("UPDATE admin_applications SET status = 'rejected', review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?", note, user.id, now, id);
    });
    sendJson(res, 200, { ok: true, message: '管理员申请已驳回；申请人可重新提交' });
  });

  router.post('/api/admin/admins/:id/revoke', async (ctx) => {
    const user = requireSuperAdmin(ctx);
    const { db, res } = ctx;
    const id = Number(ctx.params.id);
    const target = db.get('SELECT * FROM users WHERE id = ?', id);
    if (!target) throw new HttpError(404, '账号不存在');
    if (target.is_super_admin) throw new HttpError(409, '不能撤销总管理身份');
    if (!target.is_admin) throw new HttpError(409, '该账号当前不是管理员');
    if (target.id === user.id) throw new HttpError(409, '不能撤销自己');
    db.run("UPDATE users SET is_admin = 0, admin_request_status = 'revoked', updated_at = ? WHERE id = ?", nowISO(), target.id);
    destroyUserSessions(db, target.id);
    sendJson(res, 200, { ok: true, message: `已撤销 ${target.name} 的平台管理员权限` });
  });
}

module.exports = { registerRoutes, adminOverview };
