'use strict';

const { parseJSON } = require('../context');

function gradeOf(score) {
  if (score >= 90) return ['A', '优秀'];
  if (score >= 75) return ['B', '良好'];
  if (score >= 60) return ['C', '一般'];
  return ['D', '偏低'];
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

/**
 * 卖家信用自检（对象是“人和信息”，不是货）：
 * 基准 70 + 资料完整度(0-10) + 账号时长(0-10) + 留言响应(5/0/-5)
 * - 已核实违规扣分（上限 40） - 观察名单（每个原因 3 分，上限 9）。
 * 视频 / 编号 / 质保书照片不作为加分项。
 */
function computeAllSellerCredits(db) {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const cutoff7 = new Date(now - 7 * 86400000).toISOString();
  const cutoff30 = new Date(now - 30 * 86400000).toISOString();

  const users = db.all('SELECT id, name, phone, email, city, is_operator, vip_expires_at, created_at FROM users WHERE is_operator = 0 AND COALESCE(is_admin, 0) = 0 AND COALESCE(is_super_admin, 0) = 0');
  const creditEvents = db.all('SELECT seller_id, points FROM jsq_credit_events');
  const violationMap = new Map();
  for (const e of creditEvents) {
    if (!violationMap.has(e.seller_id)) violationMap.set(e.seller_id, { count: 0, points: 0 });
    const v = violationMap.get(e.seller_id);
    v.count += 1;
    v.points += Number(e.points || 0);
  }

  const blockedMap = new Map();
  for (const row of db.all("SELECT seller_id, COUNT(*) AS c FROM jsq_listing_events WHERE type = 'auto_blocked' GROUP BY seller_id")) {
    blockedMap.set(row.seller_id, Number(row.c));
  }
  const priceChangeMap = new Map();
  for (const row of db.all("SELECT seller_id, COUNT(*) AS c FROM jsq_listing_events WHERE type = 'price_changed' AND created_at >= ? GROUP BY seller_id", cutoff30)) {
    priceChangeMap.set(row.seller_id, Number(row.c));
  }

  const inquiries = db.all('SELECT seller_id, replied_at, created_at FROM jsq_inquiries');
  const inquiryMap = new Map();
  for (const row of inquiries) {
    if (!inquiryMap.has(row.seller_id)) inquiryMap.set(row.seller_id, { open: 0, hours: [], replied: 0 });
    const entry = inquiryMap.get(row.seller_id);
    if (row.replied_at) {
      const diff = (new Date(row.replied_at).getTime() - new Date(row.created_at).getTime()) / 3600000;
      if (Number.isFinite(diff) && diff >= 0) entry.hours.push(diff);
      entry.replied += 1;
    } else {
      entry.open += 1;
    }
  }

  const listings = db.all('SELECT id, seller_id, zone, category, spec, status, images, created_at FROM jsq_listings');
  const fileHash = new Map(db.all('SELECT id, sha256 FROM jsq_files').map((f) => [f.id, f.sha256]));
  const bySeller = new Map();
  const live = [];
  for (const row of listings) {
    if (!bySeller.has(row.seller_id)) bySeller.set(row.seller_id, []);
    bySeller.get(row.seller_id).push(row);
    if (['active', 'blocked', 'appealing'].includes(row.status)) live.push(row);
  }

  const similarCounter = new Map();
  const imageUse = new Map();
  for (const row of live) {
    const key = `${row.seller_id}|${row.zone}|${row.category}|${row.spec}`;
    similarCounter.set(key, (similarCounter.get(key) || 0) + 1);
    for (const fileId of parseJSON(row.images, [])) {
      const hash = fileHash.get(Number(fileId));
      if (!hash) continue;
      if (!imageUse.has(hash)) imageUse.set(hash, new Set());
      imageUse.get(hash).add(row.id);
    }
  }

  const result = new Map();
  for (const user of users) {
    const own = bySeller.get(user.id) || [];
    const ownLive = own.filter((l) => ['active', 'blocked', 'appealing'].includes(l.status));
    const profileFields = [user.name, user.phone, user.email, user.city].filter((v) => String(v || '').trim()).length;
    const profile = Math.round((10 * profileFields) / 4);
    const ageDays = Math.max(0, (now - new Date(user.created_at).getTime()) / 86400000);
    const age = Math.min(10, Math.floor(ageDays / 30));

    const inq = inquiryMap.get(user.id) || { open: 0, hours: [], replied: 0 };
    let responseHours = null;
    if (inq.hours.length) {
      const avg = inq.hours.reduce((a, b) => a + b, 0) / inq.hours.length;
      responseHours = Math.round(avg * 10) / 10;
    }
    const responseBonus = responseHours === null ? 0 : responseHours <= 24 ? 5 : responseHours <= 72 ? 0 : -5;

    const viol = violationMap.get(user.id) || { count: 0, points: 0 };
    const violationDeduction = Math.min(40, viol.points);
    const blockedCount = blockedMap.get(user.id) || 0;
    const priceChanges = priceChangeMap.get(user.id) || 0;

    const watchReasons = [];
    const seenKeys = new Set();
    for (const row of ownLive) {
      const key = `${row.seller_id}|${row.zone}|${row.category}|${row.spec}`;
      if ((similarCounter.get(key) || 0) >= 2) seenKeys.add(key);
    }
    if (seenKeys.size) watchReasons.push('疑似重复发布相似货源');
    if (priceChanges >= 3) watchReasons.push('近 30 天频繁改价');
    const duplicateHashes = new Set();
    for (const row of ownLive) {
      for (const fileId of parseJSON(row.images, [])) {
        const hash = fileHash.get(Number(fileId));
        if (!hash) continue;
        const use = imageUse.get(hash);
        if (use && use.size >= 2) duplicateHashes.add(hash);
      }
    }
    if (duplicateHashes.size) watchReasons.push('图片与其他货源重复');
    if (own.filter((l) => l.created_at >= cutoff7).length >= 5) watchReasons.push('近 7 天高频发布');

    const watchDeduction = Math.min(9, watchReasons.length * 3);
    const score = clamp(70 + profile + age + responseBonus - violationDeduction - watchDeduction, 0, 100);
    const [grade, gradeLabel] = gradeOf(score);

    result.set(user.id, {
      seller_id: user.id,
      score,
      grade,
      grade_label: gradeLabel,
      breakdown: {
        base: 70,
        profile,
        age,
        response_bonus: responseBonus,
        violation_deduction: violationDeduction,
        watch_deduction: watchDeduction
      },
      indicators: {
        violations_count: viol.count,
        blocked_count: blockedCount,
        response_hours: responseHours,
        open_inquiries: inq.open,
        watchlist: watchReasons.length > 0,
        watch_reasons: watchReasons,
        duplicate_images: duplicateHashes.size,
        price_changes_30d: priceChanges
      },
      vip_active: Boolean(user.vip_expires_at && new Date(user.vip_expires_at).getTime() > now),
      active_listings: own.filter((l) => l.status === 'active').length,
      created_at: user.created_at
    });
  }
  return result;
}

function getSellerCredit(db, userId) {
  const map = computeAllSellerCredits(db);
  return map.get(Number(userId)) || null;
}

function publicCredit(credit) {
  if (!credit) return null;
  return {
    score: credit.score,
    grade: credit.grade,
    grade_label: credit.grade_label,
    violations_count: credit.indicators.violations_count,
    blocked_count: credit.indicators.blocked_count,
    response_hours: credit.indicators.response_hours
  };
}

function creditEventsFor(db, sellerId) {
  return db.all(`
    SELECT ce.id, ce.listing_id, ce.type, ce.points, ce.detail, ce.created_at, ce.created_by,
           l.category AS listing_category, l.spec AS listing_spec, l.zone AS listing_zone
    FROM jsq_credit_events ce LEFT JOIN jsq_listings l ON l.id = ce.listing_id
    WHERE ce.seller_id = ? ORDER BY ce.created_at DESC, ce.id DESC
  `, sellerId).map((e) => ({
    ...e,
    type_label: e.type === 'violation' ? '已核实违规' : e.type
  }));
}

module.exports = { computeAllSellerCredits, getSellerCredit, publicCredit, creditEventsFor };
