'use strict';

const { HttpError, sendJson, readJson } = require('../http');
const { nowISO, requireActiveEnterpriseOwner } = require('../context');
const { isPhone } = require('../security');
const v = require('../validate');

function readSupplierBody(body) {
  const name = v.text(body.name, { label: '供应商名称', required: true, min: 2, max: 60 });
  const city = v.text(body.city, { label: '所在城市', max: 30 });
  const categories = v.stringList(body.categories, { label: '主营品类', maxItems: 12, maxLen: 30 });
  if (!categories.length) throw new HttpError(400, '请至少填写一个主营品类');
  const capacity = v.text(body.capacity, { label: '供应能力', max: 80 });
  const certifications = v.stringList(body.certifications, { label: '资质认证', maxItems: 12, maxLen: 60 });
  const contactName = v.text(body.contact_name, { label: '联系人', max: 30 });
  const contactPhone = v.text(body.contact_phone, { label: '联系电话', max: 20 });
  if (contactPhone && !isPhone(contactPhone)) throw new HttpError(400, '请输入正确的 11 位联系电话');
  const description = v.text(body.description, { label: '供应说明', max: 500 });
  return { name, city, categories, capacity, certifications, contactName, contactPhone, description };
}

function registerRoutes(router) {
  router.post('/api/suppliers', async (ctx) => {
    const { db, req, res } = ctx;
    const { user, membership } = requireActiveEnterpriseOwner(ctx);
    const body = await readJson(req);
    const data = readSupplierBody(body);
    const result = db.run(`
      INSERT INTO suppliers (enterprise_id, name, city, categories, capacity, certifications, contact_name, contact_phone, description, status, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?, ?)
    `, membership.enterprise_id, data.name, data.city, JSON.stringify(data.categories), data.capacity,
    JSON.stringify(data.certifications), data.contactName, data.contactPhone, data.description, user.id, nowISO(), nowISO());
    sendJson(res, 200, { ok: true, id: result.lastInsertRowid, message: '供应商资料已提交，等待平台人工核验' });
  });

  router.put('/api/suppliers/:id', async (ctx) => {
    const { db, req, res } = ctx;
    const { user, membership } = requireActiveEnterpriseOwner(ctx);
    const id = Number(ctx.params.id);
    const existing = db.get('SELECT * FROM suppliers WHERE id = ? AND enterprise_id = ?', id, membership.enterprise_id);
    if (!existing) throw new HttpError(404, '供应商不存在');
    const body = await readJson(req);
    const data = readSupplierBody(body);
    db.run(`
      UPDATE suppliers SET name = ?, city = ?, categories = ?, capacity = ?, certifications = ?, contact_name = ?, contact_phone = ?,
        description = ?, status = 'pending_review', reject_reason = '', updated_at = ?, reviewed_by = NULL, reviewed_at = NULL
      WHERE id = ? AND enterprise_id = ?
    `, data.name, data.city, JSON.stringify(data.categories), data.capacity, JSON.stringify(data.certifications),
    data.contactName, data.contactPhone, data.description, nowISO(), id, membership.enterprise_id);
    sendJson(res, 200, { ok: true, message: '供应商资料已更新并重新提交核验；核验期间其货源暂不对外展示' });
  });
}

module.exports = { registerRoutes, readSupplierBody };
