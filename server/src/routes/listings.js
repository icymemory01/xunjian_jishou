'use strict';

const { HttpError, sendJson, readJson } = require('../http');
const {
  nowISO, addDaysISO, parseJSON, requireUser, isOperatorUser, requireOperator
} = require('../context');
const {
  SCENE_TAGS, STORAGE_DURATIONS, RUST_LEVELS,
  expireListings, isVipUser, quotaFor, termDaysFor, occupyingStatus, countQuotaUsed,
  recordListingEvent, evaluateListing, publicListingItem, listPublicListings
} = require('../services/listing');
const { computeAllSellerCredits, publicCredit } = require('../services/credit');
const { getRuleByCategory, classifyPrice } = require('../services/pricing');
const { isPhone } = require('../security');
const v = require('../validate');

const bool = (value) => value === true || value === 1 || value === '1' || value === 'true' || value === 'on';

function readListingBody(db, body, userId) {
  // 本站只做急售；常规新货货源请到 xunjian.wwyl-room.cn。
  if (body.zone && body.zone !== 'urgent') {
    throw new HttpError(400, '本平台只发布急售货源；常规货源请前往 xunjian.wwyl-room.cn');
  }
  const zone = 'urgent';
  const category = v.text(body.category, { label: '品类', required: true, max: 30 });
  const rule = getRuleByCategory(db, category);
  const spec = v.text(body.spec, { label: '规格', required: true, max: 80 });
  const diameter = v.text(body.diameter, { label: '直径', max: 30 });
  const length = v.text(body.length, { label: '长度', max: 30 });
  const material_grade = v.text(body.material_grade, { label: '材质/牌号', max: 40 });
  const quantity = v.number(body.quantity, { label: '数量', min: 0.0001, max: 1e9 });
  const price = v.number(body.price, { label: '期望价格', min: 0.0001, max: 1e7 });
  const city = v.text(body.city, { label: '存放城市', required: true, max: 30 });
  const location = v.text(body.location, { label: '存放地点', max: 100 });

  let scene_tags = v.stringList(body.scene_tags, { label: '适用场景', maxItems: 6, maxLen: 20 });
  for (const tag of scene_tags) {
    if (!SCENE_TAGS.includes(tag)) throw new HttpError(400, `适用场景标签不合法：${tag}`);
  }
  if (!scene_tags.length) throw new HttpError(400, '急售货源至少选择一个适用场景标签');

  const storage_duration = v.text(body.storage_duration, { label: '存放时长', max: 20 });
  const rust_level = v.text(body.rust_level, { label: '锈蚀外观', max: 20 });
  if (storage_duration && !STORAGE_DURATIONS.includes(storage_duration)) throw new HttpError(400, '存放时长不合法');
  if (rust_level && !RUST_LEVELS.includes(rust_level)) throw new HttpError(400, '锈蚀外观选项不合法');
  if (!storage_duration) throw new HttpError(400, '急售货源请选择存放时长');
  if (!rust_level) throw new HttpError(400, '急售货源请选择锈蚀外观');
  const rust_description = v.text(body.rust_description, { label: '锈蚀/外观事实描述', max: 500 });
  const shape_description = v.text(body.shape_description, { label: '形态/捆扎描述', max: 200 });
  const mixed_specs = bool(body.mixed_specs);

  const is_new = bool(body.is_new);
  const has_warranty = bool(body.has_warranty);
  const has_id_mark = bool(body.has_id_mark);
  const can_inspect = bool(body.can_inspect);
  const can_small_trial = bool(body.can_small_trial);

  const description = v.text(body.description, { label: '补充说明', required: true, min: 10, max: 1000 });
  const price_reason = v.text(body.price_reason, { label: '低价原因', max: 300 });
  const negotiable = body.negotiable === undefined ? true : bool(body.negotiable);
  const pickup_required = bool(body.pickup_required);
  const contact_phone = v.text(body.contact_phone, { label: '联系电话', required: true, max: 20 });
  if (!isPhone(contact_phone)) throw new HttpError(400, '请输入正确的 11 位联系电话');
  const contact_wechat = v.text(body.contact_wechat, { label: '微信', max: 60 });
  const images = v.intList(body.images, { label: '货源图片', maxItems: 6 });
  for (const id of images) {
    if (!db.get('SELECT id FROM jsq_files WHERE id = ? AND owner_user_id = ?', id, userId)) {
      throw new HttpError(400, '图片附件不存在或无权使用');
    }
  }

  const ev = evaluateListing(db, category, price, price_reason);
  const { evaluation } = ev;

  return {
    zone, category, rule, spec, diameter, length, material_grade, quantity, unit: '吨', price, city, location,
    scene_tags, storage_duration, rust_level, rust_description, shape_description, mixed_specs,
    is_new, has_warranty, has_id_mark, can_inspect, can_small_trial,
    description, price_reason, negotiable, pickup_required, contact_phone, contact_wechat, images,
    evaluation, status: ev.status, blocked_reason: ev.blocked_reason
  };
}

function serializeOwnListing(row) {
  return {
    ...publicListingItem(row, {
      score: 0, grade: 'D', grade_label: '偏低', breakdown: { base: 0, profile: 0, age: 0, response_bonus: 0, violation_deduction: 0, watch_deduction: 0 },
      indicators: { violations_count: 0, blocked_count: 0, response_hours: null, open_inquiries: 0, watchlist: false, watch_reasons: [], duplicate_images: 0, price_changes_30d: 0 }, vip_active: false
    }, { id: row.seller_id, name: row.seller_name, city: row.seller_city, vip_expires_at: row.seller_vip_expires_at }),
    status: row.status,
    contact_phone: row.contact_phone,
    contact_wechat: row.contact_wechat,
    blocked_reason: row.blocked_reason,
    appeal_text: row.appeal_text,
    appeal_result: row.appeal_result,
    appeal_at: row.appeal_at,
    appeal_reviewed_at: row.appeal_reviewed_at,
    updated_at: row.updated_at
  };
}

function getListingForOwner(db, listingId, userId) {
  return db.get(`
    SELECT l.*, u.name AS seller_name, u.city AS seller_city, u.vip_expires_at AS seller_vip_expires_at
    FROM jsq_listings l JOIN users u ON u.id = l.seller_id WHERE l.id = ?
  `, listingId);
}

function registerRoutes(router) {
  // 公开货源列表
  router.get('/api/listings', async (ctx) => {
    const { db, searchParams, res, user } = ctx;
    const zone = 'urgent';
    const projectType = searchParams.get('project_type') || (user ? user.project_type : 'relaxed');
    const riskAck = searchParams.get('risk_ack') === '1';
    const page = Number(searchParams.get('page') || 1);
    const pageSize = Number(searchParams.get('pageSize') || 12);
    const result = listPublicListings(db, {
      zone,
      page, pageSize,
      viewerProjectType: projectType === 'strict' ? 'strict' : 'relaxed',
      riskAck,
      preferCity: user ? user.city : '',
      category: searchParams.get('category') || '',
      spec: searchParams.get('spec') || '',
      q: searchParams.get('q') || '',
      city: searchParams.get('city') || '',
      price_min: searchParams.get('price_min') || '',
      price_max: searchParams.get('price_max') || '',
      price_band: searchParams.get('price_band') || '',
      storage_duration: searchParams.get('storage_duration') || '',
      rust_level: searchParams.get('rust_level') || '',
      has_warranty: searchParams.get('has_warranty') ?? '',
      has_id_mark: searchParams.get('has_id_mark') ?? '',
      can_inspect: searchParams.get('can_inspect') || '',
      scene: searchParams.get('scene') || '',
      min_credit: searchParams.get('min_credit') || '',
      sort: searchParams.get('sort') || 'comprehensive'
    });
    sendJson(res, 200, result);
  });

  // 公开货源详情（卖家 / 运营可查看自己/全部状态）
  router.get('/api/listings/:id', async (ctx) => {
    const { db, res, user } = ctx;
    const id = Number(ctx.params.id);
    expireListings(db);
    const row = db.get(`
      SELECT l.*, u.name AS seller_name, u.city AS seller_city, u.vip_expires_at AS seller_vip_expires_at,
        (SELECT COUNT(*) FROM jsq_inquiries i WHERE i.listing_id = l.id) AS inquiries_count,
        (SELECT COUNT(*) FROM jsq_inquiries i WHERE i.listing_id = l.id AND i.kind = 'intent') AS intents_count,
        (SELECT COUNT(*) FROM jsq_inquiries i WHERE i.listing_id = l.id AND i.seller_reply IS NOT NULL AND trim(i.seller_reply) <> '') AS replied_count,
        (SELECT COUNT(*) FROM jsq_contact_events c WHERE c.listing_id = l.id) AS contact_count
      FROM jsq_listings l JOIN users u ON u.id = l.seller_id WHERE l.id = ?
    `, id);
    if (!row) throw new HttpError(404, '货源不存在');
    const owner = Boolean(user && user.id === row.seller_id);
    const operator = isOperatorUser(user);
    const publicVisible = row.zone === 'urgent' && row.status === 'active' && row.expires_at >= nowISO();
    if (!publicVisible && !owner && !operator) throw new HttpError(404, '货源不存在或已下架');
    const credits = computeAllSellerCredits(db);
    const credit = credits.get(row.seller_id) || null;
    const seller = { id: row.seller_id, name: row.seller_name, city: row.seller_city, vip_expires_at: row.seller_vip_expires_at };
    const item = publicListingItem(row, credit, seller);
    item.status = row.status;
    const rule = db.get('SELECT * FROM jsq_price_rules WHERE category = ?', row.category);
    if (rule) {
      const ev = classifyPrice(rule, row.price);
      item.price_reference = { ...item.price_reference, cutoff: ev.cutoff, rule_low: rule.market_low, rule_high: rule.market_high, rule_ratio: rule.explainable_ratio };
      item.current_check = ev.check;
    }
    const canManage = owner || operator;
    if (canManage) {
      item.status = row.status;
      item.contact_phone = row.contact_phone;
      item.contact_wechat = row.contact_wechat;
      item.blocked_reason = row.blocked_reason;
      item.appeal_text = row.appeal_text;
      item.appeal_result = row.appeal_result;
      item.appeal_at = row.appeal_at;
      item.appeal_reviewed_at = row.appeal_reviewed_at;
    }
    const doubtCount = Number(db.get("SELECT COUNT(*) AS c FROM jsq_reports WHERE listing_id = ? AND kind = 'doubt' AND status = 'open'", id).c);
    const reportCount = Number(db.get("SELECT COUNT(*) AS c FROM jsq_reports WHERE listing_id = ? AND kind = 'report' AND status = 'open'", id).c);
    if (publicVisible) {
      db.run('UPDATE jsq_listings SET views = views + 1 WHERE id = ?', id);
      item.views += 1;
    }
    let favorite = false;
    let myInquiries = [];
    if (user) {
      favorite = Boolean(db.get('SELECT 1 FROM jsq_favorites WHERE user_id = ? AND listing_id = ?', user.id, id));
      myInquiries = db.all('SELECT id, kind, message, intent_quantity, intent_price, seller_reply, status, created_at, replied_at FROM jsq_inquiries WHERE listing_id = ? AND buyer_id = ? ORDER BY created_at DESC', id, user.id);
    }
    let events = [];
    if (canManage) {
      events = db.all('SELECT type, detail, old_price, new_price, created_at FROM jsq_listing_events WHERE listing_id = ? ORDER BY created_at DESC LIMIT 50', id);
    }
    sendJson(res, 200, {
      listing: item,
      seller_credit_full: canManage ? credit : undefined,
      events: canManage ? events : undefined,
      open_doubts: doubtCount,
      open_reports: reportCount,
      favorite,
      my_inquiries: myInquiries,
      viewer: {
        is_logged_in: Boolean(user),
        is_owner: owner,
        is_operator: operator,
        project_type: user ? user.project_type : 'relaxed',
        requires_risk_ack: Boolean(row.zone === 'urgent' && user && user.project_type === 'strict' && !owner && !operator)
      }
    });
  });

  // 发布新货源
  router.post('/api/listings', async (ctx) => {
    const user = requireUser(ctx);
    const { db, req, res } = ctx;
    if (isOperatorUser(user)) throw new HttpError(403, '运营账号不能发布货源，请使用普通账号');
    const body = await readJson(req);
    const data = readListingBody(db, body, user.id);
    expireListings(db);
    const used = countQuotaUsed(db, user.id);
    const limit = quotaFor(user);
    if (used >= limit) {
      throw new HttpError(409, `当前可同时发布的货源额度已用完（${used}/${limit}）。${isVipUser(user) ? '请先下架或到期部分货源' : '可申请 VIP 信息服务提升额度，或先下架旧货源'}`);
    }
    const now = nowISO();
    const expires = addDaysISO(now, termDaysFor(user));
    let id;
    db.transaction(() => {
      const r = db.run(`
        INSERT INTO jsq_listings (
          seller_id, zone, status, category, spec, diameter, length, material_grade, quantity, unit, price, city, location,
          scene_tags, storage_duration, rust_level, rust_description, shape_description, mixed_specs,
          is_new, has_warranty, has_id_mark, can_inspect, can_small_trial,
          price_reason, negotiable, pickup_required, contact_phone, contact_wechat, description, images,
          price_ref_low, price_ref_high, price_ref_mid, price_deviation, price_check,
          blocked_reason, created_at, updated_at, published_at, expires_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      user.id, data.zone, data.status, data.category, data.spec, data.diameter, data.length, data.material_grade,
      data.quantity, data.unit, data.price, data.city, data.location, JSON.stringify(data.scene_tags), data.storage_duration,
      data.rust_level, data.rust_description, data.shape_description, data.mixed_specs ? 1 : 0,
      data.is_new ? 1 : 0, data.has_warranty ? 1 : 0, data.has_id_mark ? 1 : 0, data.can_inspect ? 1 : 0, data.can_small_trial ? 1 : 0,
      data.price_reason, data.negotiable ? 1 : 0, data.pickup_required ? 1 : 0, data.contact_phone, data.contact_wechat,
      data.description, JSON.stringify(data.images),
      data.evaluation.low, data.evaluation.high, data.evaluation.mid, data.evaluation.deviation, data.evaluation.check,
      data.blocked_reason, now, now, now, expires);
      id = r.lastInsertRowid;
      recordListingEvent(db, id, user.id, 'created', '发布急售货源', null, data.price);
      if (data.status === 'blocked') recordListingEvent(db, id, user.id, 'auto_blocked', data.blocked_reason, null, data.price);
    });
    const message = data.status === 'blocked'
      ? `货源已提交，但报价处于异常区间，已自动拦截并等待你补充说明；当前额度 ${used + 1}/${limit}。请到卖家中心提交申诉说明。`
      : `货源已发布，当前额度 ${used + 1}/${limit}。${data.evaluation.check === 'low' ? '该报价低于同品类参考区间，已标记为低价并记录低价原因。' : ''}`;
    sendJson(res, 200, {
      ok: true, id, status: data.status, message,
      price: { low: data.evaluation.low, high: data.evaluation.high, mid: data.evaluation.mid, deviation: data.evaluation.deviation, check: data.evaluation.check }
    });
  });

  // 修改货源（仅 seller，且非拦截/申诉中）
  router.put('/api/listings/:id', async (ctx) => {
    const user = requireUser(ctx);
    const { db, req, res } = ctx;
    const id = Number(ctx.params.id);
    expireListings(db);
    const existing = getListingForOwner(db, id, user.id);
    if (!existing) throw new HttpError(404, '货源不存在');
    if (existing.seller_id !== user.id) throw new HttpError(403, '只能修改自己的货源');
    if (!['active', 'offline', 'expired'].includes(existing.status)) {
      throw new HttpError(409, '被拦截或申诉中的货源不能直接修改；被拦截货源请在卖家中心提交申诉说明');
    }
    const body = await readJson(req);
    const data = readListingBody(db, body, user.id);
    const prevOccupying = occupyingStatus(existing.status);
    const nextOccupying = occupyingStatus(data.status);
    if (!prevOccupying && nextOccupying && countQuotaUsed(db, user.id, id) >= quotaFor(user)) {
      throw new HttpError(409, '当前可同时发布的货源额度已用完，无法重新上架；可下架其他货源或申请 VIP');
    }
    const now = nowISO();
    const republishing = existing.status !== 'active';
    const publishedAt = republishing ? now : existing.published_at;
    const expiresAt = republishing ? addDaysISO(now, termDaysFor(user)) : existing.expires_at;
    db.transaction(() => {
      db.run(`
        UPDATE jsq_listings SET zone = ?, status = ?, category = ?, spec = ?, diameter = ?, length = ?, material_grade = ?, quantity = ?, unit = '吨',
          price = ?, city = ?, location = ?, scene_tags = ?, storage_duration = ?, rust_level = ?, rust_description = ?, shape_description = ?, mixed_specs = ?,
          is_new = ?, has_warranty = ?, has_id_mark = ?, can_inspect = ?, can_small_trial = ?, price_reason = ?, negotiable = ?, pickup_required = ?,
          contact_phone = ?, contact_wechat = ?, description = ?, images = ?, price_ref_low = ?, price_ref_high = ?, price_ref_mid = ?, price_deviation = ?, price_check = ?,
          blocked_reason = ?, updated_at = ?, published_at = ?, expires_at = ?, appeal_text = '', appeal_result = '', appeal_at = NULL, appeal_reviewed_at = NULL, appeal_reviewed_by = NULL
        WHERE id = ? AND seller_id = ?
      `,
      data.zone, data.status, data.category, data.spec, data.diameter, data.length, data.material_grade, data.quantity,
      data.price, data.city, data.location, JSON.stringify(data.scene_tags), data.storage_duration, data.rust_level,
      data.rust_description, data.shape_description, data.mixed_specs ? 1 : 0, data.is_new ? 1 : 0, data.has_warranty ? 1 : 0,
      data.has_id_mark ? 1 : 0, data.can_inspect ? 1 : 0, data.can_small_trial ? 1 : 0, data.price_reason,
      data.negotiable ? 1 : 0, data.pickup_required ? 1 : 0, data.contact_phone, data.contact_wechat, data.description, JSON.stringify(data.images),
      data.evaluation.low, data.evaluation.high, data.evaluation.mid, data.evaluation.deviation, data.evaluation.check,
      data.blocked_reason, now, publishedAt, expiresAt, id, user.id);
      recordListingEvent(db, id, user.id, republishing ? 'republished' : 'updated', republishing ? '修改并重新上架' : '修改货源信息', existing.price, data.price);
      if (Number(existing.price) !== Number(data.price)) recordListingEvent(db, id, user.id, 'price_changed', '修改报价', existing.price, data.price);
      if (String(existing.description || '') !== data.description) recordListingEvent(db, id, user.id, 'description_changed', '修改货源描述', null, null);
      if (data.status === 'blocked') recordListingEvent(db, id, user.id, 'auto_blocked', data.blocked_reason, existing.price, data.price);
    });
    sendJson(res, 200, {
      ok: true, id, status: data.status,
      message: data.status === 'blocked' ? '货源已保存，但当前报价处于异常区间，已被自动拦截；请到卖家中心提交申诉说明。' : '货源已保存并重新上架。'
    });
  });

  // 下架（卖家）
  router.post('/api/listings/:id/offline', async (ctx) => {
    const user = requireUser(ctx);
    const { db, res } = ctx;
    const id = Number(ctx.params.id);
    expireListings(db);
    const listing = getListingForOwner(db, id, user.id);
    if (!listing) throw new HttpError(404, '货源不存在');
    if (listing.seller_id !== user.id) throw new HttpError(403, '只能下架自己的货源');
    if (listing.status !== 'active') throw new HttpError(409, '只有已上架的货源可以下架');
    db.run("UPDATE jsq_listings SET status = 'offline', updated_at = ? WHERE id = ?", nowISO(), id);
    recordListingEvent(db, id, user.id, 'offline_seller', '卖家主动下架');
    sendJson(res, 200, { ok: true, message: '货源已下架' });
  });

  // 续期 / 重新上架（卖家，对已下架或已过期；重新按当前规则检查）
  router.post('/api/listings/:id/renew', async (ctx) => {
    const user = requireUser(ctx);
    const { db, res } = ctx;
    const id = Number(ctx.params.id);
    expireListings(db);
    const listing = getListingForOwner(db, id, user.id);
    if (!listing) throw new HttpError(404, '货源不存在');
    if (listing.seller_id !== user.id) throw new HttpError(403, '只能操作自己的货源');
    if (!['offline', 'expired'].includes(listing.status)) throw new HttpError(409, '只有已下架或已过期的货源可以重新上架');
    if (countQuotaUsed(db, user.id, id) >= quotaFor(user)) throw new HttpError(409, '当前可同时发布的货源额度已用完，无法重新上架');
    const ev = evaluateListing(db, listing.category, listing.price, listing.price_reason);
    const now = nowISO();
    const expires = addDaysISO(now, termDaysFor(user));
    db.transaction(() => {
      db.run(`
        UPDATE jsq_listings SET status = ?, blocked_reason = ?, updated_at = ?, published_at = ?, expires_at = ?,
          price_ref_low = ?, price_ref_high = ?, price_ref_mid = ?, price_deviation = ?, price_check = ?,
          appeal_text = '', appeal_result = '', appeal_at = NULL, appeal_reviewed_at = NULL, appeal_reviewed_by = NULL
        WHERE id = ? AND seller_id = ?
      `, ev.status, ev.blocked_reason, now, now, expires,
      ev.evaluation.low, ev.evaluation.high, ev.evaluation.mid, ev.evaluation.deviation, ev.evaluation.check, id, user.id);
      recordListingEvent(db, id, user.id, 'renewed', '重新上架/续期', null, listing.price);
      if (ev.status === 'blocked') recordListingEvent(db, id, user.id, 'auto_blocked', ev.blocked_reason, null, listing.price);
    });
    sendJson(res, 200, {
      ok: true, status: ev.status,
      message: ev.status === 'blocked' ? '按当前行情规则，该报价已进入异常区间，重新上架后被拦截；请到卖家中心提交说明。' : '货源已重新上架。'
    });
  });

  // 被拦截后提交说明 / 申诉
  router.post('/api/listings/:id/appeal', async (ctx) => {
    const user = requireUser(ctx);
    const { db, req, res } = ctx;
    const id = Number(ctx.params.id);
    const listing = getListingForOwner(db, id, user.id);
    if (!listing) throw new HttpError(404, '货源不存在');
    if (listing.seller_id !== user.id) throw new HttpError(403, '只能申诉自己的货源');
    if (listing.status !== 'blocked') throw new HttpError(409, '只有被拦截的货源需要提交申诉说明');
    const body = await readJson(req);
    const message = v.text(body.message, { label: '申诉说明', required: true, min: 10, max: 500 });
    const now = nowISO();
    db.run("UPDATE jsq_listings SET status = 'appealing', appeal_text = ?, appeal_at = ?, appeal_result = '', updated_at = ? WHERE id = ?", message, now, now, id);
    recordListingEvent(db, id, user.id, 'appeal_submitted', message);
    sendJson(res, 200, { ok: true, message: '申诉说明已提交，等待平台运营复核；复核期间货源不公开展示。' });
  });

  // 收藏
  router.post('/api/listings/:id/favorite', async (ctx) => {
    const user = requireUser(ctx);
    const { db, res } = ctx;
    const id = Number(ctx.params.id);
    expireListings(db);
    const listing = db.get('SELECT * FROM jsq_listings WHERE id = ?', id);
    if (!listing || listing.status !== 'active' || listing.expires_at < nowISO()) throw new HttpError(404, '货源不存在或已下架');
    const existing = db.get('SELECT 1 FROM jsq_favorites WHERE user_id = ? AND listing_id = ?', user.id, id);
    if (existing) {
      db.run('DELETE FROM jsq_favorites WHERE user_id = ? AND listing_id = ?', user.id, id);
      sendJson(res, 200, { ok: true, favorited: false, message: '已取消收藏' });
    } else {
      db.run('INSERT INTO jsq_favorites (user_id, listing_id, created_at) VALUES (?, ?, ?)', user.id, id, nowISO());
      sendJson(res, 200, { ok: true, favorited: true, message: '已收藏' });
    }
  });

  // 查看卖家联系方式（登录后）
  router.post('/api/listings/:id/contact', async (ctx) => {
    const user = requireUser(ctx);
    const { db, res } = ctx;
    const id = Number(ctx.params.id);
    expireListings(db);
    const listing = db.get('SELECT l.*, u.name AS seller_name, u.city AS seller_city FROM jsq_listings l JOIN users u ON u.id = l.seller_id WHERE l.id = ?', id);
    if (!listing || listing.status !== 'active' || listing.expires_at < nowISO()) throw new HttpError(404, '货源不存在或已下架');
    if (listing.seller_id === user.id) throw new HttpError(409, '这是你自己发布的货源');
    db.run('INSERT INTO jsq_contact_events (listing_id, buyer_id, created_at) VALUES (?, ?, ?)', id, user.id, nowISO());
    sendJson(res, 200, {
      ok: true, seller_id: listing.seller_id, seller_name: listing.seller_name, seller_city: listing.seller_city,
      contact_phone: listing.contact_phone, contact_wechat: listing.contact_wechat,
      note: '平台仅提供卖家自行填写的联系方式，不代收代付、不参与交易，请自行核验对方身份与货源。'
    });
  });

  // 留言 / 意向表达
  router.post('/api/listings/:id/inquiries', async (ctx) => {
    const user = requireUser(ctx);
    const { db, req, res } = ctx;
    const id = Number(ctx.params.id);
    expireListings(db);
    const listing = db.get('SELECT * FROM jsq_listings WHERE id = ?', id);
    if (!listing || listing.status !== 'active' || listing.expires_at < nowISO()) throw new HttpError(404, '货源不存在或已下架');
    if (listing.seller_id === user.id) throw new HttpError(409, '不能给自己的货源留言');
    const body = await readJson(req);
    const kind = v.oneOf(body.kind, ['message', 'intent'], { label: '留言类型', fallback: 'message' });
    const message = v.text(body.message, { label: '留言内容', required: true, min: 2, max: 500 });
    const intent_quantity = kind === 'intent' ? v.number(body.intent_quantity, { label: '意向数量', min: 0.0001, max: 1e9, required: false }) : null;
    const intent_price = kind === 'intent' ? v.number(body.intent_price, { label: '意向价格', min: 0.0001, max: 1e7, required: false }) : null;
    const result = db.run(
      'INSERT INTO jsq_inquiries (listing_id, buyer_id, seller_id, kind, message, intent_quantity, intent_price, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, user.id, listing.seller_id, kind, message, intent_quantity, intent_price, 'open', nowISO()
    );
    recordListingEvent(db, id, listing.seller_id, 'inquiry_received', kind === 'intent' ? '收到买家意向' : '收到买家留言');
    sendJson(res, 200, { ok: true, id: result.lastInsertRowid, message: '已发送给卖家，卖家回复后会显示在详情页的“我的留言”中' });
  });

  // 举报 / 一键标记信息存疑
  router.post('/api/listings/:id/report', async (ctx) => {
    const user = requireUser(ctx);
    const { db, req, res } = ctx;
    const id = Number(ctx.params.id);
    expireListings(db);
    const listing = db.get('SELECT * FROM jsq_listings WHERE id = ?', id);
    if (!listing || listing.status !== 'active' || listing.expires_at < nowISO()) throw new HttpError(404, '货源不存在或已下架');
    if (listing.seller_id === user.id) throw new HttpError(409, '不能举报自己的货源');
    const body = await readJson(req);
    const kind = v.oneOf(body.kind, ['report', 'doubt'], { label: '标记类型', fallback: 'report' });
    const reason = v.text(body.reason, { label: '举报原因', max: 200, required: kind === 'report' });
    const detail = v.text(body.detail, { label: '补充说明', max: 500 });
    if (kind === 'report' && !reason) throw new HttpError(400, '请填写举报原因');
    const existing = db.get("SELECT id FROM jsq_reports WHERE listing_id = ? AND reporter_id = ? AND kind = ? AND status = 'open'", id, user.id, kind);
    if (existing) {
      sendJson(res, 200, { ok: true, already: true, message: kind === 'doubt' ? '你已标记过该货源信息存疑，等待运营核验' : '你已提交过举报，正在等待运营处理' });
      return;
    }
    db.run(
      'INSERT INTO jsq_reports (listing_id, reporter_id, kind, reason, detail, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id, user.id, kind, reason, detail, 'open', nowISO()
    );
    recordListingEvent(db, id, listing.seller_id, kind === 'doubt' ? 'doubt_marked' : 'reported', kind === 'doubt' ? '被标记信息存疑' : `被举报：${reason}`);
    sendJson(res, 200, { ok: true, message: kind === 'doubt' ? '已标记信息存疑，平台运营会结合描述与沟通记录核验' : '举报已提交，平台运营会按规则核验' });
  });
}

module.exports = { registerRoutes, serializeOwnListing, getListingForOwner };
