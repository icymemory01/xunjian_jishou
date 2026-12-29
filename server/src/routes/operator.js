'use strict';

const { HttpError, sendJson, readJson } = require('../http');
const { nowISO, addDaysISO, requireOperator, parseJSON } = require('../context');
const {
  expireListings, publicListingItem, recordListingEvent, termDaysFor
} = require('../services/listing');
const { computeAllSellerCredits, publicCredit } = require('../services/credit');
const { classifyPrice, listRules } = require('../services/pricing');
const v = require('../validate');

function registerRoutes(router) {
  router.get('/api/operator/overview', async (ctx) => {
    requireOperator(ctx);
    const { db, res } = ctx;
    expireListings(db);
    const creditMap = computeAllSellerCredits(db);
    const now = nowISO();

    const appealRows = db.all(`
      SELECT l.*, u.name AS seller_name, u.city AS seller_city, u.vip_expires_at AS seller_vip_expires_at,
             u.phone AS seller_phone, u.email AS seller_email
      FROM jsq_listings l JOIN users u ON u.id = l.seller_id
      WHERE l.status IN ('blocked','appealing')
      ORDER BY CASE l.status WHEN 'appealing' THEN 0 ELSE 1 END, l.updated_at DESC
    `);
    const appeals = appealRows.map((row) => {
      const credit = creditMap.get(row.seller_id) || { score: 0, grade: 'D', grade_label: '偏低', indicators: { watch_reasons: [], violations_count: 0, blocked_count: 0, response_hours: null }, breakdown: { base: 0, profile: 0, age: 0, response_bonus: 0, violation_deduction: 0, watch_deduction: 0 }, vip_active: false };
      const item = publicListingItem(row, credit, { id: row.seller_id, name: row.seller_name, city: row.seller_city, vip_expires_at: row.seller_vip_expires_at });
      const rule = db.get('SELECT * FROM jsq_price_rules WHERE category = ?', row.category);
      const ev = rule ? classifyPrice(rule, row.price) : null;
      return {
        ...item,
        status: row.status,
        seller_phone: row.seller_phone,
        seller_email: row.seller_email,
        blocked_reason: row.blocked_reason,
        appeal_text: row.appeal_text,
        appeal_result: row.appeal_result,
        appeal_at: row.appeal_at,
        appeal_reviewed_at: row.appeal_reviewed_at,
        current_check: ev ? ev.check : row.price_check,
        cutoff: ev ? ev.cutoff : null,
        seller_credit_full: credit
      };
    });

    const reports = db.all(`
      SELECT r.*, u.name AS reporter_name, u.city AS reporter_city,
             l.category AS listing_category, l.spec AS listing_spec, l.zone AS listing_zone,
             l.status AS listing_status, l.price AS listing_price, l.city AS listing_city, l.seller_id,
             s.name AS seller_name
      FROM jsq_reports r JOIN jsq_listings l ON l.id = r.listing_id JOIN users u ON u.id = r.reporter_id JOIN users s ON s.id = l.seller_id
      WHERE r.status = 'open' ORDER BY r.created_at ASC
    `);

    const activeRows = db.all(`
      SELECT l.*, u.name AS seller_name, u.city AS seller_city, u.vip_expires_at AS seller_vip_expires_at
      FROM jsq_listings l JOIN users u ON u.id = l.seller_id
      WHERE l.status = 'active' AND l.expires_at >= ? ORDER BY l.created_at DESC LIMIT 120
    `, now);
    const listings = activeRows.map((row) => {
      const credit = creditMap.get(row.seller_id);
      const item = publicListingItem(row, credit, { id: row.seller_id, name: row.seller_name, city: row.seller_city, vip_expires_at: row.seller_vip_expires_at });
      return { ...item, status: row.status, contact_phone: row.contact_phone };
    });

    const sellerRows = db.all(`
      SELECT u.* FROM users u
      WHERE u.is_operator = 0 AND COALESCE(u.is_admin, 0) = 0 AND COALESCE(u.is_super_admin, 0) = 0
        AND EXISTS (SELECT 1 FROM jsq_listings l WHERE l.seller_id = u.id)
      ORDER BY u.id ASC
    `);
    const sellers = sellerRows.map((u) => ({
      id: u.id,
      name: u.name,
      phone: u.phone,
      email: u.email,
      city: u.city,
      vip_expires_at: u.vip_expires_at,
      created_at: u.created_at,
      credit: creditMap.get(u.id) || null
    }));

    const vipRequests = db.all(`
      SELECT vr.*, u.name AS seller_name, u.phone AS seller_phone, u.city AS seller_city, u.vip_expires_at
      FROM jsq_vip_requests vr JOIN users u ON u.id = vr.seller_id
      WHERE vr.status = 'pending' ORDER BY vr.created_at ASC
    `);

    const counts = {
      active: Number(db.get("SELECT COUNT(*) AS c FROM jsq_listings WHERE status = 'active' AND expires_at >= ?", now).c),
      active_urgent: Number(db.get("SELECT COUNT(*) AS c FROM jsq_listings WHERE status = 'active' AND zone = 'urgent' AND expires_at >= ?", now).c),
      active_regular: Number(db.get("SELECT COUNT(*) AS c FROM jsq_listings WHERE status = 'active' AND zone = 'regular' AND expires_at >= ?", now).c),
      blocked: Number(db.get("SELECT COUNT(*) AS c FROM jsq_listings WHERE status = 'blocked'").c),
      appealing: Number(db.get("SELECT COUNT(*) AS c FROM jsq_listings WHERE status = 'appealing'").c),
      reports: Number(db.get("SELECT COUNT(*) AS c FROM jsq_reports WHERE status = 'open' AND kind = 'report'").c),
      doubts: Number(db.get("SELECT COUNT(*) AS c FROM jsq_reports WHERE status = 'open' AND kind = 'doubt'").c),
      vip_requests: vipRequests.length,
      sellers: sellers.length
    };

    sendJson(res, 200, {
      counts,
      appeals,
      reports,
      listings,
      sellers,
      priceRules: listRules(db),
      vipRequests,
      operatorContact: ctx.config.operatorContact
    });
  });

  router.post('/api/operator/listings/:id/appeal/approve', async (ctx) => {
    const operator = requireOperator(ctx);
    const { db, res } = ctx;
    const id = Number(ctx.params.id);
    const listing = db.get('SELECT l.*, u.vip_expires_at FROM jsq_listings l JOIN users u ON u.id = l.seller_id WHERE l.id = ?', id);
    if (!listing) throw new HttpError(404, '货源不存在');
    if (listing.status !== 'appealing') throw new HttpError(409, '只有申诉中的货源可以恢复上架');
    const now = nowISO();
    const seller = db.get('SELECT * FROM users WHERE id = ?', listing.seller_id);
    const newExpiry = addDaysISO(now, termDaysFor(seller));
    const expires = listing.expires_at && listing.expires_at > newExpiry ? listing.expires_at : newExpiry;
    db.transaction(() => {
      db.run("UPDATE jsq_listings SET status = 'active', appeal_result = 'approved', appeal_reviewed_at = ?, appeal_reviewed_by = ?, expires_at = ?, updated_at = ? WHERE id = ?", now, operator.id, expires, now, id);
      recordListingEvent(db, id, listing.seller_id, 'appeal_approved', '运营复核通过申诉，恢复上架');
    });
    sendJson(res, 200, { ok: true, message: '已通过申诉，货源恢复上架；拦截与申诉记录仍保留在信用档案中' });
  });

  router.post('/api/operator/listings/:id/appeal/reject', async (ctx) => {
    const operator = requireOperator(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const id = Number(ctx.params.id);
    const listing = db.get('SELECT * FROM jsq_listings WHERE id = ?', id);
    if (!listing) throw new HttpError(404, '货源不存在');
    if (listing.status !== 'appealing') throw new HttpError(409, '只有申诉中的货源可以驳回申诉');
    const note = v.text(body.note, { label: '复核说明', max: 300, fallback: '申诉说明不足以解释异常低价，维持拦截并下架' });
    const now = nowISO();
    db.transaction(() => {
      db.run("UPDATE jsq_listings SET status = 'offline', appeal_result = 'rejected', appeal_reviewed_at = ?, appeal_reviewed_by = ?, updated_at = ? WHERE id = ?", now, operator.id, now, id);
      recordListingEvent(db, id, listing.seller_id, 'appeal_rejected', note);
      db.run("INSERT INTO jsq_credit_events (seller_id, listing_id, type, points, detail, created_by, created_at) VALUES (?, ?, 'violation', 5, ?, ?, ?)", listing.seller_id, id, `异常低价申诉未通过：${note}`, operator.id, now);
    });
    sendJson(res, 200, { ok: true, message: '已驳回申诉并下架货源，记录进入卖家信用档案；卖家可修改后重新发布' });
  });

  router.post('/api/operator/listings/:id/offline', async (ctx) => {
    const operator = requireOperator(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const id = Number(ctx.params.id);
    const listing = db.get('SELECT * FROM jsq_listings WHERE id = ?', id);
    if (!listing) throw new HttpError(404, '货源不存在');
    if (listing.status !== 'active') throw new HttpError(409, '只有已上架的货源可以强制下架');
    const reason = v.text(body.reason, { label: '下架原因', required: true, min: 2, max: 300 });
    const now = nowISO();
    db.run("UPDATE jsq_listings SET status = 'offline', updated_at = ? WHERE id = ?", now, id);
    recordListingEvent(db, id, listing.seller_id, 'offline_operator', reason);
    sendJson(res, 200, { ok: true, message: '货源已强制下架并记录处理原因' });
  });

  router.post('/api/operator/reports/:id/resolve', async (ctx) => {
    const operator = requireOperator(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const id = Number(ctx.params.id);
    const report = db.get('SELECT * FROM jsq_reports WHERE id = ?', id);
    if (!report) throw new HttpError(404, '举报记录不存在');
    if (report.status !== 'open') throw new HttpError(409, '该举报已处理');
    const action = v.oneOf(body.action, ['confirm', 'dismiss'], { label: '处理方式' });
    const note = v.text(body.note, { label: '处理说明', max: 300 });
    const now = nowISO();
    if (action === 'dismiss') {
      db.run("UPDATE jsq_reports SET status = 'dismissed', resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ?", note || '经核验未发现违规', operator.id, now, id);
      sendJson(res, 200, { ok: true, message: '已驳回该举报/存疑标记' });
      return;
    }
    const listing = db.get('SELECT * FROM jsq_listings WHERE id = ?', report.listing_id);
    if (!listing) throw new HttpError(404, '关联货源不存在');
    const points = v.number(body.points, { label: '违规扣分', min: 1, max: 30, integer: true, required: false, fallback: 12 });
    db.transaction(() => {
      db.run("UPDATE jsq_reports SET status = 'resolved', resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ?", note || '经核验成立', operator.id, now, id);
      db.run("UPDATE jsq_listings SET status = 'offline', updated_at = ? WHERE id = ?", now, report.listing_id);
      recordListingEvent(db, report.listing_id, listing.seller_id, 'report_confirmed', `${report.kind === 'doubt' ? '信息存疑' : '举报'}核验成立：${report.reason || report.detail || '未填写'}`);
      db.run("INSERT INTO jsq_credit_events (seller_id, listing_id, type, points, detail, created_by, created_at) VALUES (?, ?, 'violation', ?, ?, ?, ?)",
        listing.seller_id, report.listing_id, points, `举报/存疑核验成立：${report.reason || report.detail || '未填写'}；${note || ''}`.slice(0, 500), operator.id, now);
    });
    sendJson(res, 200, { ok: true, message: '已核实成立：货源下架并记入卖家信用档案' });
  });

  router.post('/api/operator/sellers/:id/violation', async (ctx) => {
    const operator = requireOperator(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const sellerId = String(ctx.params.id || '').trim();
    const seller = db.get('SELECT * FROM users WHERE id = ?', sellerId);
    if (!seller) throw new HttpError(404, '卖家不存在');
    if (seller.is_operator || Number(seller.is_admin) === 1 || Number(seller.is_super_admin) === 1) throw new HttpError(400, '不能给运营账号记录卖家违规');
    const reason = v.text(body.reason, { label: '违规原因', required: true, min: 2, max: 300 });
    const points = v.number(body.points, { label: '扣分', min: 1, max: 30, integer: true, required: false, fallback: 10 });
    db.run("INSERT INTO jsq_credit_events (seller_id, listing_id, type, points, detail, created_by, created_at) VALUES (?, NULL, 'violation', ?, ?, ?, ?)",
      sellerId, points, reason, operator.id, nowISO());
    sendJson(res, 200, { ok: true, message: `已记录卖家违规（扣 ${points} 分）；记录会进入信用面板，并可通过申诉向运营反馈` });
  });

  router.post('/api/operator/price-rules/:id', async (ctx) => {
    const operator = requireOperator(ctx);
    const { db, req, res } = ctx;
    const id = Number(ctx.params.id);
    const body = await readJson(req);
    const rule = db.get('SELECT * FROM jsq_price_rules WHERE id = ?', id);
    if (!rule) throw new HttpError(404, '行情规则不存在');
    const low = v.number(body.market_low, { label: '参考区间下限', min: 1, max: 1e7 });
    const high = v.number(body.market_high, { label: '参考区间上限', min: 1, max: 1e7 });
    if (high <= low) throw new HttpError(400, '参考区间上限必须大于下限');
    const ratio = v.number(body.explainable_ratio, { label: '可解释下限比例', min: 0.3, max: 0.9 });
    const note = v.text(body.note, { label: '规则说明', max: 200 });
    const now = nowISO();
    let rechecked = 0;
    let blocked = 0;
    db.transaction(() => {
      db.run('UPDATE jsq_price_rules SET market_low = ?, market_high = ?, explainable_ratio = ?, note = ?, updated_by = ?, updated_at = ? WHERE id = ?', low, high, ratio, note, operator.id, now, id);
      const newRule = { ...rule, market_low: low, market_high: high, explainable_ratio: ratio };
      const active = db.all("SELECT * FROM jsq_listings WHERE category = ? AND status = 'active'", rule.category);
      for (const listing of active) {
        rechecked += 1;
        const ev = classifyPrice(newRule, listing.price);
        let status = 'active';
        let blockedReason = '';
        if (ev.check === 'abnormal') {
          status = 'blocked';
          blockedReason = `行情参考区间已更新：当前报价低于可解释下限 ¥${ev.cutoff}/吨，已自动拦截，请提交申诉说明。`;
        } else if (ev.check === 'low' && !String(listing.price_reason || '').trim()) {
          status = 'blocked';
          blockedReason = '行情参考区间已更新：当前报价低于参考区间，请补充低价原因后申诉。';
        }
        db.run('UPDATE jsq_listings SET price_ref_low = ?, price_ref_high = ?, price_ref_mid = ?, price_deviation = ?, price_check = ?, status = ?, blocked_reason = ?, updated_at = ? WHERE id = ?',
          ev.low, ev.high, ev.mid, ev.deviation, ev.check, status, blockedReason, now, listing.id);
        if (status === 'blocked') {
          blocked += 1;
          recordListingEvent(db, listing.id, listing.seller_id, 'auto_blocked', blockedReason, null, listing.price);
        }
      }
    });
    sendJson(res, 200, { ok: true, message: `行情规则已更新；已重新核对 ${rechecked} 条在售货源，其中 ${blocked} 条进入自动拦截。` });
  });

  router.post('/api/operator/vip-requests/:id/approve', async (ctx) => {
    const operator = requireOperator(ctx);
    const { db, res } = ctx;
    const id = Number(ctx.params.id);
    const request = db.get('SELECT * FROM jsq_vip_requests WHERE id = ?', id);
    if (!request) throw new HttpError(404, 'VIP 申请不存在');
    if (request.status !== 'pending') throw new HttpError(409, '该申请已处理');
    const seller = db.get('SELECT * FROM users WHERE id = ?', request.seller_id);
    if (!seller) throw new HttpError(404, '卖家不存在');
    const base = seller.vip_expires_at && new Date(seller.vip_expires_at).getTime() > Date.now() ? seller.vip_expires_at : nowISO();
    const expires = addDaysISO(base, 90);
    const now = nowISO();
    db.transaction(() => {
      db.run('UPDATE users SET vip_expires_at = ?, updated_at = ? WHERE id = ?', expires, now, seller.id);
      db.run("UPDATE jsq_vip_requests SET status = 'approved', reviewed_by = ?, reviewed_at = ?, review_note = '已开通 90 天 VIP 信息服务' WHERE id = ?", operator.id, now, id);
    });
    sendJson(res, 200, { ok: true, message: `已开通 VIP 信息服务，有效期至 ${expires.slice(0, 10)}` });
  });

  router.post('/api/operator/vip-requests/:id/reject', async (ctx) => {
    const operator = requireOperator(ctx);
    const { db, req, res } = ctx;
    const body = await readJson(req);
    const id = Number(ctx.params.id);
    const request = db.get('SELECT * FROM jsq_vip_requests WHERE id = ?', id);
    if (!request) throw new HttpError(404, 'VIP 申请不存在');
    if (request.status !== 'pending') throw new HttpError(409, '该申请已处理');
    const note = v.text(body.note, { label: '驳回说明', max: 300, fallback: '暂未通过' });
    db.run("UPDATE jsq_vip_requests SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE id = ?", operator.id, nowISO(), note, id);
    sendJson(res, 200, { ok: true, message: 'VIP 申请已驳回' });
  });
}

module.exports = { registerRoutes };
