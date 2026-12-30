'use strict';

const { parseJSON, nowISO, addDaysISO, vipActive } = require('../context');
const { HttpError } = require('../http');
const { classifyPrice, getRuleByCategory } = require('./pricing');
const { computeAllSellerCredits, publicCredit } = require('./credit');

const SCENE_TAGS = ['自建房', '临时设施', '临时围挡', '垫层', '非受力构件', '次要构件'];
const STORAGE_DURATIONS = ['3个月内', '3-6个月', '6-12个月', '1年以上'];
const RUST_LEVELS = ['无明显锈', '轻微浮锈', '局部锈蚀', '明显锈蚀'];
const BASE_QUOTA = 3;
const VIP_QUOTA = 20;
const BASE_TERM_DAYS = 30;
const VIP_TERM_DAYS = 90;

function expireListings(db) {
  db.run("UPDATE jsq_listings SET status = 'expired', updated_at = ? WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at < ?", nowISO(), nowISO());
}

function isVipUser(user) {
  return vipActive(user);
}

function quotaFor(user) {
  return isVipUser(user) ? VIP_QUOTA : BASE_QUOTA;
}

function termDaysFor(user) {
  return isVipUser(user) ? VIP_TERM_DAYS : BASE_TERM_DAYS;
}

function occupyingStatus(status) {
  return ['active', 'blocked', 'appealing'].includes(status);
}

function countQuotaUsed(db, sellerId, excludeId = null) {
  if (excludeId) {
    return Number(db.get("SELECT COUNT(*) AS c FROM jsq_listings WHERE seller_id = ? AND status IN ('active','blocked','appealing') AND id != ?", sellerId, excludeId).c);
  }
  return Number(db.get("SELECT COUNT(*) AS c FROM jsq_listings WHERE seller_id = ? AND status IN ('active','blocked','appealing')", sellerId).c);
}

function recordListingEvent(db, listingId, sellerId, type, detail = '', oldPrice = null, newPrice = null) {
  db.run(
    'INSERT INTO jsq_listing_events (listing_id, seller_id, type, detail, old_price, new_price, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    listingId, sellerId, type, detail, oldPrice, newPrice, nowISO()
  );
}

function blockedReason(evaluation) {
  return `报价 ¥${evaluation.price ?? ''}`.trim();
}

function evaluateListing(db, category, price, priceReason) {
  const rule = getRuleByCategory(db, category);
  const evaluation = classifyPrice(rule, price);
  if (evaluation.check === 'low' && !String(priceReason || '').trim()) {
    throw new HttpError(400, '该报价低于同品类参考区间，需要填写低价原因（可说明急售原因、批次或使用限制）');
  }
  const abnormalReason = `报价明显低于「${rule.category}」参考区间下限的 ${Math.round(rule.explainable_ratio * 100)}% 以下（低于 ¥${evaluation.cutoff}/吨），已自动拦截，等待卖家补充说明与运营复核。`;
  return {
    rule,
    evaluation,
    status: evaluation.check === 'abnormal' ? 'blocked' : 'active',
    blocked_reason: evaluation.check === 'abnormal' ? abnormalReason : ''
  };
}

function completenessScore(listing) {
  let s = 0;
  const desc = String(listing.description || '');
  if (desc.length >= 20) s += 15;
  if (desc.length >= 60) s += 10;
  if (listing.price_check === 'low' && String(listing.price_reason || '').trim()) s += 10;
  const imgs = parseJSON(listing.images, []).length;
  if (imgs >= 1) s += 10;
  if (imgs >= 3) s += 5;
  const scenes = parseJSON(listing.scene_tags, []).length;
  if (listing.zone === 'urgent') {
    if (scenes >= 1) s += 5;
    if (scenes >= 2) s += 5;
  }
  if (String(listing.storage_duration || '').trim()) s += 5;
  if (String(listing.rust_level || '').trim()) s += 5;
  if (String(listing.shape_description || '').trim()) s += 5;
  if (String(listing.contact_phone || '').trim()) s += 10;
  if (listing.can_inspect) s += 5;
  if (listing.has_warranty) s += 5;
  if (listing.has_id_mark) s += 5;
  return Math.max(0, Math.min(100, s));
}

function priceView(listing) {
  return {
    low: listing.price_ref_low,
    high: listing.price_ref_high,
    mid: listing.price_ref_mid,
    deviation: listing.price_deviation,
    check: listing.price_check,
    below_low_percent: listing.price_ref_low > 0 ? Math.round((1 - listing.price / listing.price_ref_low) * 1000) / 10 : 0
  };
}

function publicListingItem(listing, credit, sellerInfo) {
  return {
    id: listing.id,
    seller_id: listing.seller_id,
    zone: listing.zone,
    category: listing.category,
    spec: listing.spec,
    diameter: listing.diameter,
    length: listing.length,
    material_grade: listing.material_grade,
    quantity: listing.quantity,
    unit: listing.unit,
    price: listing.price,
    city: listing.city,
    location: listing.location,
    scene_tags: parseJSON(listing.scene_tags, []),
    storage_duration: listing.storage_duration,
    rust_level: listing.rust_level,
    rust_description: listing.rust_description,
    shape_description: listing.shape_description,
    mixed_specs: Boolean(listing.mixed_specs),
    is_new: Boolean(listing.is_new),
    has_warranty: Boolean(listing.has_warranty),
    has_id_mark: Boolean(listing.has_id_mark),
    can_inspect: Boolean(listing.can_inspect),
    can_small_trial: Boolean(listing.can_small_trial),
    price_reason: listing.price_reason,
    negotiable: Boolean(listing.negotiable),
    pickup_required: Boolean(listing.pickup_required),
    description: listing.description,
    images: parseJSON(listing.images, []),
    views: listing.views,
    inquiries_count: Number(listing.inquiries_count) || 0,
    intents_count: Number(listing.intents_count) || 0,
    replied_count: Number(listing.replied_count) || 0,
    contact_count: Number(listing.contact_count) || 0,
    price_reference: priceView(listing),
    is_low_price: listing.price_check === 'low',
    published_at: listing.published_at,
    expires_at: listing.expires_at,
    created_at: listing.created_at,
    seller: {
      id: sellerInfo.id,
      name: sellerInfo.name,
      city: sellerInfo.city,
      is_vip: Boolean(sellerInfo.vip_expires_at && new Date(sellerInfo.vip_expires_at).getTime() > Date.now()),
      credit: publicCredit(credit)
    }
  };
}

function normalizeCity(value) {
  return String(value || '').trim().replace(/市$/u, '').toLowerCase();
}

function comprehensiveScore(item, credit, listing) {
  const completeness = completenessScore(listing);
  return credit.score * 0.45 + completeness * 0.45 + (item.seller.is_vip ? 6 : 0);
}

/**
 * 公开列表查询。支持普通区 / 急售区与文档中的筛选、排序。
 * @param {object} db
 * @param {object} opts
 */
function listPublicListings(db, opts = {}) {
  // 本平台只展示急售货源；常规货源在 xunjian.wwyl-room.cn。
  const zone = 'urgent';
  const page = Math.max(1, Number(opts.page) || 1);
  const pageSize = Math.min(36, Math.max(1, Number(opts.pageSize) || 12));
  const viewerProjectType = opts.viewerProjectType === 'strict' ? 'strict' : 'relaxed';
  if (zone === 'urgent' && viewerProjectType === 'strict' && opts.riskAck !== true) {
    return { items: [], total: 0, page, pageSize, pages: 1, strictBlocked: true, viewerProjectType };
  }

  expireListings(db);
  const where = ["l.zone = ?", "l.status = 'active'", "l.expires_at >= ?"];
  const params = [zone, nowISO()];

  const addLike = (sql, value) => { where.push(sql); params.push(`%${value}%`); };
  if (opts.category) { where.push('l.category = ?'); params.push(String(opts.category)); }
  if (opts.spec) addLike('l.spec LIKE ?', String(opts.spec).trim());
  if (opts.city) addLike('l.city LIKE ?', String(opts.city).trim());
  if (opts.storage_duration) { where.push('l.storage_duration = ?'); params.push(String(opts.storage_duration)); }
  if (opts.rust_level) { where.push('l.rust_level = ?'); params.push(String(opts.rust_level)); }
  if (opts.has_warranty !== '' && opts.has_warranty !== undefined && opts.has_warranty !== null) { where.push('l.has_warranty = ?'); params.push(opts.has_warranty === '1' || opts.has_warranty === 1 ? 1 : 0); }
  if (opts.has_id_mark !== '' && opts.has_id_mark !== undefined && opts.has_id_mark !== null) { where.push('l.has_id_mark = ?'); params.push(opts.has_id_mark === '1' || opts.has_id_mark === 1 ? 1 : 0); }
  if (opts.can_inspect === '1') where.push('l.can_inspect = 1');
  if (opts.scene) {
    where.push('EXISTS (SELECT 1 FROM json_each(l.scene_tags) je WHERE je.value = ?)');
    params.push(String(opts.scene));
  }
  if (opts.price_min !== undefined && opts.price_min !== '' && Number.isFinite(Number(opts.price_min))) { where.push('l.price >= ?'); params.push(Number(opts.price_min)); }
  if (opts.price_max !== undefined && opts.price_max !== '' && Number.isFinite(Number(opts.price_max))) { where.push('l.price <= ?'); params.push(Number(opts.price_max)); }
  if (opts.q) {
    const like = `%${String(opts.q).trim()}%`;
    where.push('(l.category LIKE ? OR l.spec LIKE ? OR l.material_grade LIKE ? OR l.city LIKE ? OR l.location LIKE ? OR l.description LIKE ? OR u.name LIKE ?)');
    params.push(like, like, like, like, like, like, like);
  }

  const rows = db.all(`
    SELECT l.*, u.name AS seller_name, u.city AS seller_city, u.vip_expires_at AS seller_vip_expires_at,
      (SELECT COUNT(*) FROM jsq_inquiries i WHERE i.listing_id = l.id) AS inquiries_count,
      (SELECT COUNT(*) FROM jsq_inquiries i WHERE i.listing_id = l.id AND i.kind = 'intent') AS intents_count,
      (SELECT COUNT(*) FROM jsq_inquiries i WHERE i.listing_id = l.id AND i.seller_reply IS NOT NULL AND trim(i.seller_reply) <> '') AS replied_count,
      (SELECT COUNT(*) FROM jsq_contact_events c WHERE c.listing_id = l.id) AS contact_count
    FROM jsq_listings l JOIN users u ON u.id = l.seller_id
    WHERE ${where.join(' AND ')}
    ORDER BY l.created_at DESC LIMIT 1000
  `, ...params);

  const credits = computeAllSellerCredits(db);
  let items = rows.map((row) => {
    const credit = credits.get(row.seller_id) || {
      score: 0, grade: 'D', grade_label: '偏低', breakdown: { base: 0, profile: 0, age: 0, response_bonus: 0, violation_deduction: 0, watch_deduction: 0 },
      indicators: { violations_count: 0, blocked_count: 0, response_hours: null, open_inquiries: 0, watchlist: false, watch_reasons: [], duplicate_images: 0, price_changes_30d: 0 }, vip_active: false
    };
    const seller = { id: row.seller_id, name: row.seller_name, city: row.seller_city, vip_expires_at: row.seller_vip_expires_at };
    const base = publicListingItem(row, credit, seller);
    const item = {
      ...base,
      score_credit: credit.score,
      _credit: credit,
      _row: row,
      _comprehensive: comprehensiveScore(base, credit, row)
    };
    return item;
  });

  const minCredit = Number(opts.min_credit);
  if (Number.isFinite(minCredit) && minCredit > 0) items = items.filter((it) => it._credit.score >= minCredit);
  const band = opts.price_band;
  if (band === 'below') items = items.filter((it) => it.price_reference.check === 'low');
  else if (band === 'in_range') items = items.filter((it) => it.price_reference.check === 'normal');
  else if (band === 'below20') items = items.filter((it) => Number(it.price_reference.deviation) >= 20);
  else if (band === 'below30') items = items.filter((it) => Number(it.price_reference.deviation) >= 30);

  const sort = String(opts.sort || 'comprehensive');
  const preferCity = normalizeCity(opts.preferCity || opts.city || '');
  const compareCity = (a, b) => {
    if (!preferCity) return 0;
    const ac = a.city && normalizeCity(a.city) === preferCity ? 0 : 1;
    const bc = b.city && normalizeCity(b.city) === preferCity ? 0 : 1;
    return ac - bc;
  };
  if (sort === 'latest') {
    items.sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)));
  } else if (sort === 'price_asc') {
    items.sort((a, b) => a.price - b.price || b._comprehensive - a._comprehensive);
  } else if (sort === 'price_desc') {
    items.sort((a, b) => b.price - a.price || b._comprehensive - a._comprehensive);
  } else if (sort === 'city') {
    items.sort((a, b) => compareCity(a, b) || b._comprehensive - a._comprehensive);
  } else {
    items.sort((a, b) => b._comprehensive - a._comprehensive || String(b.published_at).localeCompare(String(a.published_at)));
  }

  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize;
  const paged = items.slice(start, start + pageSize).map((it) => {
    const { _credit, _row, _comprehensive, score_credit, ...clean } = it;
    return clean;
  });
  return { items: paged, total, page, pageSize, pages, strictBlocked: false, viewerProjectType };
}

module.exports = {
  SCENE_TAGS, STORAGE_DURATIONS, RUST_LEVELS,
  BASE_QUOTA, VIP_QUOTA, BASE_TERM_DAYS, VIP_TERM_DAYS,
  expireListings, isVipUser, quotaFor, termDaysFor, occupyingStatus, countQuotaUsed,
  recordListingEvent, evaluateListing, completenessScore, priceView,
  publicListingItem, listPublicListings
};
