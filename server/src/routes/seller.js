'use strict';

const { HttpError, sendJson, readJson } = require('../http');
const { nowISO, requireUser, decorateUser, vipActive } = require('../context');
const {
  expireListings, quotaFor, termDaysFor, BASE_QUOTA, VIP_QUOTA, BASE_TERM_DAYS, VIP_TERM_DAYS
} = require('../services/listing');
const { computeAllSellerCredits, creditEventsFor } = require('../services/credit');
const { publicListingItem } = require('../services/listing');
const v = require('../validate');

function sellerListingView(row, credit, user) {
  const item = publicListingItem(row, credit, {
    id: user.id, name: user.name, city: user.city, vip_expires_at: user.vip_expires_at
  });
  return {
    ...item,
    status: row.status,
    contact_phone: row.contact_phone,
    contact_wechat: row.contact_wechat,
    blocked_reason: row.blocked_reason,
    appeal_text: row.appeal_text,
    appeal_result: row.appeal_result,
    appeal_at: row.appeal_at,
    appeal_reviewed_at: row.appeal_reviewed_at,
    updated_at: row.updated_at,
    views: row.views
  };
}

function registerRoutes(router) {
  router.get('/api/seller/overview', async (ctx) => {
    const user = requireUser(ctx);
    const { db, res } = ctx;
    expireListings(db);
    const creditMap = computeAllSellerCredits(db);
    const credit = creditMap.get(user.id) || {
      score: 0, grade: 'D', grade_label: '偏低',
      breakdown: { base: 0, profile: 0, age: 0, response_bonus: 0, violation_deduction: 0, watch_deduction: 0 },
      indicators: { violations_count: 0, blocked_count: 0, response_hours: null, open_inquiries: 0, watchlist: false, watch_reasons: [], duplicate_images: 0, price_changes_30d: 0 },
      vip_active: false, active_listings: 0
    };
    const rows = db.all('SELECT * FROM jsq_listings WHERE seller_id = ? ORDER BY updated_at DESC, created_at DESC', user.id);
    const listings = rows.map((row) => sellerListingView(row, credit, user));
    const used = rows.filter((r) => ['active', 'blocked', 'appealing'].includes(r.status)).length;
    const isVip = vipActive(user);
    const limit = quotaFor(user);
    const pendingVip = db.get("SELECT * FROM jsq_vip_requests WHERE seller_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1", user.id) || null;
    const latestVip = db.get('SELECT * FROM jsq_vip_requests WHERE seller_id = ? ORDER BY id DESC LIMIT 1', user.id) || null;

    let vipStats = null;
    if (isVip) {
      const listingIds = rows.map((r) => r.id);
      const views = rows.reduce((sum, r) => sum + Number(r.views || 0), 0);
      const marks = listingIds.length ? listingIds.map(() => '?').join(',') : null;
      const favorites = marks ? Number(db.get(`SELECT COUNT(*) AS c FROM jsq_favorites WHERE listing_id IN (${marks})`, ...listingIds).c) : 0;
      const inquiries = Number(db.get('SELECT COUNT(*) AS c FROM jsq_inquiries WHERE seller_id = ?', user.id).c);
      const contacts = marks ? Number(db.get(`SELECT COUNT(*) AS c FROM jsq_contact_events WHERE listing_id IN (${marks})`, ...listingIds).c) : 0;
      vipStats = { views, favorites, inquiries, contacts, active_listings: rows.filter((r) => r.status === 'active').length, total_listings: rows.length };
    }

    const inquiriesSeller = db.all(`
      SELECT i.*, l.category AS listing_category, l.spec AS listing_spec, l.zone AS listing_zone, l.status AS listing_status,
             u.name AS buyer_name, u.city AS buyer_city
      FROM jsq_inquiries i JOIN jsq_listings l ON l.id = i.listing_id JOIN users u ON u.id = i.buyer_id
      WHERE i.seller_id = ? ORDER BY i.created_at DESC LIMIT 100
    `, user.id);
    const inquiriesBuyer = db.all(`
      SELECT i.*, l.category AS listing_category, l.spec AS listing_spec, l.zone AS listing_zone, l.status AS listing_status,
             u.name AS seller_name, u.city AS seller_city
      FROM jsq_inquiries i JOIN jsq_listings l ON l.id = i.listing_id JOIN users u ON u.id = i.seller_id
      WHERE i.buyer_id = ? ORDER BY i.created_at DESC LIMIT 100
    `, user.id);

    sendJson(res, 200, {
      user: decorateUser(user),
      credit: {
        ...credit,
        events: creditEventsFor(db, user.id)
      },
      listings,
      quota: {
        used, limit, base: BASE_QUOTA, vip: VIP_QUOTA, is_vip: isVip,
        vip_expires_at: user.vip_expires_at || null, term_days: termDaysFor(user), base_term_days: BASE_TERM_DAYS, vip_term_days: VIP_TERM_DAYS
      },
      vip: {
        active: isVip, expires_at: user.vip_expires_at || null, pending_request: pendingVip, latest_request: latestVip, stats: vipStats,
        note: 'VIP 为信息服务：优先展示、更多同时在售货源、更长展示周期和数据统计；不收取交易佣金、保证金，不提供资金托管。由平台运营线下确认后开通。'
      },
      inquiries_seller: inquiriesSeller,
      inquiries_buyer: inquiriesBuyer
    });
  });

  router.post('/api/inquiries/:id/reply', async (ctx) => {
    const user = requireUser(ctx);
    const { db, req, res } = ctx;
    const id = Number(ctx.params.id);
    const inquiry = db.get('SELECT * FROM jsq_inquiries WHERE id = ?', id);
    if (!inquiry) throw new HttpError(404, '留言不存在');
    if (inquiry.seller_id !== user.id) throw new HttpError(403, '只能回复发给自己的留言');
    const body = await readJson(req);
    const reply = v.text(body.reply, { label: '回复内容', required: true, min: 2, max: 1000 });
    const now = nowISO();
    db.run("UPDATE jsq_inquiries SET seller_reply = ?, status = 'replied', replied_at = COALESCE(replied_at, ?) WHERE id = ?", reply, now, id);
    sendJson(res, 200, { ok: true, message: '回复已发送给买家' });
  });

  router.post('/api/seller/vip-apply', async (ctx) => {
    const user = requireUser(ctx);
    const { db, req, res } = ctx;
    if (user.is_operator) throw new HttpError(403, '运营账号不能申请卖家 VIP 服务');
    const body = await readJson(req);
    const note = v.text(body.note, { label: '申请说明', max: 300 });
    if (db.get("SELECT id FROM jsq_vip_requests WHERE seller_id = ? AND status = 'pending'", user.id)) {
      throw new HttpError(409, '你已有待运营审核的 VIP 申请');
    }
    db.run("INSERT INTO jsq_vip_requests (seller_id, note, status, created_at) VALUES (?, ?, 'pending', ?)", user.id, note, nowISO());
    sendJson(res, 200, { ok: true, message: 'VIP 信息服务申请已提交，平台运营会在线下确认后开通；不涉及交易资金与佣金。' });
  });
}

module.exports = { registerRoutes, sellerListingView };
