'use strict';

const { HttpError, sendJson, readJson, parsePagination, paginated } = require('../http');
const { requireUser, nowISO, isAdminUser } = require('../context');
const { computeCredit, verifiedCounts, serializeRecord, KIND_LABELS } = require('../services/credit');
const v = require('../validate');

function enterpriseCard(db, row) {
  const credit = computeCredit(db, row);
  const verified = verifiedCounts(db, row.id);
  const members = Number(db.get("SELECT COUNT(*) AS c FROM enterprise_members WHERE enterprise_id = ? AND status = 'active'", row.id).c);
  return {
    id: row.id,
    name: row.name,
    credit_code: row.credit_code,
    city: row.city,
    status: row.status,
    created_at: row.created_at,
    credit,
    verified,
    members
  };
}

function registerRoutes(router) {
  router.get('/api/enterprises', async (ctx) => {
    requireUser(ctx);
    const { db, searchParams, res } = ctx;
    const { page, pageSize, offset } = parsePagination(searchParams, 12, 36);
    const where = ["status = 'active'"];
    const params = [];
    const q = String(searchParams.get('q') || '').trim();
    if (q) {
      where.push('(name LIKE ? OR credit_code LIKE ? OR city LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    const whereSql = where.join(' AND ');
    const total = Number(db.get(`SELECT COUNT(*) AS c FROM enterprises WHERE ${whereSql}`, ...params).c);
    const rows = db.all(`SELECT * FROM enterprises WHERE ${whereSql} ORDER BY credit_score DESC, created_at ASC LIMIT ? OFFSET ?`, ...params, pageSize, offset);
    const items = rows.map((row) => enterpriseCard(db, row)).sort((a, b) => b.credit.score - a.credit.score || a.id - b.id);
    sendJson(res, 200, paginated(items, total, page, pageSize));
  });

  router.get('/api/enterprises/:id', async (ctx) => {
    const user = requireUser(ctx);
    const { db, res } = ctx;
    const enterprise = db.get('SELECT * FROM enterprises WHERE id = ?', Number(ctx.params.id));
    if (!enterprise) throw new HttpError(404, '企业不存在');
    if (enterprise.status !== 'active' && !isAdminUser(user)) throw new HttpError(404, '企业信用档案不存在或尚未通过核验');
    const credit = computeCredit(db, enterprise);
    const verified = verifiedCounts(db, enterprise.id);
    const records = db.all('SELECT * FROM credit_records WHERE enterprise_id = ? ORDER BY published_at DESC, id DESC', enterprise.id).map(serializeRecord);
    const members = Number(db.get("SELECT COUNT(*) AS c FROM enterprise_members WHERE enterprise_id = ? AND status = 'active'", enterprise.id).c);
    const acceptedClues = db.all(`
      SELECT id, kind, title, detail, source_url, admin_note, created_at, reviewed_at
      FROM clues WHERE enterprise_id = ? AND status = 'accepted' ORDER BY reviewed_at DESC, id DESC
    `, enterprise.id);
    sendJson(res, 200, {
      enterprise: {
        id: enterprise.id, name: enterprise.name, credit_code: enterprise.credit_code, city: enterprise.city,
        status: enterprise.status, created_at: enterprise.created_at, base_score: enterprise.credit_score
      },
      credit,
      verified,
      members,
      records,
      acceptedClues,
      kind_labels: KIND_LABELS
    });
  });

  router.post('/api/clues', async (ctx) => {
    const user = requireUser(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const enterpriseId = v.number(body.enterprise_id, { label: '企业', min: 1, integer: true });
    const enterprise = db.get('SELECT * FROM enterprises WHERE id = ?', enterpriseId);
    if (!enterprise) throw new HttpError(404, '企业不存在');
    const kind = v.oneOf(body.kind, ['report', 'update'], { label: '线索类型' });
    const title = v.text(body.title, { label: '线索标题', required: true, min: 4, max: 120 });
    const detail = v.text(body.detail, { label: '线索内容', required: true, min: 10, max: 1000 });
    const sourceUrl = v.text(body.source_url, { label: '来源链接', max: 500 });
    if (sourceUrl) {
      let parsed;
      try { parsed = new URL(sourceUrl); } catch (_) { throw new HttpError(400, '来源链接格式不正确'); }
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new HttpError(400, '来源链接仅支持 http / https');
    }
    const now = nowISO();
    const result = db.run(
      "INSERT INTO clues (enterprise_id, kind, title, detail, source_url, submitted_by, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)",
      enterpriseId, kind, title, detail, sourceUrl, user.id, now
    );
    sendJson(res, 200, {
      ok: true, id: result.lastInsertRowid,
      message: '线索已提交，平台管理员核验后才会进入信用档案'
    });
  });

  router.get('/api/announcements', async (ctx) => {
    requireUser(ctx);
    const { db, searchParams, res } = ctx;
    const { page, pageSize, offset } = parsePagination(searchParams, 10, 30);
    const where = ["status = 'archived'"];
    const params = [];
    const q = String(searchParams.get('q') || '').trim();
    if (q) {
      const like = `%${q}%`;
      where.push('(title LIKE ? OR source_name LIKE ? OR summary LIKE ? OR content LIKE ?)');
      params.push(like, like, like, like);
    }
    const whereSql = where.join(' AND ');
    const total = Number(db.get(`SELECT COUNT(*) AS c FROM announcements WHERE ${whereSql}`, ...params).c);
    const items = db.all(`
      SELECT id, title, source_name, source_url, published_at, summary, created_at, fetched_at
      FROM announcements WHERE ${whereSql} ORDER BY published_at DESC, created_at DESC LIMIT ? OFFSET ?
    `, ...params, pageSize, offset);
    sendJson(res, 200, paginated(items, total, page, pageSize));
  });

  router.get('/api/announcements/:id', async (ctx) => {
    requireUser(ctx);
    const row = ctx.db.get("SELECT * FROM announcements WHERE id = ? AND status = 'archived'", Number(ctx.params.id));
    if (!row) throw new HttpError(404, '公告不存在');
    sendJson(ctx.res, 200, row);
  });
}

module.exports = { registerRoutes, enterpriseCard };
