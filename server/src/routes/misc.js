'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const config = require('../config');
const { HttpError, sendJson, readRaw } = require('../http');
const { decorateUser, requireUser, isOperatorUser, nowISO } = require('../context');
const { limiters } = require('../security');
const { listRules } = require('../services/pricing');
const { listPublicListings, SCENE_TAGS, STORAGE_DURATIONS, RUST_LEVELS, BASE_QUOTA, VIP_QUOTA, BASE_TERM_DAYS, VIP_TERM_DAYS } = require('../services/listing');
const pkg = require('../../../package.json');

const DICTS = {
  scene_tags: SCENE_TAGS,
  storage_durations: STORAGE_DURATIONS,
  rust_levels: RUST_LEVELS,
  zones: [
    { value: 'regular', label: '常规货源', desc: '新货、带质保资料的合规货源' },
    { value: 'urgent', label: '急售区', desc: '尾货、余料、旧库存等状态不确定的低价货源' }
  ],
  urgent_sort: [
    { value: 'comprehensive', label: '综合' },
    { value: 'latest', label: '最新' },
    { value: 'price_asc', label: '价格从低到高' },
    { value: 'price_desc', label: '价格从高到低' },
    { value: 'city', label: '同城优先' }
  ],
  regular_sort: [
    { value: 'comprehensive', label: '综合' },
    { value: 'latest', label: '最新' },
    { value: 'price_asc', label: '价格从低到高' },
    { value: 'price_desc', label: '价格从高到低' },
    { value: 'city', label: '同城优先' }
  ]
};

function magicOk(ext, buf) {
  if (!buf || !buf.length) return false;
  if (['.jpg', '.jpeg'].includes(ext)) return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (ext === '.png') return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (ext === '.gif') return buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a';
  if (ext === '.webp') return buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

function registerRoutes(router) {
  router.get('/api/health', async (ctx) => {
    sendJson(ctx.res, 200, {
      ok: true, service: 'xunjian-jishou', version: pkg.version, time: new Date().toISOString(), otpMode: config.otpMode
    });
  });

  router.get('/api/bootstrap', async (ctx) => {
    const { db, res, user } = ctx;
    const rules = listRules(db);
    const featured = listPublicListings(db, {
      zone: 'urgent', pageSize: 4, sort: 'comprehensive', riskAck: true, viewerProjectType: 'relaxed'
    });
    const counts = {
      regular_active: Number(db.get("SELECT COUNT(*) AS c FROM jsq_listings WHERE status = 'active' AND zone = 'regular' AND expires_at >= ?", nowISO()).c),
      urgent_active: Number(db.get("SELECT COUNT(*) AS c FROM jsq_listings WHERE status = 'active' AND zone = 'urgent' AND expires_at >= ?", nowISO()).c),
      sellers: Number(db.get("SELECT COUNT(*) AS c FROM users WHERE is_operator = 0 AND COALESCE(is_admin, 0) = 0 AND COALESCE(is_super_admin, 0) = 0 AND EXISTS (SELECT 1 FROM jsq_listings l WHERE l.seller_id = users.id)").c)
    };
    sendJson(res, 200, {
      user: user ? decorateUser(user) : null,
      dictionaries: {
        ...DICTS,
        price_rules: rules,
        categories: rules.map((r) => r.category),
        quotas: { base: BASE_QUOTA, vip: VIP_QUOTA, base_term_days: BASE_TERM_DAYS, vip_term_days: VIP_TERM_DAYS }
      },
      stats: counts,
      urgentFeatured: featured.items,
      operatorContact: config.operatorContact,
      version: pkg.version,
      siteName: config.siteName
    });
  });

  router.post('/api/uploads', async (ctx) => {
    const user = requireUser(ctx);
    const { db, req, res, searchParams } = ctx;
    if (!limiters.upload.consume(`upload:u${user.id}`, 40, 10 * 60 * 1000)) throw new HttpError(429, '上传过于频繁，请稍后再试');
    const rawName = String(searchParams.get('filename') || '').trim();
    const baseName = path.basename(rawName.replace(/\\/g, '/')).replace(/[\u0000-\u001f]/g, '').slice(0, 120);
    const ext = path.extname(baseName).toLowerCase();
    if (!baseName || !['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)) {
      throw new HttpError(400, '仅支持 JPG、PNG、WebP、GIF 图片');
    }
    const maxBytes = 5 * 1024 * 1024;
    const declared = Number(req.headers['content-length'] || 0);
    if (declared && declared > maxBytes) throw new HttpError(413, '图片不能超过 5MB');
    const buffer = await readRaw(req, maxBytes);
    if (!buffer.length) throw new HttpError(400, '文件内容为空');
    if (!magicOk(ext, buffer)) throw new HttpError(400, '文件内容与图片扩展名不符');
    const storedName = `${crypto.randomBytes(16).toString('hex')}${ext}`;
    fs.mkdirSync(config.uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(config.uploadsDir, storedName), buffer);
    const mime = ext === '.png' ? 'image/png' : ['.jpg', '.jpeg'].includes(ext) ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/gif';
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const now = nowISO();
    const result = db.run(
      'INSERT INTO jsq_files (owner_user_id, original_name, stored_name, mime, size, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      user.id, baseName, storedName, mime, buffer.length, sha256, now
    );
    sendJson(res, 200, { ok: true, id: result.lastInsertRowid, name: baseName, url: `/uploads/${result.lastInsertRowid}`, size: buffer.length, message: '图片已上传；仅作为卖家自行展示，平台不对真实性作判断' });
  });

  router.get('/uploads/:id', async (ctx) => {
    const { db, res, user } = ctx;
    const file = db.get('SELECT * FROM jsq_files WHERE id = ?', Number(ctx.params.id));
    if (!file) throw new HttpError(404, '文件不存在');
    const own = Boolean(user && (user.id === file.owner_user_id || isOperatorUser(user)));
    let used = false;
    if (!own) {
      const row = db.get(`
        SELECT 1 FROM jsq_listings l, json_each(l.images) j
        WHERE l.status = 'active' AND l.expires_at >= ? AND j.value = ? LIMIT 1
      `, nowISO(), file.id);
      used = Boolean(row);
    }
    if (!own && !used) throw new HttpError(404, '文件不存在或未公开');
    const filePath = path.join(config.uploadsDir, file.stored_name);
    let stat;
    try { stat = fs.statSync(filePath); } catch (_) { throw new HttpError(404, '文件已丢失'); }
    res.writeHead(200, {
      'Content-Type': file.mime || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': own ? 'private, max-age=3600' : 'public, max-age=3600',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.original_name)}`,
      'X-Content-Type-Options': 'nosniff'
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

module.exports = { registerRoutes };
