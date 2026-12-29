'use strict';

const { HttpError, sendJson, readJson, parsePagination, paginated } = require('../http');
const {
  nowISO, parseJSON, requireUser, requireActiveEnterpriseOwner, getMembership, isAdminUser
} = require('../context');
const { priceInsights } = require('../services/pricing');
const { computeCredit, verifiedCounts } = require('../services/credit');
const { validateImageIds } = require('../services/files');
const v = require('../validate');

function readOfferBody(body) {
  const material = v.text(body.material, { label: '材料名称', required: true, max: 60 });
  const spec = v.text(body.spec, { label: '规格型号', required: true, max: 80 });
  const monthly_qty = v.number(body.monthly_qty, { label: '月供数量', min: 0.0001, max: 1e9 });
  const unit = v.text(body.unit, { label: '单位', required: true, max: 10 });
  const price = v.number(body.price, { label: '报价', min: 0.0001, max: 1e12 });
  const cost = v.number(body.cost, { label: '申报成本', min: 0, required: false });
  const lead_days = v.number(body.lead_days, { label: '交期', min: 0, max: 365, integer: true, required: false, fallback: 0 });
  const source_type = v.oneOf(body.source_type, ['normal', 'urgent', 'economy'], { label: '货源类型', fallback: 'normal' });
  const quality_grade = v.oneOf(body.quality_grade, ['A', 'B', 'C'], { label: '质量等级', fallback: 'B' });
  const note = v.text(body.note, { label: '备注', max: 800 });
  const images = v.intList(body.images, { label: '货源图片', maxItems: 5 });

  const fields = {
    urgent_reason: '', batch: '', warehouse: '', production_date: '', usage_limit: '', inspection_note: ''
  };
  if (source_type === 'urgent') {
    fields.urgent_reason = v.text(body.urgent_reason, { label: '急售原因', required: true, max: 200 });
    fields.batch = v.text(body.batch, { label: '批次', required: true, max: 80 });
    fields.warehouse = v.text(body.warehouse, { label: '仓库', required: true, max: 80 });
    fields.production_date = v.text(body.production_date, { label: '生产日期', required: true, max: 30 });
    fields.usage_limit = v.text(body.usage_limit, { label: '使用限制', required: true, max: 200 });
    fields.inspection_note = v.text(body.inspection_note, { label: '检测说明', required: true, max: 300 });
  }

  return {
    material, spec, monthly_qty, unit, price, cost, lead_days, source_type, quality_grade, note, images, ...fields
  };
}

function publicOfferView(row) {
  return {
    id: row.id,
    supplier_id: row.supplier_id,
    enterprise_id: row.enterprise_id,
    enterprise_name: row.enterprise_name,
    supplier_name: row.supplier_name,
    supplier_city: row.supplier_city,
    material: row.material,
    spec: row.spec,
    monthly_qty: row.monthly_qty,
    unit: row.unit,
    price: row.price,
    lead_days: row.lead_days,
    source_type: row.source_type,
    quality_grade: row.quality_grade,
    note: row.note,
    urgent_reason: row.urgent_reason,
    batch: row.batch,
    warehouse: row.warehouse,
    production_date: row.production_date,
    usage_limit: row.usage_limit,
    inspection_note: row.inspection_note,
    images: parseJSON(row.images, []),
    price_reference: row.price_reference || null,
    price_warning: row.price_warning || '',
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

const PUBLIC_JOIN = `
  FROM offers o
  JOIN suppliers s ON s.id = o.supplier_id
  JOIN enterprises e ON e.id = o.enterprise_id
`;
const PUBLIC_WHERE = `o.status = 'active' AND s.status = 'active' AND e.status = 'active'`;

function registerRoutes(router) {
  router.get('/api/offers', async (ctx) => {
    requireUser(ctx);
    const { db, searchParams, res } = ctx;
    const { page, pageSize, offset } = parsePagination(searchParams, 12, 36);
    const where = [PUBLIC_WHERE];
    const params = [];
    const q = String(searchParams.get('q') || '').trim();
    if (q) {
      const like = `%${q}%`;
      where.push('(o.material LIKE ? OR o.spec LIKE ? OR s.name LIKE ? OR e.name LIKE ? OR o.note LIKE ?)');
      params.push(like, like, like, like, like);
    }
    const material = String(searchParams.get('material') || '').trim();
    if (material) { where.push('o.material LIKE ?'); params.push(`%${material}%`); }
    const city = String(searchParams.get('city') || '').trim();
    if (city) { where.push('s.city LIKE ?'); params.push(`%${city}%`); }
    const sourceType = String(searchParams.get('source_type') || '').trim();
    if (['normal', 'urgent', 'economy'].includes(sourceType)) { where.push('o.source_type = ?'); params.push(sourceType); }
    const quality = String(searchParams.get('quality_grade') || '').trim();
    if (['A', 'B', 'C'].includes(quality)) { where.push('o.quality_grade = ?'); params.push(quality); }
    const sort = String(searchParams.get('sort') || 'newest');
    const orderBy = sort === 'price_asc' ? 'o.price ASC, o.created_at DESC'
      : sort === 'price_desc' ? 'o.price DESC, o.created_at DESC'
      : 'o.created_at DESC';

    const whereSql = where.join(' AND ');
    const total = Number(db.get(`SELECT COUNT(*) AS c ${PUBLIC_JOIN} WHERE ${whereSql}`, ...params).c);
    const rows = db.all(`
      SELECT o.*, s.name AS supplier_name, s.city AS supplier_city, s.capacity AS supplier_capacity,
             e.name AS enterprise_name, e.city AS enterprise_city, e.credit_score AS enterprise_base_score
      ${PUBLIC_JOIN}
      WHERE ${whereSql}
      ORDER BY ${orderBy} LIMIT ? OFFSET ?
    `, ...params, pageSize, offset);
    const items = priceInsights(db, rows).map(publicOfferView);
    sendJson(res, 200, paginated(items, total, page, pageSize));
  });

  router.get('/api/offers/:id', async (ctx) => {
    const user = requireUser(ctx);
    const { db, res } = ctx;
    const id = Number(ctx.params.id);
    const row = db.get(`
      SELECT o.*, s.name AS supplier_name, s.city AS supplier_city, s.capacity AS supplier_capacity,
             s.certifications AS supplier_certifications, s.description AS supplier_description,
             s.contact_name AS supplier_contact_name, s.contact_phone AS supplier_contact_phone,
             s.status AS supplier_status, e.name AS enterprise_name, e.city AS enterprise_city,
             e.credit_score AS enterprise_base_score, e.status AS enterprise_status
      ${PUBLIC_JOIN} WHERE o.id = ?
    `, id);
    if (!row) throw new HttpError(404, '货源不存在');
    const active = row.status === 'active' && row.supplier_status === 'active' && row.enterprise_status === 'active';
    const admin = isAdminUser(user);
    const m = getMembership(db, user.id);
    const canManage = Boolean(!admin && m && m.status === 'active' && m.enterprise_status === 'active' && m.enterprise_id === row.enterprise_id);
    if (!active && !admin && !canManage) throw new HttpError(404, '货源不存在或尚未通过核验');

    const insight = priceInsights(db, [row])[0];
    const enterprise = db.get('SELECT * FROM enterprises WHERE id = ?', row.enterprise_id);
    const credit = computeCredit(db, enterprise);
    const counts = verifiedCounts(db, enterprise.id);
    const view = publicOfferView(insight);
    view.canManage = canManage;
    view.isAdmin = admin;
    if (admin || canManage) {
      view.status = row.status;
      view.reject_reason = row.reject_reason;
      view.cost = row.cost;
      view.reviewed_at = row.reviewed_at;
    }
    view.supplier = {
      id: row.supplier_id,
      name: row.supplier_name,
      city: row.supplier_city,
      capacity: row.supplier_capacity,
      certifications: parseJSON(row.supplier_certifications, []),
      description: row.supplier_description
    };
    if (admin || canManage) {
      view.supplier.contact_name = row.supplier_contact_name;
      view.supplier.contact_phone = row.supplier_contact_phone;
    }
    view.enterprise = {
      id: enterprise.id,
      name: enterprise.name,
      city: enterprise.city,
      credit: { score: credit.score, grade: credit.grade, base_score: credit.base_score, counts: credit.counts },
      verified: counts
    };
    sendJson(res, 200, view);
  });

  router.post('/api/offers', async (ctx) => {
    const { db, req, res } = ctx;
    const { user, membership } = requireActiveEnterpriseOwner(ctx);
    const body = await readJson(req);
    const data = readOfferBody(body);
    const supplier = db.get('SELECT * FROM suppliers WHERE id = ? AND enterprise_id = ?', Number(body.supplier_id), membership.enterprise_id);
    if (!supplier) throw new HttpError(404, '请选择本企业已登记的供应商');
    if (supplier.status !== 'active') throw new HttpError(409, '该供应商尚未通过平台核验或已重新进入核验，暂不能新增货源');
    const supplierId = supplier.id;
    const dup = db.get(`
      SELECT id FROM offers WHERE supplier_id = ? AND lower(trim(material)) = lower(trim(?)) AND lower(trim(spec)) = lower(trim(?))
        AND status IN ('pending_review','active')
    `, supplierId, data.material, data.spec);
    if (dup) throw new HttpError(409, '同一供应商的同一材料、同一规格已有待核验或已上线货源，请直接编辑原货源');
    validateImageIds(db, data.images, user.id, membership.enterprise_id);
    let id;
    try {
      const result = db.run(`
        INSERT INTO offers (supplier_id, enterprise_id, material, spec, monthly_qty, unit, price, cost, lead_days, source_type, quality_grade,
          note, urgent_reason, batch, warehouse, production_date, usage_limit, inspection_note, images, status, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?, ?)
      `, supplierId, membership.enterprise_id, data.material, data.spec, data.monthly_qty, data.unit, data.price,
      data.cost, data.lead_days, data.source_type, data.quality_grade, data.note, data.urgent_reason, data.batch,
      data.warehouse, data.production_date, data.usage_limit, data.inspection_note, JSON.stringify(data.images),
      user.id, nowISO(), nowISO());
      id = result.lastInsertRowid;
    } catch (err) {
      if (/UNIQUE|constraint/i.test(String(err.message))) throw new HttpError(409, '同一供应商的同一材料、同一规格已有待核验或已上线货源');
      throw err;
    }
    sendJson(res, 200, { ok: true, id, message: '货源已提交，等待平台人工核验' });
  });

  router.put('/api/offers/:id', async (ctx) => {
    const { db, req, res } = ctx;
    const { user, membership } = requireActiveEnterpriseOwner(ctx);
    const id = Number(ctx.params.id);
    const existing = db.get('SELECT * FROM offers WHERE id = ? AND enterprise_id = ?', id, membership.enterprise_id);
    if (!existing) throw new HttpError(404, '货源不存在');
    const supplier = db.get('SELECT * FROM suppliers WHERE id = ? AND enterprise_id = ?', existing.supplier_id, membership.enterprise_id);
    if (!supplier) throw new HttpError(404, '供应商不存在');
    if (supplier.status !== 'active') throw new HttpError(409, '该供应商尚未通过平台核验，暂不能维护货源');
    const body = await readJson(req);
    const data = readOfferBody(body);
    const dup = db.get(`
      SELECT id FROM offers WHERE supplier_id = ? AND lower(trim(material)) = lower(trim(?)) AND lower(trim(spec)) = lower(trim(?))
        AND status IN ('pending_review','active') AND id != ?
    `, existing.supplier_id, data.material, data.spec, id);
    if (dup) throw new HttpError(409, '同一供应商的同一材料、同一规格已有其他待核验或已上线货源');
    validateImageIds(db, data.images, user.id, membership.enterprise_id);
    try {
      db.run(`
        UPDATE offers SET material = ?, spec = ?, monthly_qty = ?, unit = ?, price = ?, cost = ?, lead_days = ?, source_type = ?,
          quality_grade = ?, note = ?, urgent_reason = ?, batch = ?, warehouse = ?, production_date = ?, usage_limit = ?,
          inspection_note = ?, images = ?, status = 'pending_review', reject_reason = '', updated_at = ?,
          reviewed_by = NULL, reviewed_at = NULL
        WHERE id = ? AND enterprise_id = ?
      `, data.material, data.spec, data.monthly_qty, data.unit, data.price, data.cost, data.lead_days, data.source_type,
      data.quality_grade, data.note, data.urgent_reason, data.batch, data.warehouse, data.production_date,
      data.usage_limit, data.inspection_note, JSON.stringify(data.images), nowISO(), id, membership.enterprise_id);
    } catch (err) {
      if (/UNIQUE|constraint/i.test(String(err.message))) throw new HttpError(409, '同一供应商的同一材料、同一规格已有其他待核验或已上线货源');
      throw err;
    }
    sendJson(res, 200, { ok: true, message: '货源已更新并重新提交核验；核验期间不在货源大厅展示' });
  });

  router.post('/api/offers/:id/offline', async (ctx) => {
    const { db, res, user, membership } = requireActiveEnterpriseOwner(ctx);
    const id = Number(ctx.params.id);
    const offer = db.get('SELECT * FROM offers WHERE id = ? AND enterprise_id = ?', id, membership.enterprise_id);
    if (!offer) throw new HttpError(404, '货源不存在');
    if (!['active', 'pending_review'].includes(offer.status)) throw new HttpError(409, '当前状态不能下线');
    db.run("UPDATE offers SET status = 'offline', updated_at = ? WHERE id = ?", nowISO(), id);
    sendJson(res, 200, { ok: true, message: '货源已下线，不再展示与参与匹配' });
  });

  router.post('/api/offers/:id/resubmit', async (ctx) => {
    const { db, res, membership } = requireActiveEnterpriseOwner(ctx);
    const id = Number(ctx.params.id);
    const offer = db.get('SELECT * FROM offers WHERE id = ? AND enterprise_id = ?', id, membership.enterprise_id);
    if (!offer) throw new HttpError(404, '货源不存在');
    if (!['offline', 'rejected'].includes(offer.status)) throw new HttpError(409, '只有已下线或被驳回的货源可以重新提交');
    const supplier = db.get('SELECT * FROM suppliers WHERE id = ? AND enterprise_id = ?', offer.supplier_id, membership.enterprise_id);
    if (!supplier || supplier.status !== 'active') throw new HttpError(409, '供应商尚未通过核验，暂不能重新提交货源');
    const dup = db.get(`
      SELECT id FROM offers WHERE supplier_id = ? AND lower(trim(material)) = lower(trim(?)) AND lower(trim(spec)) = lower(trim(?))
        AND status IN ('pending_review','active') AND id != ?
    `, offer.supplier_id, offer.material, offer.spec, id);
    if (dup) throw new HttpError(409, '同供应商同材料规格已有其他待核验或已上线货源，无法重新提交');
    try {
      db.run("UPDATE offers SET status = 'pending_review', reject_reason = '', updated_at = ?, reviewed_by = NULL, reviewed_at = NULL WHERE id = ?", nowISO(), id);
    } catch (err) {
      if (/UNIQUE|constraint/i.test(String(err.message))) throw new HttpError(409, '同供应商同材料规格已有其他待核验或已上线货源');
      throw err;
    }
    sendJson(res, 200, { ok: true, message: '货源已重新提交核验' });
  });
}

module.exports = { registerRoutes, readOfferBody, publicOfferView };
