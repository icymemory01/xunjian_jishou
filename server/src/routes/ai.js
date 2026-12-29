'use strict';

const path = require('node:path');
const config = require('../config');
const { HttpError, sendJson, readJson } = require('../http');
const {
  requireUser, decorateUser, isAdminUser, getMembership
} = require('../context');
const { limiters } = require('../security');
const { validateBidFile, publicFile } = require('../services/files');
const { extractTextFromFile } = require('../services/doc-text');
const ai = require('../services/ai');
const v = require('../validate');

function buildContext(db, user) {
  if (!user) return '当前身份：访客（未登录），只能回答平台通用问题。';
  const d = decorateUser(db, user);
  const labels = { individual: '个人', enterprise_owner: '企业负责人', platform_admin: '平台管理员', super_admin: '总管理' };
  const lines = [`当前登录身份：${labels[d.role] || d.role}`];
  if (!isAdminUser(user) && d.membership && d.membership.active && d.enterprise) {
    lines.push(`所属企业：${d.enterprise.name}（${d.enterprise.city || '城市未填'}），企业已通过平台审核。`);
  } else if (!isAdminUser(user) && d.membership) {
    lines.push('关联企业目前处于待审核或被驳回状态，企业业务不可用。');
  }
  if (isAdminUser(user)) {
    lines.push('平台待审核数量：' + [
      ['项目', 'projects', 'pending_review'],
      ['企业', 'enterprises', 'pending_review'],
      ['供应商', 'suppliers', 'pending_review'],
      ['货源', 'offers', 'pending_review'],
      ['线索', 'clues', 'pending']
    ].map(([label, table, status]) => `${label} ${db.get(`SELECT COUNT(*) AS c FROM ${table} WHERE status = ?`, status).c}`).join('、') + '。');
    if (user.is_super_admin) {
      lines.push(`待审批管理员申请：${db.get("SELECT COUNT(*) AS c FROM admin_applications WHERE status = 'pending'").c}。`);
    }
    lines.push('AI 给出的审核建议仅作提示，审核必须由管理员人工确认。');
  }
  return lines.join('\n');
}

function guard(limiter, key, limit, windowMs, message) {
  if (!limiters[limiter].consume(key, limit, windowMs)) throw new HttpError(429, message || '请求过于频繁，请稍后再试');
}

function registerRoutes(router) {
  router.post('/api/ai/chat', async (ctx) => {
    const { db, req, res, user, ip } = ctx;
    const body = await readJson(req);
    guard('aiChat', `chat:${user ? `u${user.id}` : `ip${ip}`}`, 25, 60 * 1000, 'AI 助手请求过于频繁，请稍后再试');
    const message = v.text(body.message, { label: '问题', required: true, min: 1, max: 2000 });
    const history = [];
    if (Array.isArray(body.history)) {
      for (const item of body.history.slice(-6)) {
        if (!item || !['user', 'assistant'].includes(item.role)) continue;
        const content = String(item.content || '').trim().slice(0, 2000);
        if (content) history.push({ role: item.role, content });
      }
    }
    const contextText = buildContext(db, user);
    const result = await ai.chat({ message, history, contextText });
    sendJson(res, 200, { reply: result.reply, source: result.source, degraded: Boolean(result.degraded), configured: config.ai.configured });
  });

  router.post('/api/ai/polish', async (ctx) => {
    const user = requireUser(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    guard('aiPolish', `polish:u${user.id}`, 20, 60 * 1000);
    const text = v.text(body.text, { label: '货源描述', required: true, min: 1, max: 1500 });
    const result = await ai.polish(text);
    sendJson(res, 200, { text: result.text, source: result.source, degraded: Boolean(result.degraded) });
  });

  router.post('/api/ai/parse-bid', async (ctx) => {
    const user = requireUser(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    guard('aiParse', `parse:u${user.id}`, 8, 10 * 60 * 1000, '标书识别过于频繁，请稍后再试');
    let text = String(body.text || '').trim();
    let fileInfo = null;
    if (body.fileId !== undefined && body.fileId !== null && body.fileId !== '') {
      const m = getMembership(db, user.id);
      const enterpriseId = m && m.status === 'active' && m.enterprise_status === 'active' ? m.enterprise_id : null;
      const file = validateBidFile(db, Number(body.fileId), user.id, enterpriseId);
      const extracted = await extractTextFromFile(path.join(config.uploadsDir, file.stored_name), file.original_name);
      if (extracted.text && extracted.text.trim()) text = extracted.text;
      fileInfo = publicFile(file);
    }
    if (text.length < 10) throw new HttpError(400, '请填写标书文本，或上传包含文字的标书文件（PDF / Word(.docx) / TXT）');
    const parsed = await ai.parseBidText(text.slice(0, 60000));
    sendJson(res, 200, {
      ...parsed,
      file: fileInfo,
      configured: config.ai.configured,
      degraded: Boolean(parsed.degraded),
      note: parsed.materials.length ? '识别结果仅供填表参考，请人工核对材料、数量与单位' : '未能从文本中自动识别出材料，请手动补充'
    });
  });
}

module.exports = { registerRoutes };
