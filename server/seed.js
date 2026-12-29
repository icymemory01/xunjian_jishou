'use strict';

/**
 * “急售区”演示种子数据（全部为虚构示例，仅用于体验功能）。
 * 本地开发：XUNJIAN_SEED_DEMO=1，不设置 XUNJIAN_SEED_SAFE，可使用 README 中的演示账号。
 * 公开部署：同时设置 XUNJIAN_SEED_SAFE=1，所有演示账号手机号 / 邮箱 / 密码随机生成且不输出。
 */

const crypto = require('node:crypto');
const { hashPassword, newId } = require('./src/security');
const { openDb } = require('./src/db');
const { classifyPrice } = require('./src/services/pricing');

const DEMO_PASSWORD = 'XunjianDemo2026';

function seedDemo(db) {
  const existing = Number(db.get('SELECT COUNT(*) AS c FROM users').c);
  if (existing > 0) return false;
  const secure = process.env.XUNJIAN_SEED_SAFE === '1';
  const pwd = hashPassword(secure ? crypto.randomBytes(24).toString('hex') : DEMO_PASSWORD);
  const now = Date.now();
  const iso = (offsetDays, base = now) => new Date(base + offsetDays * 86400000).toISOString();

  const ids = {};
  const phoneOf = {};
  const usedPhones = new Set();
  const randomPhone = () => {
    let phone;
    do { phone = `13${String(crypto.randomInt(0, 1000000000)).padStart(9, '0')}`; } while (usedPhones.has(phone));
    usedPhones.add(phone);
    return phone;
  };

  const insertUser = (key, data) => {
    const phone = secure ? randomPhone() : data.phone;
    const email = secure ? `${key}.${crypto.randomBytes(4).toString('hex')}@demo.invalid` : data.email;
    phoneOf[key] = phone;
    const id = newId('usr');
    const createdAt = iso(data.createdOffset || 0);
    // 与旧站 users 表兼容：补齐旧站必填字段，同时写入新站字段。
    db.run(`
      INSERT INTO users (
        id, role, company_name, city, contact, account, password_hash, created_at,
        name, phone, email, enterprise_role, membership_status, updated_at,
        is_admin, is_super_admin, is_operator, project_type, vip_expires_at
      ) VALUES (?, 'individual', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'primary', 'active', ?, 0, 0, ?, ?, ?)
    `, id, data.name, data.city, phone, phone, pwd, createdAt, data.name, phone, email, createdAt,
      data.isOperator ? 1 : 0, data.projectType || 'relaxed', data.vipExpiresAt || null);
    ids[key] = id;
  };

  const addRule = (category, low, high, ratio, note = '演示用参考区间，运营可在运营台维护') => {
    db.run('INSERT INTO jsq_price_rules (category, market_low, market_high, explainable_ratio, note, updated_at) VALUES (?, ?, ?, ?, ?, ?)', category, low, high, ratio, note, iso(-10));
  };

  const insertListing = (data) => {
    const rule = db.get('SELECT * FROM jsq_price_rules WHERE category = ?', data.category);
    const ev = classifyPrice(rule, data.price);
    const status = data.status || (ev.check === 'abnormal' ? 'blocked' : 'active');
    const blockedReason = data.blocked_reason || (ev.check === 'abnormal'
      ? `报价明显低于「${rule.category}」参考区间下限的 ${Math.round(rule.explainable_ratio * 100)}% 以下（低于 ¥${ev.cutoff}/吨），已自动拦截，等待卖家补充说明与运营复核。`
      : '');
    const created = iso(data.createdOffset || -5);
    const published = iso(data.publishedOffset ?? data.createdOffset ?? -5);
    const expires = iso(data.expiresOffset ?? 30);
    const r = db.run(`
      INSERT INTO jsq_listings (
        seller_id, zone, status, category, spec, diameter, length, material_grade, quantity, unit, price, city, location,
        scene_tags, storage_duration, rust_level, rust_description, shape_description, mixed_specs,
        is_new, has_warranty, has_id_mark, can_inspect, can_small_trial,
        price_reason, negotiable, pickup_required, contact_phone, contact_wechat, description, images,
        price_ref_low, price_ref_high, price_ref_mid, price_deviation, price_check,
        blocked_reason, appeal_text, appeal_result, appeal_at, appeal_reviewed_at,
        views, created_at, updated_at, published_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '吨', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ids[data.seller], data.zone, status, data.category, data.spec, data.diameter || '', data.length || '', data.material_grade || '',
    data.quantity, data.price, data.city, data.location || '', JSON.stringify(data.sceneTags || []),
    data.storage || '', data.rust || '', data.rustText || '', data.shape || '', data.mixed ? 1 : 0,
    data.isNew ? 1 : 0, data.hasWarranty ? 1 : 0, data.hasIdMark ? 1 : 0, data.canInspect ? 1 : 0, data.canSmallTrial ? 1 : 0,
    data.priceReason || '', data.negotiable === false ? 0 : 1, data.pickup ? 1 : 0, phoneOf[data.seller], data.wechat || '',
    data.description || '', data.images ? JSON.stringify(data.images) : '[]',
    ev.low, ev.high, ev.mid, ev.deviation, ev.check, blockedReason, data.appealText || '', data.appealResult || '',
    data.appealAt ? iso(data.appealAt) : null, null,
    data.views || 0, created, iso(data.updatedOffset ?? data.createdOffset ?? -5), published, expires);
    ids[data.key] = r.lastInsertRowid;
    db.run('INSERT INTO jsq_listing_events (listing_id, seller_id, type, detail, old_price, new_price, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      r.lastInsertRowid, ids[data.seller], 'created', data.zone === 'urgent' ? '发布急售货源' : '发布常规货源', null, data.price, created);
    if (status === 'blocked' || status === 'appealing') {
      db.run('INSERT INTO jsq_listing_events (listing_id, seller_id, type, detail, old_price, new_price, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        r.lastInsertRowid, ids[data.seller], 'auto_blocked', blockedReason, null, data.price, created);
    }
    if (status === 'appealing') {
      db.run('INSERT INTO jsq_listing_events (listing_id, seller_id, type, detail, created_at) VALUES (?, ?, ?, ?, ?)',
        r.lastInsertRowid, ids[data.seller], 'appeal_submitted', data.appealText || '', iso(data.appealAt ?? -1));
    }
    return r.lastInsertRowid;
  };

  db.transaction(() => {
    // 用户：本地演示账号；安全模式下随机化登录标识与密码
    insertUser('operator', { name: '平台运营', phone: '13800000001', email: 'operator@demo.xunjian.cn', city: '杭州', isOperator: true, createdOffset: -240 });
    insertUser('seller1', { name: '周明', phone: '13800000002', email: 'zhouming@demo.xunjian.cn', city: '杭州', createdOffset: -400, vipExpiresAt: iso(60) });
    insertUser('seller2', { name: '沈岚', phone: '13800000003', email: 'shenlan@demo.xunjian.cn', city: '宁波', createdOffset: -300 });
    insertUser('seller3', { name: '陈越', phone: '13800000004', email: 'chenyue@demo.xunjian.cn', city: '苏州', createdOffset: -180 });
    insertUser('seller4', { name: '顾安', phone: '13800000005', email: 'guan@demo.xunjian.cn', city: '湖州', createdOffset: -60 });
    insertUser('buyer1', { name: '林溪', phone: '13800000006', email: 'linxi@demo.xunjian.cn', city: '杭州', projectType: 'relaxed', createdOffset: -100 });
    insertUser('buyer2', { name: '何川', phone: '13800000007', email: 'hechuan@demo.xunjian.cn', city: '宁波', projectType: 'strict', createdOffset: -80 });
    insertUser('buyer3', { name: '苏然', phone: '13800000008', email: 'suran@demo.xunjian.cn', city: '苏州', projectType: 'relaxed', createdOffset: -50 });

    // 品类参考区间（单位：元/吨）
    addRule('螺纹钢', 3400, 4000, 0.65);
    addRule('盘螺', 3600, 4200, 0.65);
    addRule('圆钢', 3500, 4100, 0.65);
    addRule('热轧卷板', 3400, 4000, 0.65);
    addRule('冷轧卷板', 4200, 4800, 0.65);
    addRule('H型钢', 4200, 5000, 0.65);
    addRule('工字钢', 4000, 4800, 0.65);
    addRule('槽钢', 3900, 4600, 0.65);
    addRule('角钢', 3900, 4500, 0.65);
    addRule('钢管', 4200, 5200, 0.65);
    addRule('钢板', 3600, 4400, 0.65);
    addRule('其他钢材', 2500, 5000, 0.65);

    // 急售区：在售（低价但可解释）
    insertListing({
      key: 'l1', seller: 'seller1', zone: 'urgent', status: 'active', category: '螺纹钢', spec: 'HRB400 Φ12-Φ25 短料余料',
      diameter: 'Φ12-Φ25', length: '1.5-4m', material_grade: 'HRB400', quantity: 18.5, price: 2850, city: '杭州',
      location: '萧山某工地收尾仓库', sceneTags: ['自建房', '临时围挡', '非受力构件'], storage: '6-12个月', rust: '轻微浮锈',
      rustText: '表面有零星浮锈，直条为主，端头有少量弯折，可用手扳动；未见明显截面损失。', shape: '直条为主，部分弯折，带捆', mixed: true,
      isNew: false, hasWarranty: false, hasIdMark: false, canInspect: true, canSmallTrial: true,
      priceReason: '工地收尾剩余短料，规格不齐，卖家希望尽快清场，支持现场看货后议价。',
      negotiable: true, pickup: true, description: '项目收尾退场余料，数量约 18.5 吨，长短规格混放。建议买家现场核对直径、长度与锈蚀情况，小额试提可先看后定。', createdOffset: -12, updatedOffset: -8, publishedOffset: -8, expiresOffset: 52
    });
    insertListing({
      key: 'l2', seller: 'seller1', zone: 'urgent', status: 'active', category: '盘螺', spec: 'HRB400E Φ8-10 余料',
      diameter: 'Φ8-10', length: '盘卷', material_grade: 'HRB400E', quantity: 6.2, price: 2550, city: '杭州',
      location: '杭州临平露天堆场', sceneTags: ['自建房', '垫层', '次要构件'], storage: '3-6个月', rust: '轻微浮锈',
      rustText: '盘卷外层有浮锈，局部捆扎松动，内部未见明显锈蚀。', shape: '盘卷，部分捆扎松动', mixed: false,
      isNew: false, hasWarranty: false, hasIdMark: true, canInspect: true, canSmallTrial: false,
      priceReason: '原项目变更剩余，数量较少，按余料价格处理。', negotiable: true, pickup: false,
      description: '原项目变更后剩余的盘螺，约 6.2 吨，存放在临平露天堆场。可预约看货；是否满足自用要求请买家自行判断。', createdOffset: -9, publishedOffset: -9, expiresOffset: 51
    });
    insertListing({
      key: 'l3', seller: 'seller2', zone: 'urgent', status: 'active', category: '热轧卷板', spec: 'Q235B 3.0-5.5mm 旧库存',
      diameter: '', length: '卷板', material_grade: 'Q235B', quantity: 42, price: 2380, city: '宁波',
      location: '宁波北仑仓库', sceneTags: ['临时设施', '临时围挡', '垫层'], storage: '1年以上', rust: '明显锈蚀',
      rustText: '露天堆放超过一年，卷面有明显红褐色锈层，边缘部分锈蚀较重，外层卷板局部粘连；未做除锈处理。', shape: '卷板，带捆，外层锈蚀', mixed: false,
      isNew: false, hasWarranty: false, hasIdMark: false, canInspect: true, canSmallTrial: true,
      priceReason: '旧库存长期占用仓位，锈蚀较重，按急售处理，可现场看货后协商。', negotiable: true, pickup: true,
      description: '露天堆放旧库存卷板，外层锈蚀明显，仅作为卖家自行展示信息。平台未做质检，不对是否可用于受力构件作判断；请现场看货并自行验货。', createdOffset: -7, publishedOffset: -7, expiresOffset: 53
    });
    insertListing({
      key: 'l4', seller: 'seller3', zone: 'urgent', status: 'active', category: 'H型钢', spec: 'Q355B 旧库存短尺',
      diameter: '', length: '2-6m 不等', material_grade: 'Q355B', quantity: 25, price: 3680, city: '苏州',
      location: '苏州吴江仓库', sceneTags: ['临时设施', '次要构件', '非受力构件'], storage: '6-12个月', rust: '局部锈蚀',
      rustText: '翼缘与端头有局部锈斑，部分短尺件切口不平整；整体为旧库存，未喷砂除锈。', shape: '短尺散捆，长度不一', mixed: true,
      isNew: false, hasWarranty: false, hasIdMark: true, canInspect: true, canSmallTrial: true,
      priceReason: '旧库存短尺，长度不齐，适合临时结构或次要构件，卖家愿意让价。', negotiable: true, pickup: false,
      description: '苏州吴江仓库旧库存 H 型钢，短尺与长度不一混放。支持现场看货与小批量试提；请买家自行核验规格与用途适配性。', createdOffset: -3, publishedOffset: -3, expiresOffset: 57
    });

    // 自动拦截与申诉中示例
    insertListing({
      key: 'l5', seller: 'seller4', zone: 'urgent', category: '螺纹钢', spec: 'HRB400 Φ16 拆旧料',
      diameter: 'Φ16', length: '不定尺', material_grade: 'HRB400', quantity: 30, price: 1800, city: '湖州',
      location: '湖州仓库（待核验）', sceneTags: ['自建房', '临时围挡'], storage: '3-6个月', rust: '明显锈蚀',
      rustText: '拆旧料，表面锈蚀较重，长度不一。', shape: '拆旧直条，锈蚀较重', mixed: true,
      isNew: false, hasWarranty: false, hasIdMark: false, canInspect: false, canSmallTrial: false,
      priceReason: '拆旧钢筋，卖家称来源合法但缺少凭证。', negotiable: true, pickup: true,
      description: '拆旧螺纹钢约 30 吨，报价明显低于参考区间。描述较简略，来源凭证未补充完整；发布后被系统自动拦截，等待卖家补充说明后由运营复核。', createdOffset: -20, updatedOffset: -6, publishedOffset: -20, expiresOffset: 10, status: 'blocked'
    });
    insertListing({
      key: 'l6', seller: 'seller2', zone: 'urgent', category: '钢管', spec: 'Q235 焊管 Φ48 旧库存',
      diameter: 'Φ48', length: '3-6m', material_grade: 'Q235', quantity: 12, price: 2000, city: '宁波',
      location: '宁波镇海仓库', sceneTags: ['临时围挡', '临时设施'], storage: '1年以上', rust: '局部锈蚀',
      rustText: '管壁外表面有锈斑，部分端口变形，未做通水/承压测试。', shape: '散捆，部分端口变形', mixed: false,
      isNew: false, hasWarranty: false, hasIdMark: false, canInspect: true, canSmallTrial: true,
      priceReason: '旧库存钢管，按废料附近价格处理，可用于临时围挡等非受力用途。', negotiable: true, pickup: true,
      description: '镇海仓库旧焊管约 12 吨，外壁局部锈蚀、部分端口变形。卖家已提交申诉说明：来源为长期合作工地退场料，附有当时收货记录，可按价处理。平台未做质检。', createdOffset: -5, updatedOffset: -1, publishedOffset: -5, expiresOffset: 30, status: 'appealing',
      appealText: '该批焊管为合作工地退场料，有入库记录与过磅单；长期存放导致外壁锈蚀，用于临时围挡前会先筛选端口。请运营复核。', appealAt: -1
    });

    // 常规货源大厅
    insertListing({
      key: 'l7', seller: 'seller1', zone: 'regular', status: 'active', category: '螺纹钢', spec: 'HRB400 Φ16-Φ25 定尺 12m',
      diameter: 'Φ16-Φ25', length: '12m 定尺', material_grade: 'HRB400', quantity: 60, price: 3850, city: '杭州',
      location: '杭州临平仓库', sceneTags: [], storage: '3个月内', rust: '无明显锈', rustText: '新货，表面状态良好。', shape: '定尺直条，带捆',
      isNew: true, hasWarranty: true, hasIdMark: true, canInspect: true, canSmallTrial: false,
      negotiable: false, pickup: false, description: '新货定尺螺纹钢，带质保资料与编号标识。以上信息由卖家自行填写，平台不对质保资料真实性作担保。', createdOffset: -4, publishedOffset: -4, expiresOffset: 86
    });
    insertListing({
      key: 'l8', seller: 'seller3', zone: 'regular', status: 'active', category: 'H型钢', spec: 'Q355B H型钢 200×200 定尺',
      diameter: '', length: '12m', material_grade: 'Q355B', quantity: 30, price: 4680, city: '苏州',
      location: '苏州吴江仓库', sceneTags: [], storage: '3个月内', rust: '无明显锈', rustText: '新货，表面完好。', shape: '定尺直条，带捆',
      isNew: true, hasWarranty: true, hasIdMark: true, canInspect: true, canSmallTrial: false,
      negotiable: true, pickup: false, description: '新货 H 型钢，附质保资料与编号标识，适合常规及严格档项目自行核对资料后使用。以上由卖家自行填写，平台不担保资料真实性。', createdOffset: -14, publishedOffset: -14, expiresOffset: 16
    });
    insertListing({
      key: 'l9', seller: 'seller2', zone: 'regular', status: 'active', category: '热轧卷板', spec: 'Q235B 3.0mm 新卷',
      diameter: '', length: '卷板', material_grade: 'Q235B', quantity: 50, price: 3800, city: '宁波',
      location: '宁波北仑仓库', sceneTags: [], storage: '3个月内', rust: '无明显锈', rustText: '新货卷板。', shape: '卷板，带捆',
      isNew: true, hasWarranty: true, hasIdMark: true, canInspect: true, canSmallTrial: false,
      negotiable: false, pickup: false, description: '新卷热轧卷板，可提供卖家所持质保资料；资料真实性由买家自行核对，平台不作担保。', createdOffset: -11, publishedOffset: -11, expiresOffset: 19
    });

    // 已下架示例
    insertListing({
      key: 'l10', seller: 'seller3', zone: 'urgent', status: 'offline', category: '螺纹钢', spec: 'HRB400 Φ20 余料',
      diameter: 'Φ20', length: '3-5m', material_grade: 'HRB400', quantity: 10, price: 3000, city: '苏州',
      location: '苏州吴中堆场', sceneTags: ['临时设施', '非受力构件'], storage: '3-6个月', rust: '轻微浮锈', rustText: '表面轻微浮锈。', shape: '直条，部分弯曲',
      isNew: false, hasWarranty: false, hasIdMark: false, canInspect: true, canSmallTrial: true,
      priceReason: '项目剩余短料，已售出部分，剩余已下架。', negotiable: true, pickup: true,
      description: '项目剩余短料，卖家已主动下架，历史信息保留供卖家管理。', createdOffset: -40, publishedOffset: -40, updatedOffset: -2, expiresOffset: 10, status: 'offline'
    });

    // 事件：模拟频繁改价（观察名单）
    const priceHistory = [[2100, 1950, -18], [1950, 1870, -12], [1870, 1800, -6]];
    for (const [oldP, newP, off] of priceHistory) {
      db.run('INSERT INTO jsq_listing_events (listing_id, seller_id, type, detail, old_price, new_price, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ids.l5, ids.seller4, 'price_changed', '卖家修改报价', oldP, newP, iso(off));
    }

    // 已核实违规示例（演示）
    db.run("INSERT INTO jsq_credit_events (seller_id, listing_id, type, points, detail, created_at) VALUES (?, ?, 'violation', 12, ?, ?)",
      ids.seller4, ids.l5, '演示记录：描述与沟通内容存在明显遗漏，运营核实后扣分。', iso(-5));

    // 举报与存疑
    db.run("INSERT INTO jsq_reports (listing_id, reporter_id, kind, reason, detail, status, created_at) VALUES (?, ?, 'report', ?, ?, 'open', ?)",
      ids.l3, ids.buyer2, '状态描述与现场沟通不一致', '卖家描述轻微浮锈，联系后称锈蚀明显较重（演示举报，待运营核验）。', iso(-1));
    db.run("INSERT INTO jsq_reports (listing_id, reporter_id, kind, reason, detail, status, created_at) VALUES (?, ?, 'doubt', '', ?, 'open', ?)",
      ids.l1, ids.buyer1, '缺少现场图片，无法判断短料锈蚀范围（演示存疑标记）。', iso(-1));

    // 留言与意向
    db.run("INSERT INTO jsq_inquiries (listing_id, buyer_id, seller_id, kind, message, seller_reply, status, created_at, replied_at) VALUES (?, ?, ?, 'message', ?, ?, 'replied', ?, ?)",
      ids.l3, ids.buyer2, ids.seller2, '拟用于临时围挡，想先看外层锈蚀情况，能否预约周六看货？', '可以，周六上午 9 点后到北仑仓库；锈蚀情况请现场自行确认。', iso(-6), iso(-5));
    db.run("INSERT INTO jsq_inquiries (listing_id, buyer_id, seller_id, kind, message, intent_quantity, intent_price, status, created_at) VALUES (?, ?, ?, 'intent', ?, ?, ?, 'open', ?)",
      ids.l4, ids.buyer3, ids.seller3, '需要约 10 吨短尺 H 型钢用于临时设施，能否按 3500 元/吨出？', 10, 3500, iso(-3));
    db.run("INSERT INTO jsq_inquiries (listing_id, buyer_id, seller_id, kind, message, status, created_at) VALUES (?, ?, ?, 'message', ?, 'open', ?)",
      ids.l1, ids.buyer1, ids.seller1, '自建房用短料，想了解最短长度和是否可以小批量试提。', iso(-1));

    // 收藏、联系方式查看
    db.run('INSERT INTO jsq_favorites (user_id, listing_id, created_at) VALUES (?, ?, ?)', ids.buyer1, ids.l1, iso(-1));
    db.run('INSERT INTO jsq_favorites (user_id, listing_id, created_at) VALUES (?, ?, ?)', ids.buyer3, ids.l4, iso(-2));
    db.run('INSERT INTO jsq_contact_events (listing_id, buyer_id, created_at) VALUES (?, ?, ?)', ids.l3, ids.buyer2, iso(-6));
    db.run('INSERT INTO jsq_contact_events (listing_id, buyer_id, created_at) VALUES (?, ?, ?)', ids.l1, ids.buyer1, iso(-1));

    // VIP 申请（待运营处理）
    db.run("INSERT INTO jsq_vip_requests (seller_id, note, status, created_at) VALUES (?, ?, 'pending', ?)",
      ids.seller2, '希望增加同时在售货源额度，并查看浏览、收藏与留言数据。', iso(-1));
  });

  return ids;
}

module.exports = { seedDemo, DEMO_PASSWORD };

if (require.main === module) {
  const db = openDb();
  const ok = seedDemo(db);
  console.log(ok ? '已写入急售区演示数据' : '数据库已有数据，跳过演示数据写入');
}
