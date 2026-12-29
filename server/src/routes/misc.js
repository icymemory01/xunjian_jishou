'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const { HttpError, sendJson, readRaw } = require('../http');
const {
  requireUser, decorateUser, isAdminUser, getMembership, projectOwnerAccess, parseJSON
} = require('../context');
const { limiters } = require('../security');
const { computeCredit, KIND_LABELS } = require('../services/credit');
const { canUseFile, publicFile } = require('../services/files');
const pkg = require('../../../package.json');

const DICTS = {
  risk_levels: [
    { value: 'small', label: '自建 / 小型工程', desc: '自建房、小型装修等低安全风险场景' },
    { value: 'general', label: '一般房建 / 市政工程', desc: '常规房建、市政、厂房等项目' },
    { value: 'high', label: '桥梁 / 隧道 / 主体结构', desc: '高安全要求，自动屏蔽急售与经济型货源' }
  ],
  stages: ['前期规划', '设计阶段', '基础施工', '主体施工', '装饰装修', '设备安装', '竣工交付'],
  units: ['吨', '卷', '米', '平方米', '平方米', '立方米', '套', '件', '根', '张', '个', '块', '只', '樘', '台'],
  source_types: [
    { value: 'normal', label: '常规货源' },
    { value: 'urgent', label: '急售货' },
    { value: 'economy', label: '经济型' }
  ],
  quality_grades: [
    { value: 'A', label: 'A 级' },
    { value: 'B', label: 'B 级' },
    { value: 'C', label: 'C 级' }
  ],
  credit_kinds: Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }))
};

function uniqueList(list) {
  return Array.from(new Set(list));
}
DICTS.units = uniqueList(DICTS.units);

function featured(db) {
  const project = db.get(`
    SELECT p.id, p.title, p.city, p.stage, p.risk_level, p.budget, p.deadline, p.created_at,
           u.name AS creator_name, e.name AS enterprise_name,
           (SELECT COUNT(*) FROM project_materials m WHERE m.project_id = p.id) AS materials_count
    FROM projects p JOIN users u ON u.id = p.owner_user_id LEFT JOIN enterprises e ON e.id = p.enterprise_id
    WHERE p.status = 'active' ORDER BY p.created_at DESC LIMIT 1
  `);
  if (project) project.owner_name = project.enterprise_name || project.creator_name;

  const supplier = db.get(`
    SELECT s.id, s.name, s.city, s.categories, s.certifications, s.enterprise_id, s.created_at,
           e.name AS enterprise_name, e.credit_score, e.city AS enterprise_city,
           (SELECT COUNT(*) FROM offers o WHERE o.supplier_id = s.id AND o.status = 'active') AS offer_count
    FROM suppliers s JOIN enterprises e ON e.id = s.enterprise_id
    WHERE s.status = 'active' AND e.status = 'active'
      AND EXISTS (SELECT 1 FROM offers o WHERE o.supplier_id = s.id AND o.status = 'active')
    ORDER BY offer_count DESC, e.credit_score DESC, s.created_at ASC LIMIT 1
  `);
  if (supplier) {
    supplier.categories = parseJSON(supplier.categories, []);
    supplier.certifications = parseJSON(supplier.certifications, []);
    const credit = computeCredit(db, { id: supplier.enterprise_id, credit_score: supplier.credit_score });
    supplier.credit = { score: credit.score, grade: credit.grade };
  }

  const offer = db.get(`
    SELECT o.id, o.material, o.spec, o.price, o.unit, o.source_type, o.quality_grade, o.images, o.created_at,
           s.name AS supplier_name, s.city AS supplier_city, e.name AS enterprise_name
    FROM offers o JOIN suppliers s ON s.id = o.supplier_id JOIN enterprises e ON e.id = o.enterprise_id
    WHERE o.status = 'active' AND s.status = 'active' AND e.status = 'active'
    ORDER BY CASE WHEN o.images != '[]' THEN 0 ELSE 1 END, o.created_at DESC LIMIT 1
  `);
  if (offer) {
    const images = parseJSON(offer.images, []);
    offer.image_url = images.length ? `/uploads/${images[0]}` : null;
    delete offer.images;
  }

  return { project: project || null, supplier: supplier || null, offer: offer || null };
}

function stats(db) {
  const one = (sql) => Number(db.get(sql).c);
  return {
    projects: one("SELECT COUNT(*) AS c FROM projects WHERE status = 'active'"),
    suppliers: one("SELECT COUNT(*) AS c FROM suppliers s JOIN enterprises e ON e.id = s.enterprise_id WHERE s.status = 'active' AND e.status = 'active'"),
    offers: one("SELECT COUNT(*) AS c FROM offers o JOIN suppliers s ON s.id = o.supplier_id JOIN enterprises e ON e.id = o.enterprise_id WHERE o.status = 'active' AND s.status = 'active' AND e.status = 'active'"),
    enterprises: one("SELECT COUNT(*) AS c FROM enterprises WHERE status = 'active'"),
    announcements: one("SELECT COUNT(*) AS c FROM announcements WHERE status = 'archived'"),
    creditRecords: one('SELECT COUNT(*) AS c FROM credit_records')
  };
}

function fileReadable(db, file, user) {
  if (isAdminUser(user)) return true;
  const m = getMembership(db, user.id);
  const enterpriseId = m && m.status === 'active' && m.enterprise_status === 'active' ? m.enterprise_id : null;
  if (canUseFile(db, file, user.id, enterpriseId)) return true;
  if (file.kind === 'bid') {
    const projects = db.all('SELECT * FROM projects WHERE bid_file_id = ?', file.id);
    return projects.some((p) => projectOwnerAccess(db, p, user));
  }
  if (file.kind === 'image') {
    const row = db.get(`
      SELECT COUNT(*) AS c FROM offers o
      JOIN suppliers s ON s.id = o.supplier_id
      JOIN enterprises e ON e.id = o.enterprise_id
      WHERE o.status = 'active' AND s.status = 'active' AND e.status = 'active'
        AND EXISTS (SELECT 1 FROM json_each(o.images) j WHERE j.value = ?)
    `, file.id);
    return Number(row.c) > 0;
  }
  return false;
}

function magicOk(ext, buf) {
  if (!buf || !buf.length) return false;
  if (['.jpg', '.jpeg'].includes(ext)) return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (ext === '.png') return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (ext === '.gif') return buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a';
  if (ext === '.webp') return buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  if (ext === '.pdf') return buf.subarray(0, 5).toString('ascii') === '%PDF-';
  if (ext === '.docx') return buf[0] === 0x50 && buf[1] === 0x4b;
  return true; // txt / md / csv
}

function registerRoutes(router) {
  router.get('/api/health', async (ctx) => {
    sendJson(ctx.res, 200, {
      ok: true, service: 'xunjian-jishou', version: pkg.version, time: new Date().toISOString(),
      aiConfigured: config.ai.configured, otpMode: config.otpMode
    });
  });

  router.get('/api/bootstrap', async (ctx) => {
    const { db, res, user } = ctx;
    const decorated = user ? decorateUser(db, user) : null;
    const body = {
      user: decorated,
      stats: stats(db),
      dictionaries: DICTS,
      featured: decorated ? featured(db) : null,
      latestAnnouncements: decorated ? db.all("SELECT id, title, source_name, published_at FROM announcements WHERE status = 'archived' ORDER BY published_at DESC, created_at DESC LIMIT 3") : [],
      aiConfigured: config.ai.configured,
      version: pkg.version,
      siteName: '寻建'
    };
    sendJson(res, 200, body);
  });

  router.post('/api/uploads', async (ctx) => {
    const user = requireUser(ctx);
    const { db, req, res, searchParams, ip } = ctx;
    if (!limiters.upload.consume(`upload:u${user.id}`, 40, 10 * 60 * 1000)) throw new HttpError(429, '上传过于频繁，请稍后再试');
    const kind = String(searchParams.get('kind') || '').trim();
    if (!['bid', 'image'].includes(kind)) throw new HttpError(400, '上传类型不合法');
    const rawName = String(searchParams.get('filename') || '').trim();
    const baseName = path.basename(rawName.replace(/\\/g, '/')).replace(/[\u0000-\u001f]/g, '').slice(0, 120);
    const ext = path.extname(baseName).toLowerCase();
    const bidExts = ['.pdf', '.docx', '.txt', '.md', '.csv'];
    const imageExts = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];
    const allowed = kind === 'bid' ? bidExts : imageExts;
    if (!baseName || !allowed.includes(ext)) {
      throw new HttpError(400, kind === 'bid' ? '标书仅支持 PDF、Word(.docx)、TXT、Markdown、CSV' : '图片仅支持 JPG、PNG、WebP、GIF');
    }
    const maxBytes = kind === 'bid' ? 10 * 1024 * 1024 : 5 * 1024 * 1024;
    const declared = Number(req.headers['content-length'] || 0);
    if (declared && declared > maxBytes) throw new HttpError(413, `文件不能超过 ${kind === 'bid' ? 10 : 5}MB`);
    const buffer = await readRaw(req, maxBytes);
    if (!buffer.length) throw new HttpError(400, '文件内容为空');
    if (!magicOk(ext, buffer)) throw new HttpError(400, '文件内容与扩展名不符');
    const storedName = `${crypto.randomBytes(16).toString('hex')}${ext}`;
    fs.mkdirSync(config.uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(config.uploadsDir, storedName), buffer);
    const mime = ext === '.png' ? 'image/png' : ['.jpg', '.jpeg'].includes(ext) ? 'image/jpeg' : ext === '.webp' ? 'image/webp'
      : ext === '.gif' ? 'image/gif' : ext === '.pdf' ? 'application/pdf'
      : ext === '.docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'text/plain; charset=utf-8';
    const now = new Date().toISOString();
    const result = db.run(`
      INSERT INTO files (owner_user_id, kind, original_name, stored_name, mime, size, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, user.id, kind, baseName, storedName, mime, buffer.length, now);
    const file = db.get('SELECT * FROM files WHERE id = ?', result.lastInsertRowid);
    sendJson(res, 200, { ...publicFile(file), message: '上传成功' });
  });

  router.get('/uploads/:id', async (ctx) => {
    const user = requireUser(ctx);
    const { db, res } = ctx;
    const file = db.get('SELECT * FROM files WHERE id = ?', Number(ctx.params.id));
    if (!file) throw new HttpError(404, '文件不存在');
    if (!fileReadable(db, file, user)) throw new HttpError(404, '文件不存在或无权访问');
    const filePath = path.join(config.uploadsDir, file.stored_name);
    let stat;
    try { stat = fs.statSync(filePath); } catch (_) { throw new HttpError(404, '文件已丢失'); }
    res.writeHead(200, {
      'Content-Type': file.mime || 'application/octet-stream',
      'Content-Length': stat.size,
      'Content-Disposition': `${file.kind === 'image' ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.original_name)}`,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff'
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

module.exports = { registerRoutes };
