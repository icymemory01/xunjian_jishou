'use strict';

const { HttpError, sendJson, readJson, parsePagination, paginated } = require('../http');
const {
  nowISO, parseJSON, requireUser, getMembership, isAdminUser, getMembership: _gm,
  projectOwnerAccess, canViewProject, isActiveEnterpriseMember
} = require('../context');
const { computeCredit } = require('../services/credit');
const { validateBidFile, publicFile } = require('../services/files');
const { priceInsights } = require('../services/pricing');
const v = require('../validate');

function readProjectBody(body) {
  const title = v.text(body.title, { label: '项目名称', required: true, min: 4, max: 120 });
  const description = v.text(body.description, { label: '项目说明', max: 2000 });
  const city = v.text(body.city, { label: '项目城市', required: true, max: 30 });
  const stage = v.text(body.stage, { label: '项目阶段', required: true, max: 30 });
  const risk_level = v.oneOf(body.risk_level, ['small', 'general', 'high'], { label: '工程风险等级', fallback: 'general' });
  const budget = v.text(body.budget, { label: '预算', max: 60 });
  const deadline = v.todayOrEmpty(body.deadline);
  const qualification_required = v.text(body.qualification_required, { label: '资质要求', max: 200 });
  const parsed_summary = v.text(body.parsed_summary, { label: '标书摘要', max: 3000 });
  const rawMaterials = Array.isArray(body.materials) ? body.materials : [];
  if (!rawMaterials.length) throw new HttpError(400, '请至少添加一项材料需求');
  if (rawMaterials.length > 50) throw new HttpError(400, '材料明细最多 50 项');
  const materials = rawMaterials.map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw new HttpError(400, `第 ${index + 1} 项材料格式不正确`);
    const id = raw.id === undefined || raw.id === null || raw.id === '' ? null : Number(raw.id);
    if (id !== null && (!Number.isInteger(id) || id <= 0)) throw new HttpError(400, '材料编号不合法');
    return {
      id,
      name: v.text(raw.name, { label: `第 ${index + 1} 项材料名称`, required: true, max: 60 }),
      spec: v.text(raw.spec, { label: `第 ${index + 1} 项规格`, max: 80 }),
      quantity: v.number(raw.quantity, { label: `第 ${index + 1} 项数量`, min: 0.0001, max: 1e9 }),
      unit: v.text(raw.unit, { label: `第 ${index + 1} 项单位`, required: true, max: 10, fallback: '吨' }),
      target_price: v.number(raw.target_price, { label: `第 ${index + 1} 项目标单价`, min: 0.0001, required: false }),
      sort_order: index
    };
  });
  return { title, description, city, stage, risk_level, budget, deadline, qualification_required, parsed_summary, materials };
}

function materialRows(db, projectId) {
  return db.all('SELECT * FROM project_materials WHERE project_id = ? ORDER BY sort_order ASC, id ASC', projectId).map((m) => {
    const qty = Number(m.quantity) || 0;
    const locked = Math.min(Number(m.locked_quantity) || 0, qty);
    return { ...m, locked_quantity: locked, remaining_quantity: Math.max(0, qty - locked), progress: qty > 0 ? Math.round((locked / qty) * 100) : 0 };
  });
}

function progressOf(materials) {
  if (!materials.length) return 0;
  const sum = materials.reduce((acc, m) => acc + (Number(m.quantity) > 0 ? Math.min(1, Number(m.locked_quantity) / Number(m.quantity)) : 0), 0);
  return Math.round((sum / materials.length) * 100);
}

function ownProjectForEnterprise(db, project, enterpriseId) {
  if (!enterpriseId) return false;
  if (project.enterprise_id) return project.enterprise_id === enterpriseId;
  return isActiveEnterpriseMember(db, project.owner_user_id, enterpriseId);
}

function projectDetail(db, project, user) {
  const creator = db.get('SELECT id, name, city FROM users WHERE id = ?', project.owner_user_id);
  const enterprise = project.enterprise_id ? db.get('SELECT id, name, city, status, credit_score FROM enterprises WHERE id = ?', project.enterprise_id) : null;
  const materials = materialRows(db, project.id);
  const ownerAccess = projectOwnerAccess(db, project, user);
  const admin = isAdminUser(user);
  const m = getMembership(db, user.id);
  const activeMembership = m && m.status === 'active' && m.enterprise_status === 'active' ? m : null;
  const own = ownProjectForEnterprise(db, project, activeMembership && activeMembership.enterprise_id);
  const canQuote = Boolean(activeMembership && project.status === 'active' && !own && !admin);
  const canViewQuotes = ownerAccess || admin;

  let quotes = [];
  let locks = [];
  if (canViewQuotes) {
    const quoteRows = db.all(`
      SELECT q.*, s.name AS supplier_name, s.city AS supplier_city, s.status AS supplier_status,
             e.name AS enterprise_name, e.city AS enterprise_city, e.credit_score AS enterprise_base_score, e.status AS enterprise_status,
             o.material AS offer_material, o.spec AS offer_spec, o.source_type, o.quality_grade, o.urgent_reason,
             o.monthly_qty AS offer_monthly_qty, o.unit AS offer_unit, o.status AS offer_status
      FROM quotes q
      JOIN suppliers s ON s.id = q.supplier_id
      JOIN enterprises e ON e.id = q.enterprise_id
      JOIN offers o ON o.id = q.offer_id
      WHERE q.project_id = ?
      ORDER BY q.material_id ASC, q.price ASC, q.id ASC
    `, project.id);
    const creditCache = new Map();
    quotes = quoteRows.map((q) => {
      if (!creditCache.has(q.enterprise_id)) {
        const ent = { id: q.enterprise_id, credit_score: q.enterprise_base_score };
        creditCache.set(q.enterprise_id, computeCredit(db, ent));
      }
      return { ...q, enterprise_credit: creditCache.get(q.enterprise_id) };
    });
    locks = db.all(`
      SELECT l.*, s.name AS supplier_name, e.name AS enterprise_name, q.price AS quote_price, pm.name AS material_name, pm.unit AS material_unit
      FROM locks l
      JOIN suppliers s ON s.id = l.supplier_id
      JOIN enterprises e ON e.id = l.enterprise_id
      JOIN quotes q ON q.id = l.quote_id
      JOIN project_materials pm ON pm.id = l.material_id
      WHERE l.project_id = ? AND l.status = 'locked'
      ORDER BY l.created_at DESC
    `, project.id);
  }

  let myQuotes = [];
  let myOffers = [];
  if (activeMembership && !admin) {
    myQuotes = db.all(`
      SELECT q.*, o.spec AS offer_spec, o.source_type, o.quality_grade, o.status AS offer_status
      FROM quotes q JOIN offers o ON o.id = q.offer_id
      WHERE q.project_id = ? AND q.enterprise_id = ? ORDER BY q.material_id ASC
    `, project.id, activeMembership.enterprise_id);
    const offerRows = db.all(`
      SELECT o.id, o.material, o.spec, o.price, o.unit, o.monthly_qty, o.source_type, o.quality_grade, o.lead_days, o.status, s.name AS supplier_name
      FROM offers o JOIN suppliers s ON s.id = o.supplier_id
      WHERE o.enterprise_id = ? AND o.status = 'active' AND s.status = 'active'
        AND lower(trim(o.material)) IN (SELECT lower(trim(name)) FROM project_materials WHERE project_id = ?)
      ORDER BY o.price ASC
    `, activeMembership.enterprise_id, project.id);
    myOffers = priceInsights(db, offerRows).map((o) => ({
      id: o.id, material: o.material, spec: o.spec, price: o.price, unit: o.unit, monthly_qty: o.monthly_qty,
      source_type: o.source_type, quality_grade: o.quality_grade, lead_days: o.lead_days, supplier_name: o.supplier_name,
      price_warning: o.price_warning || ''
    }));
  }

  let bidFile = null;
  if (project.bid_file_id && (ownerAccess || admin)) {
    const file = db.get('SELECT * FROM files WHERE id = ?', project.bid_file_id);
    if (file) bidFile = publicFile(file);
  }

  const ownerName = enterprise ? enterprise.name : (creator ? creator.name : '未知');
  return {
    project: {
      ...project,
      owner_name: ownerName,
      owner_type: enterprise ? 'enterprise' : 'user',
      creator_name: creator ? creator.name : '',
      enterprise_name: enterprise ? enterprise.name : null,
      materials_count: materials.length,
      progress: progressOf(materials)
    },
    materials,
    enterprise,
    bid_file: bidFile,
    quotes,
    locks,
    myQuotes,
    myOffers,
    permissions: {
      owner: ownerAccess,
      admin,
      canEdit: ownerAccess && project.status !== 'closed',
      canClose: (ownerAccess || admin) && project.status !== 'closed',
      canQuote,
      canMatch: project.status === 'active' || ownerAccess || admin,
      canViewQuotes,
      canLock: ownerAccess && project.status === 'active'
    }
  };
}

function registerRoutes(router) {
  router.get('/api/projects', async (ctx) => {
    requireUser(ctx);
    const { db, searchParams, res } = ctx;
    const { page, pageSize, offset } = parsePagination(searchParams, 12, 36);
    const where = ["p.status = 'active'"];
    const params = [];
    const q = String(searchParams.get('q') || '').trim();
    if (q) {
      const like = `%${q}%`;
      where.push(`(p.title LIKE ? OR p.city LIKE ? OR p.description LIKE ? OR EXISTS (SELECT 1 FROM project_materials m WHERE m.project_id = p.id AND (m.name LIKE ? OR m.spec LIKE ?)))`);
      params.push(like, like, like, like, like);
    }
    const city = String(searchParams.get('city') || '').trim();
    if (city) { where.push('p.city LIKE ?'); params.push(`%${city}%`); }
    const material = String(searchParams.get('material') || '').trim();
    if (material) {
      where.push('EXISTS (SELECT 1 FROM project_materials m WHERE m.project_id = p.id AND m.name LIKE ?)');
      params.push(`%${material}%`);
    }
    const stage = String(searchParams.get('stage') || '').trim();
    if (stage) { where.push('p.stage = ?'); params.push(stage); }
    const risk = String(searchParams.get('risk_level') || '').trim();
    if (['small', 'general', 'high'].includes(risk)) { where.push('p.risk_level = ?'); params.push(risk); }
    const sort = String(searchParams.get('sort') || 'newest');
    const orderBy = sort === 'deadline'
      ? "CASE WHEN p.deadline = '' THEN 1 ELSE 0 END ASC, p.deadline ASC, p.created_at DESC"
      : 'p.created_at DESC';
    const whereSql = where.join(' AND ');
    const total = Number(db.get(`SELECT COUNT(*) AS c FROM projects p WHERE ${whereSql}`, ...params).c);
    const rows = db.all(`
      SELECT p.*, u.name AS creator_name, e.name AS enterprise_name
      FROM projects p JOIN users u ON u.id = p.owner_user_id LEFT JOIN enterprises e ON e.id = p.enterprise_id
      WHERE ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?
    `, ...params, pageSize, offset);

    const ids = rows.map((r) => r.id);
    const materialMap = new Map();
    if (ids.length) {
      const marks = ids.map(() => '?').join(',');
      const mats = db.all(`SELECT * FROM project_materials WHERE project_id IN (${marks}) ORDER BY sort_order ASC, id ASC`, ...ids);
      for (const mat of mats) {
        const qty = Number(mat.quantity) || 0;
        const locked = Math.min(Number(mat.locked_quantity) || 0, qty);
        const view = { ...mat, locked_quantity: locked, remaining_quantity: Math.max(0, qty - locked), progress: qty > 0 ? Math.round((locked / qty) * 100) : 0 };
        if (!materialMap.has(mat.project_id)) materialMap.set(mat.project_id, []);
        materialMap.get(mat.project_id).push(view);
      }
    }

    const items = rows.map((row) => {
      const mats = materialMap.get(row.id) || [];
      const enterpriseName = row.enterprise_name;
      return {
        id: row.id, title: row.title, city: row.city, stage: row.stage, risk_level: row.risk_level,
        status: row.status, budget: row.budget, deadline: row.deadline, description: row.description,
        qualification_required: row.qualification_required, created_at: row.created_at,
        owner_name: enterpriseName || row.creator_name,
        owner_type: enterpriseName ? 'enterprise' : 'user',
        materials: mats, progress: progressOf(mats)
      };
    });
    sendJson(res, 200, paginated(items, total, page, pageSize));
  });

  router.get('/api/projects/:id', async (ctx) => {
    const user = requireUser(ctx);
    const { db, res } = ctx;
    const project = db.get('SELECT * FROM projects WHERE id = ?', Number(ctx.params.id));
    if (!project || !canViewProject(db, project, user)) throw new HttpError(404, '项目不存在或尚未通过核验');
    sendJson(res, 200, projectDetail(db, project, user));
  });

  router.post('/api/projects', async (ctx) => {
    const { db, req, res } = ctx;
    const user = requireUser(ctx);
    const body = await readJson(req);
    const m = getMembership(db, user.id);
    if (isAdminUser(user)) {
      // 管理员使用个人账号发布，不归属企业
    } else if (m && !(m.status === 'active' && m.enterprise_status === 'active')) {
      throw new HttpError(403, '企业尚未通过平台审核，暂不能发布项目');
    }
    const enterpriseId = !isAdminUser(user) && m && m.status === 'active' && m.enterprise_status === 'active' ? m.enterprise_id : null;
    const data = readProjectBody(body);
    let bidFile = null;
    if (body.bid_file_id !== undefined && body.bid_file_id !== null && body.bid_file_id !== '') {
      bidFile = validateBidFile(db, Number(body.bid_file_id), user.id, enterpriseId);
    }
    const now = nowISO();
    let id;
    db.transaction(() => {
      const result = db.run(`
        INSERT INTO projects (title, description, city, stage, risk_level, budget, deadline, qualification_required,
          status, bid_file_id, parsed_summary, owner_user_id, enterprise_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?, ?, ?, ?, ?)
      `, data.title, data.description, data.city, data.stage, data.risk_level, data.budget, data.deadline,
      data.qualification_required, bidFile ? bidFile.id : null, data.parsed_summary, user.id, enterpriseId, now, now);
      id = result.lastInsertRowid;
      for (const mat of data.materials) {
        db.run('INSERT INTO project_materials (project_id, name, spec, quantity, unit, target_price, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
          id, mat.name, mat.spec, mat.quantity, mat.unit, mat.target_price, mat.sort_order);
      }
    });
    sendJson(res, 200, { ok: true, id, message: '项目需求已提交，等待平台人工核验' });
  });

  router.put('/api/projects/:id', async (ctx) => {
    const { db, req, res } = ctx;
    const user = requireUser(ctx);
    const id = Number(ctx.params.id);
    const project = db.get('SELECT * FROM projects WHERE id = ?', id);
    if (!project) throw new HttpError(404, '项目不存在');
    if (!projectOwnerAccess(db, project, user)) throw new HttpError(403, '只有项目发布方可以修改项目');
    if (project.status === 'closed') throw new HttpError(409, '已关闭的项目不能修改');
    const body = await readJson(req);
    const data = readProjectBody(body);
    const m = getMembership(db, user.id);
    const enterpriseId = project.enterprise_id || (!isAdminUser(user) && m && m.status === 'active' && m.enterprise_status === 'active' ? m.enterprise_id : null);

    let bidFileId = project.bid_file_id;
    if (Object.prototype.hasOwnProperty.call(body, 'bid_file_id')) {
      if (body.bid_file_id === null || body.bid_file_id === '') {
        bidFileId = null;
      } else {
        bidFileId = validateBidFile(db, Number(body.bid_file_id), user.id, enterpriseId).id;
      }
    }

    const existing = db.all('SELECT * FROM project_materials WHERE project_id = ?', id);
    const payloadIds = new Set(data.materials.filter((x) => x.id).map((x) => x.id));
    for (const old of existing) {
      if (!payloadIds.has(old.id)) {
        const quoteCount = Number(db.get('SELECT COUNT(*) AS c FROM quotes WHERE material_id = ?', old.id).c);
        const lockCount = Number(db.get('SELECT COUNT(*) AS c FROM locks WHERE material_id = ? AND status = ?', old.id, 'locked').c);
        if (quoteCount > 0 || lockCount > 0) {
          throw new HttpError(409, `材料「${old.name}」已有报价或锁定记录，不能删除`);
        }
      }
    }
    for (const mat of data.materials) {
      if (!mat.id) continue;
      const old = existing.find((x) => x.id === mat.id);
      if (!old) throw new HttpError(400, '材料明细与项目不匹配，请刷新后重试');
      if (mat.quantity + 1e-9 < Number(old.locked_quantity)) {
        throw new HttpError(409, `材料「${old.name}」已有 ${old.locked_quantity} ${old.unit} 被锁定，数量不能低于已锁定数量`);
      }
    }

    const now = nowISO();
    db.transaction(() => {
      db.run(`
        UPDATE projects SET title = ?, description = ?, city = ?, stage = ?, risk_level = ?, budget = ?, deadline = ?,
          qualification_required = ?, bid_file_id = ?, parsed_summary = ?, status = 'pending_review', reject_reason = '',
          updated_at = ?, reviewed_by = NULL, reviewed_at = NULL
        WHERE id = ?
      `, data.title, data.description, data.city, data.stage, data.risk_level, data.budget, data.deadline,
      data.qualification_required, bidFileId, data.parsed_summary, now, id);
      for (const mat of data.materials) {
        if (mat.id) {
          db.run('UPDATE project_materials SET name = ?, spec = ?, quantity = ?, unit = ?, target_price = ?, sort_order = ? WHERE id = ? AND project_id = ?',
            mat.name, mat.spec, mat.quantity, mat.unit, mat.target_price, mat.sort_order, mat.id, id);
        } else {
          db.run('INSERT INTO project_materials (project_id, name, spec, quantity, unit, target_price, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)',
            id, mat.name, mat.spec, mat.quantity, mat.unit, mat.target_price, mat.sort_order);
        }
      }
      for (const old of existing) {
        if (!payloadIds.has(old.id)) db.run('DELETE FROM project_materials WHERE id = ? AND project_id = ?', old.id, id);
      }
    });
    sendJson(res, 200, { ok: true, id, message: '项目已更新并重新提交平台核验' });
  });

  router.post('/api/projects/:id/close', async (ctx) => {
    const { db, res } = ctx;
    const user = requireUser(ctx);
    const id = Number(ctx.params.id);
    const project = db.get('SELECT * FROM projects WHERE id = ?', id);
    if (!project) throw new HttpError(404, '项目不存在');
    if (!projectOwnerAccess(db, project, user) && !isAdminUser(user)) throw new HttpError(403, '无权关闭该项目');
    if (project.status === 'closed') throw new HttpError(409, '项目已关闭');
    db.run("UPDATE projects SET status = 'closed', updated_at = ? WHERE id = ?", nowISO(), id);
    sendJson(res, 200, { ok: true, message: '项目已关闭，不再接受报价与锁定' });
  });

  router.post('/api/projects/:id/quotes', async (ctx) => {
    const { db, req, res } = ctx;
    const user = requireUser(ctx);
    if (isAdminUser(user)) throw new HttpError(403, '管理员账号不能提交报价');
    const m = getMembership(db, user.id);
    if (!m || m.status !== 'active' || m.enterprise_status !== 'active') throw new HttpError(403, '企业通过审核后才能提交报价');
    const projectId = Number(ctx.params.id);
    const project = db.get('SELECT * FROM projects WHERE id = ?', projectId);
    if (!project) throw new HttpError(404, '项目不存在');
    if (project.status !== 'active') throw new HttpError(409, '项目尚未上线或已关闭，暂不能报价');
    if (ownProjectForEnterprise(db, project, m.enterprise_id)) throw new HttpError(409, '不能对本企业发布的项目提交报价');

    const body = await readJson(req);
    const materialId = v.number(body.material_id, { label: '材料', min: 1, integer: true });
    const offerId = v.number(body.offer_id, { label: '货源', min: 1, integer: true });
    const price = v.number(body.price, { label: '报价', min: 0.0001, max: 1e12 });
    const quantity = v.number(body.quantity, { label: '报价数量', min: 0.0001, max: 1e9 });
    const delivery_days = v.number(body.delivery_days, { label: '交期', min: 0, max: 365, integer: true, required: false, fallback: 0 });
    const note = v.text(body.note, { label: '报价说明', max: 500 });

    const material = db.get('SELECT * FROM project_materials WHERE id = ? AND project_id = ?', materialId, projectId);
    if (!material) throw new HttpError(404, '项目材料不存在');
    const offer = db.get(`
      SELECT o.*, s.status AS supplier_status, s.enterprise_id AS supplier_enterprise_id
      FROM offers o JOIN suppliers s ON s.id = o.supplier_id WHERE o.id = ?
    `, offerId);
    if (!offer || offer.enterprise_id !== m.enterprise_id) throw new HttpError(404, '只能使用本企业已核验的货源报价');
    if (offer.status !== 'active' || offer.supplier_status !== 'active') throw new HttpError(409, '该货源尚未通过核验、已下线或已重新进入核验');
    if (String(offer.material).trim().toLowerCase() !== String(material.name).trim().toLowerCase()) {
      throw new HttpError(400, '所选货源的材料品类与项目材料不一致');
    }
    if (project.risk_level === 'high' && offer.source_type !== 'normal') {
      throw new HttpError(409, '高安全项目不能使用急售或经济型货源报价');
    }
    const now = nowISO();
    const supplierId = offer.supplier_id;
    db.run(`
      INSERT INTO quotes (project_id, material_id, supplier_id, offer_id, enterprise_id, price, quantity, delivery_days, note, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, material_id, supplier_id) DO UPDATE SET
        offer_id = excluded.offer_id, price = excluded.price, quantity = excluded.quantity,
        delivery_days = excluded.delivery_days, note = excluded.note, created_by = excluded.created_by, updated_at = excluded.updated_at
    `, projectId, materialId, supplierId, offerId, m.enterprise_id, price, quantity, delivery_days, note, user.id, now, now);
    const quote = db.get('SELECT * FROM quotes WHERE project_id = ? AND material_id = ? AND supplier_id = ?', projectId, materialId, supplierId);
    sendJson(res, 200, { ok: true, quote, message: '报价已提交；同一供应商对同一材料只保留一条有效报价' });
  });

  router.post('/api/projects/:id/locks', async (ctx) => {
    const { db, req, res } = ctx;
    const user = requireUser(ctx);
    const projectId = Number(ctx.params.id);
    const project = db.get('SELECT * FROM projects WHERE id = ?', projectId);
    if (!project) throw new HttpError(404, '项目不存在');
    if (!projectOwnerAccess(db, project, user)) throw new HttpError(403, '只有项目发布方可以锁定供货意向');
    if (project.status !== 'active') throw new HttpError(409, '项目尚未上线或已关闭');
    const body = await readJson(req);
    const materialId = v.number(body.material_id, { label: '材料', min: 1, integer: true });
    const quoteId = v.number(body.quote_id, { label: '报价', min: 1, integer: true });
    const quantity = v.number(body.quantity, { label: '锁定数量', min: 0.0001, max: 1e9 });
    const note = v.text(body.note, { label: '锁定说明', max: 300 });

    const quote = db.get(`
      SELECT q.*, o.status AS offer_status, s.status AS supplier_status, e.status AS enterprise_status, o.source_type, o.material AS offer_material, o.supplier_id AS offer_supplier_id
      FROM quotes q JOIN offers o ON o.id = q.offer_id JOIN suppliers s ON s.id = q.supplier_id JOIN enterprises e ON e.id = q.enterprise_id
      WHERE q.id = ? AND q.project_id = ?
    `, quoteId, projectId);
    if (!quote) throw new HttpError(404, '报价不存在');
    if (quote.material_id !== materialId) throw new HttpError(400, '报价与材料不匹配');
    if (quote.offer_status !== 'active' || quote.supplier_status !== 'active' || quote.enterprise_status !== 'active') {
      throw new HttpError(409, '该报价对应的货源已下线或失效，无法锁定，请选择其他有效报价');
    }
    const material = db.get('SELECT * FROM project_materials WHERE id = ? AND project_id = ?', materialId, projectId);
    if (!material) throw new HttpError(404, '项目材料不存在');
    const remaining = Number(material.quantity) - Number(material.locked_quantity);
    if (quantity > remaining + 1e-9) {
      throw new HttpError(409, `剩余可锁定数量不足：当前仅剩 ${Math.max(0, remaining)} ${material.unit}`);
    }
    let lockId;
    db.transaction(() => {
      const result = db.run(`
        INSERT INTO locks (project_id, material_id, quote_id, supplier_id, enterprise_id, quantity, note, status, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'locked', ?, ?)
      `, projectId, materialId, quoteId, quote.supplier_id, quote.enterprise_id, quantity, note, user.id, nowISO());
      lockId = result.lastInsertRowid;
      db.run('UPDATE project_materials SET locked_quantity = locked_quantity + ? WHERE id = ?', quantity, materialId);
    });
    sendJson(res, 200, { ok: true, id: lockId, message: '已记录锁定供货意向；该记录不代表成交、付款或履约担保' });
  });

  router.post('/api/locks/:id/release', async (ctx) => {
    const { db, res } = ctx;
    const user = requireUser(ctx);
    const id = Number(ctx.params.id);
    const lock = db.get('SELECT * FROM locks WHERE id = ?', id);
    if (!lock) throw new HttpError(404, '锁定记录不存在');
    const project = db.get('SELECT * FROM projects WHERE id = ?', lock.project_id);
    if (!project) throw new HttpError(404, '项目不存在');
    if (!projectOwnerAccess(db, project, user)) throw new HttpError(403, '只有项目发布方可以释放锁定');
    if (lock.status !== 'locked') throw new HttpError(409, '该锁定记录已释放');
    db.transaction(() => {
      db.run("UPDATE locks SET status = 'released', released_by = ?, released_at = ? WHERE id = ?", user.id, nowISO(), id);
      db.run('UPDATE project_materials SET locked_quantity = MAX(0, locked_quantity - ?) WHERE id = ?', lock.quantity, lock.material_id);
    });
    sendJson(res, 200, { ok: true, message: '已释放锁定数量' });
  });
}

module.exports = { registerRoutes, projectDetail, readProjectBody };
