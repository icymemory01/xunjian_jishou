'use strict';

/**
 * 演示种子数据。所有企业、项目、信用记录、公告均为虚构，仅用于体验功能。
 * 仅在数据库为空且 XUNJIAN_SEED_DEMO=1 时由服务启动时调用；也可手动 node server/seed.js。
 *
 * 安全开关：XUNJIAN_SEED_SAFE=1 时，所有演示账号的手机号 / 邮箱 / 密码都会随机生成且不输出，
 * 避免公开部署的演示站点出现“已知账号 + 演示验证码”被直接登录的风险。
 * 本地开发默认关闭该开关，可使用 README 中的本地演示账号。
 */

const crypto = require('node:crypto');
const { hashPassword } = require('./src/security');
const { openDb } = require('./src/db');

const DEMO_PASSWORD = 'XunjianDemo2026';

function seedDemo(db) {
  const existing = Number(db.get('SELECT COUNT(*) AS c FROM users').c);
  if (existing > 0) return false;
  const secure = process.env.XUNJIAN_SEED_SAFE === '1';

  const pwd = hashPassword(secure ? crypto.randomBytes(24).toString('hex') : DEMO_PASSWORD);
  const ids = {};
  const phoneOf = {};
  const usedPhones = new Set();

  const randomPhone = () => {
    let phone;
    do {
      phone = `13${String(crypto.randomInt(0, 1000000000)).padStart(9, '0')}`;
    } while (usedPhones.has(phone));
    usedPhones.add(phone);
    return phone;
  };

  const insertUser = (key, data) => {
    const phone = secure ? randomPhone() : data.phone;
    const email = secure ? `${key}.${crypto.randomBytes(4).toString('hex')}@demo.invalid` : data.email;
    phoneOf[key] = phone;
    const r = db.run(`
      INSERT INTO users (name, phone, email, city, password_hash, is_admin, is_super_admin, admin_request_status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, data.name, phone, email, data.city, pwd, data.isAdmin ? 1 : 0, data.isSuper ? 1 : 0,
    data.requestStatus || 'none', data.createdAt, data.createdAt);
    ids[key] = r.lastInsertRowid;
    return r.lastInsertRowid;
  };

  const insertEnterprise = (data) => {
    const r = db.run(`
      INSERT INTO enterprises (name, credit_code, city, contact_name, contact_phone, status, credit_score, primary_user_id, created_by, created_at, updated_at, reviewed_by, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, data.name, data.creditCode, data.city, data.contactName, data.contactPhone, data.status, data.score ?? 60,
    data.primaryUserId, data.createdBy, data.createdAt, data.updatedAt || data.createdAt, data.reviewedBy || null, data.reviewedAt || null);
    return r.lastInsertRowid;
  };

  const insertMember = (enterpriseId, userId, status, createdAt, joinedAt) => {
    db.run(
      "INSERT INTO enterprise_members (enterprise_id, user_id, role, status, created_at, joined_at) VALUES (?, ?, 'owner', ?, ?, ?)",
      enterpriseId, userId, status, createdAt, joinedAt || null
    );
  };

  const insertSupplier = (data) => {
    const r = db.run(`
      INSERT INTO suppliers (enterprise_id, name, city, categories, capacity, certifications, contact_name, contact_phone, description,
        status, reject_reason, created_by, created_at, updated_at, reviewed_by, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?)
    `, data.enterpriseId, data.name, data.city, JSON.stringify(data.categories), data.capacity,
    JSON.stringify(data.certifications), data.contactName, data.contactPhone, data.description, data.status,
    data.createdBy, data.createdAt, data.createdAt, data.reviewedBy || null, data.reviewedAt || null);
    return r.lastInsertRowid;
  };

  const insertOffer = (data) => {
    const r = db.run(`
      INSERT INTO offers (supplier_id, enterprise_id, material, spec, monthly_qty, unit, price, cost, lead_days, source_type, quality_grade,
        note, urgent_reason, batch, warehouse, production_date, usage_limit, inspection_note, images, status, reject_reason,
        created_by, created_at, updated_at, reviewed_by, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, '', ?, ?, ?, ?, ?)
    `, data.supplierId, data.enterpriseId, data.material, data.spec, data.qty, data.unit, data.price, data.cost,
    data.leadDays, data.sourceType || 'normal', data.grade, data.note || '', data.urgentReason || '', data.batch || '',
    data.warehouse || '', data.productionDate || '', data.usageLimit || '', data.inspectionNote || '', data.status,
    data.createdBy, data.createdAt, data.createdAt, data.reviewedBy || null, data.reviewedAt || null);
    return r.lastInsertRowid;
  };

  const insertProject = (data) => {
    const r = db.run(`
      INSERT INTO projects (title, description, city, stage, risk_level, budget, deadline, qualification_required, status, reject_reason,
        bid_file_id, parsed_summary, owner_user_id, enterprise_id, created_at, updated_at, reviewed_by, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', NULL, ?, ?, ?, ?, ?, ?, ?)
    `, data.title, data.description, data.city, data.stage, data.risk, data.budget, data.deadline,
    data.qualification || '', data.status, data.parsedSummary || '', data.ownerUserId, data.enterpriseId,
    data.createdAt, data.createdAt, data.reviewedBy || null, data.reviewedAt || null);
    return r.lastInsertRowid;
  };

  const insertMaterial = (projectId, data, sortOrder) => {
    const r = db.run(`
      INSERT INTO project_materials (project_id, name, spec, quantity, unit, target_price, locked_quantity, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, projectId, data.name, data.spec, data.quantity, data.unit, data.targetPrice ?? null, data.locked || 0, sortOrder);
    return r.lastInsertRowid;
  };

  const insertQuote = (data) => {
    const r = db.run(`
      INSERT INTO quotes (project_id, material_id, supplier_id, offer_id, enterprise_id, price, quantity, delivery_days, note, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, data.projectId, data.materialId, data.supplierId, data.offerId, data.enterpriseId, data.price,
    data.quantity, data.deliveryDays, data.note || '', data.createdBy, data.createdAt, data.createdAt);
    return r.lastInsertRowid;
  };

  const insertLock = (data) => {
    const r = db.run(`
      INSERT INTO locks (project_id, material_id, quote_id, supplier_id, enterprise_id, quantity, note, status, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'locked', ?, ?)
    `, data.projectId, data.materialId, data.quoteId, data.supplierId, data.enterpriseId, data.quantity,
    data.note || '', data.createdBy, data.createdAt);
    return r.lastInsertRowid;
  };

  const insertCredit = (data) => {
    const r = db.run(`
      INSERT INTO credit_records (enterprise_id, kind, title, summary, source_name, source_url, published_at, valid_until, created_by, created_at, reviewed_by, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, data.enterpriseId, data.kind, data.title, data.summary || '', data.sourceName || '', data.sourceUrl || '',
    data.publishedAt || '', data.validUntil || '', ids.admin, data.publishedAt || data.createdAt,
    ids.admin, data.createdAt);
    return r.lastInsertRowid;
  };

  db.transaction(() => {
    // 账号（密码均为 XunjianDemo2026）
    insertUser('super', { name: '平台总管理', phone: '13800000001', email: 'super@demo.xunjian.cn', city: '杭州', isSuper: true, isAdmin: true, requestStatus: 'approved', createdAt: '2026-10-01T08:00:00.000Z' });
    insertUser('admin', { name: '审核员小寻', phone: '13800000002', email: 'admin@demo.xunjian.cn', city: '杭州', isAdmin: true, requestStatus: 'approved', createdAt: '2026-10-02T08:00:00.000Z' });
    insertUser('ownerA', { name: '周明', phone: '13800000003', email: 'zhouming@demo.xunjian.cn', city: '杭州', createdAt: '2026-10-05T08:00:00.000Z' });
    insertUser('ownerB', { name: '沈岚', phone: '13800000004', email: 'shenlan@demo.xunjian.cn', city: '宁波', createdAt: '2026-10-06T08:00:00.000Z' });
    insertUser('ownerC', { name: '陈越', phone: '13800000005', email: 'chenyue@demo.xunjian.cn', city: '苏州', createdAt: '2026-10-07T08:00:00.000Z' });
    insertUser('ownerD', { name: '顾安', phone: '13800000006', email: 'guan@demo.xunjian.cn', city: '绍兴', createdAt: '2026-12-18T08:00:00.000Z' });
    insertUser('person1', { name: '林溪', phone: '13800000007', email: 'linxi@demo.xunjian.cn', city: '杭州', createdAt: '2026-11-10T08:00:00.000Z' });
    insertUser('person2', { name: '何川', phone: '13800000008', email: 'hechuan@demo.xunjian.cn', city: '杭州', createdAt: '2026-11-12T08:00:00.000Z', requestStatus: 'pending' });
    insertUser('person3', { name: '苏然', phone: '13800000009', email: 'suran@demo.xunjian.cn', city: '宁波', createdAt: '2026-11-15T08:00:00.000Z' });
    insertUser('ownerE', { name: '罗成', phone: '13800000010', email: 'luocheng@demo.xunjian.cn', city: '杭州', createdAt: '2026-10-08T08:00:00.000Z' });
    insertUser('ownerG', { name: '范磊', phone: '13800000011', email: 'fanlei@demo.xunjian.cn', city: '湖州', createdAt: '2026-10-09T08:00:00.000Z' });

    // 企业
    ids.entA = insertEnterprise({ name: '杭州筑诚建材有限公司', creditCode: '91330100DEMOA0001X', city: '杭州', contactName: '周明', contactPhone: phoneOf.ownerA, status: 'active', score: 82, primaryUserId: ids.ownerA, createdBy: ids.ownerA, createdAt: '2026-10-08T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-10-10T09:00:00.000Z' });
    ids.entB = insertEnterprise({ name: '宁波宏远建材有限公司', creditCode: '91330200DEMOB0002X', city: '宁波', contactName: '沈岚', contactPhone: phoneOf.ownerB, status: 'active', score: 78, primaryUserId: ids.ownerB, createdBy: ids.ownerB, createdAt: '2026-10-09T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-10-11T09:00:00.000Z' });
    ids.entC = insertEnterprise({ name: '苏州恒基钢构有限公司', creditCode: '91320500DEMOC0003X', city: '苏州', contactName: '陈越', contactPhone: phoneOf.ownerC, status: 'active', score: 80, primaryUserId: ids.ownerC, createdBy: ids.ownerC, createdAt: '2026-10-10T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-10-12T09:00:00.000Z' });
    ids.entD = insertEnterprise({ name: '绍兴安泰水泥有限公司', creditCode: '91330600DEMOD0004X', city: '绍兴', contactName: '顾安', contactPhone: phoneOf.ownerD, status: 'pending_review', score: 60, primaryUserId: ids.ownerD, createdBy: ids.ownerD, createdAt: '2026-12-20T09:00:00.000Z' });
    ids.entE = insertEnterprise({ name: '浙江远建置业有限公司', creditCode: '91330100DEMOE0005X', city: '杭州', contactName: '罗成', contactPhone: phoneOf.ownerE, status: 'active', score: 88, primaryUserId: ids.ownerE, createdBy: ids.ownerE, createdAt: '2026-10-11T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-10-13T09:00:00.000Z' });
    ids.entG = insertEnterprise({ name: '湖州迅达建材贸易有限公司', creditCode: '91330500DEMOG0007X', city: '湖州', contactName: '范磊', contactPhone: phoneOf.ownerG, status: 'active', score: 55, primaryUserId: ids.ownerG, createdBy: ids.ownerG, createdAt: '2026-10-12T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-10-14T09:00:00.000Z' });

    insertMember(ids.entA, ids.ownerA, 'active', '2026-10-08T09:00:00.000Z', '2026-10-10T09:00:00.000Z');
    insertMember(ids.entB, ids.ownerB, 'active', '2026-10-09T09:00:00.000Z', '2026-10-11T09:00:00.000Z');
    insertMember(ids.entC, ids.ownerC, 'active', '2026-10-10T09:00:00.000Z', '2026-10-12T09:00:00.000Z');
    insertMember(ids.entD, ids.ownerD, 'pending_review', '2026-12-20T09:00:00.000Z', null);
    insertMember(ids.entE, ids.ownerE, 'active', '2026-10-11T09:00:00.000Z', '2026-10-13T09:00:00.000Z');
    insertMember(ids.entG, ids.ownerG, 'active', '2026-10-12T09:00:00.000Z', '2026-10-14T09:00:00.000Z');

    // 管理员申请、邀请、加入申请
    db.run("INSERT INTO admin_applications (user_id, reason, status, created_at) VALUES (?, '希望协助平台审核企业资质与货源信息。', 'pending', '2026-12-15T10:00:00.000Z')", ids.person2);
    db.run("INSERT INTO invitations (enterprise_id, inviter_id, target_user_id, note, status, created_at) VALUES (?, ?, ?, ?, 'pending', '2026-12-18T10:00:00.000Z')", ids.entA, ids.ownerA, ids.person1, '邀请加入企业，共同维护杭州区域钢材货源。');
    db.run("INSERT INTO join_requests (enterprise_id, user_id, message, status, created_at) VALUES (?, ?, ?, 'pending', '2026-12-19T10:00:00.000Z')", ids.entB, ids.person3, '负责宁波区域防水材料的供应商维护。');

    // 供应商
    ids.supA = insertSupplier({ enterpriseId: ids.entA, name: '筑诚钢材杭州仓', city: '杭州', categories: ['螺纹钢', '钢结构', '热轧卷板'], capacity: '月供 2000 吨，常备现货', certifications: ['营业执照', 'ISO9001 质量管理体系'], contactName: '周明', contactPhone: phoneOf.ownerA, description: '专注建筑钢材现货与定尺加工，自有仓储与配送车辆。', status: 'active', createdBy: ids.ownerA, createdAt: '2026-10-12T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-10-14T09:00:00.000Z' });
    ids.supB = insertSupplier({ enterpriseId: ids.entB, name: '宏远防水宁波仓', city: '宁波', categories: ['防水卷材', '水泥'], capacity: '月供防水卷材 5000 卷、水泥 2000 吨', certifications: ['营业执照', 'ISO9001 质量管理体系'], contactName: '沈岚', contactPhone: phoneOf.ownerB, description: '宁波本地防水材料与袋装水泥供应企业，支持批次抽检。', status: 'active', createdBy: ids.ownerB, createdAt: '2026-10-13T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-10-15T09:00:00.000Z' });
    ids.supC = insertSupplier({ enterpriseId: ids.entC, name: '恒基钢构吴江厂', city: '苏州', categories: ['钢结构', '铝型材'], capacity: '月供钢结构 1000 吨、铝型材 200 吨', certifications: ['营业执照', 'ISO9001 质量管理体系', '钢结构工程专业承包资质'], contactName: '陈越', contactPhone: phoneOf.ownerC, description: '吴江钢结构加工厂，可提供焊缝检测报告与材质单。', status: 'active', createdBy: ids.ownerC, createdAt: '2026-10-14T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-10-16T09:00:00.000Z' });
    ids.supA2 = insertSupplier({ enterpriseId: ids.entA, name: '筑诚板材余杭仓', city: '杭州', categories: ['模板', '板材'], capacity: '月供 3 万张', certifications: ['营业执照'], contactName: '周明', contactPhone: phoneOf.ownerA, description: '建筑模板与板材新仓，等待平台核验。', status: 'pending_review', createdBy: ids.ownerA, createdAt: '2026-12-21T09:00:00.000Z' });

    // 货源
    ids.of1 = insertOffer({ supplierId: ids.supA, enterpriseId: ids.entA, material: '螺纹钢', spec: 'HRB400 Φ12-Φ25', qty: 800, unit: '吨', price: 3680, cost: 3520, leadDays: 7, sourceType: 'normal', grade: 'A', note: '定尺 9m / 12m，可配送到杭州及周边。', status: 'active', createdBy: ids.ownerA, createdAt: '2026-11-01T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-11-02T09:00:00.000Z' });
    ids.of2 = insertOffer({ supplierId: ids.supA, enterpriseId: ids.entA, material: '钢结构', spec: 'H型钢 Q355B', qty: 600, unit: '吨', price: 4980, cost: 4700, leadDays: 15, sourceType: 'normal', grade: 'A', note: '可按图纸定尺加工，含税不含运费。', status: 'active', createdBy: ids.ownerA, createdAt: '2026-11-02T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-11-03T09:00:00.000Z' });
    ids.of3 = insertOffer({ supplierId: ids.supA, enterpriseId: ids.entA, material: '热轧卷板', spec: 'Q235B 3.0-5.5mm', qty: 300, unit: '吨', price: 3450, cost: 3550, leadDays: 5, sourceType: 'urgent', grade: 'B', note: '月底清库存，低价处理，先到先得。', urgentReason: '月底清仓回笼资金', batch: '2026-11-B3', warehouse: '杭州临平仓', productionDate: '2026-10-15', usageLimit: '仅限非承重结构，不可用于高安全项目', inspectionNote: '供应商自检，附原厂材质单复印件', status: 'active', createdBy: ids.ownerA, createdAt: '2026-11-03T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-11-04T09:00:00.000Z' });
    ids.of4 = insertOffer({ supplierId: ids.supB, enterpriseId: ids.entB, material: '防水卷材', spec: 'SBS 4mm', qty: 5000, unit: '卷', price: 28, cost: 25, leadDays: 5, sourceType: 'normal', grade: 'A', note: '国标 II 型，支持抽检。', status: 'active', createdBy: ids.ownerB, createdAt: '2026-11-04T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-11-05T09:00:00.000Z' });
    ids.of5 = insertOffer({ supplierId: ids.supB, enterpriseId: ids.entB, material: '水泥', spec: 'P.O42.5 袋装', qty: 2000, unit: '吨', price: 420, cost: 410, leadDays: 3, sourceType: 'economy', grade: 'C', note: '经济型袋装水泥，适用于非结构部位抹灰与垫层。', status: 'active', createdBy: ids.ownerB, createdAt: '2026-11-05T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-11-06T09:00:00.000Z' });
    ids.of6 = insertOffer({ supplierId: ids.supC, enterpriseId: ids.entC, material: '钢结构', spec: 'H型钢 Q355B', qty: 700, unit: '吨', price: 5050, cost: 4800, leadDays: 12, sourceType: 'normal', grade: 'A', note: '可提供焊缝检测报告与材质单。', status: 'active', createdBy: ids.ownerC, createdAt: '2026-11-06T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-11-07T09:00:00.000Z' });
    ids.of7 = insertOffer({ supplierId: ids.supC, enterpriseId: ids.entC, material: '铝型材', spec: '6063-T5', qty: 120, unit: '吨', price: 21500, cost: 20500, leadDays: 10, sourceType: 'normal', grade: 'B', note: '常规建筑幕墙及门窗型材，可按料单定尺。', status: 'active', createdBy: ids.ownerC, createdAt: '2026-11-07T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-11-08T09:00:00.000Z' });
    insertOffer({ supplierId: ids.supB, enterpriseId: ids.entB, material: '防水涂料', spec: 'JS-II', qty: 50, unit: '吨', price: 21000, cost: 18500, leadDays: 7, sourceType: 'normal', grade: 'B', note: '聚合物水泥防水涂料，新批次待核验。', status: 'pending_review', createdBy: ids.ownerB, createdAt: '2026-12-23T09:00:00.000Z' });

    // 项目
    ids.p1 = insertProject({ title: '杭州滨江科创园二期钢结构工程', description: '总建筑面积约 8.6 万平方米，二期厂房及配套用房主体钢结构与围护结构材料采购。', city: '杭州', stage: '主体施工', risk: 'general', budget: '约 2,400 万元', deadline: '2027-06-30', qualification: 'ISO9001 质量管理体系,钢结构工程专业承包资质', status: 'active', parsedSummary: 'AI 解析示例：主体钢结构约 1200 吨，防水卷材 6000 卷，螺纹钢 800 吨。', ownerUserId: ids.ownerE, enterpriseId: ids.entE, createdAt: '2026-11-18T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-11-20T09:00:00.000Z' });
    ids.p2 = insertProject({ title: '宁波北仑港口物流仓主体工程', description: '港口物流仓库主体结构，高安全要求，急售与经济型货源自动排除。', city: '宁波', stage: '基础施工', risk: 'high', budget: '约 1,800 万元', deadline: '2027-04-30', qualification: '营业执照,ISO9001 质量管理体系', status: 'active', ownerUserId: ids.ownerE, enterpriseId: ids.entE, createdAt: '2026-11-22T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-11-24T09:00:00.000Z' });
    ids.p3 = insertProject({ title: '苏州吴中安置房项目', description: '安置房装饰装修阶段铝型材与防水材料采购。', city: '苏州', stage: '装饰装修', risk: 'small', budget: '约 900 万元', deadline: '2027-03-31', status: 'active', ownerUserId: ids.ownerE, enterpriseId: ids.entE, createdAt: '2026-11-26T09:00:00.000Z', reviewedBy: ids.admin, reviewedAt: '2026-11-28T09:00:00.000Z' });
    ids.p4 = insertProject({ title: '绍兴柯桥学校新建项目', description: '学校新建项目基础施工阶段水泥与螺纹钢采购，等待平台核验。', city: '绍兴', stage: '基础施工', risk: 'general', budget: '约 1,200 万元', deadline: '2027-08-31', status: 'pending_review', ownerUserId: ids.ownerE, enterpriseId: ids.entE, createdAt: '2026-12-22T09:00:00.000Z' });

    ids.m1 = insertMaterial(ids.p1, { name: '钢结构', spec: 'H型钢 Q355B', quantity: 1200, unit: '吨', targetPrice: 5000, locked: 300 }, 0);
    ids.m2 = insertMaterial(ids.p1, { name: '防水卷材', spec: 'SBS 4mm', quantity: 6000, unit: '卷', targetPrice: 30, locked: 1000 }, 1);
    ids.m3 = insertMaterial(ids.p1, { name: '螺纹钢', spec: 'HRB400', quantity: 800, unit: '吨', targetPrice: 3750 }, 2);
    ids.m4 = insertMaterial(ids.p2, { name: '螺纹钢', spec: 'HRB400 Φ12-Φ25', quantity: 1500, unit: '吨', targetPrice: 3700, locked: 200 }, 0);
    ids.m5 = insertMaterial(ids.p2, { name: '防水卷材', spec: 'SBS 4mm', quantity: 8000, unit: '卷', targetPrice: 29 }, 1);
    ids.m6 = insertMaterial(ids.p2, { name: '水泥', spec: 'P.O42.5', quantity: 3000, unit: '吨', targetPrice: 430 }, 2);
    ids.m7 = insertMaterial(ids.p3, { name: '铝型材', spec: '6063-T5', quantity: 200, unit: '吨', targetPrice: 22000 }, 0);
    ids.m8 = insertMaterial(ids.p3, { name: '防水卷材', spec: 'SBS 4mm', quantity: 3000, unit: '卷', targetPrice: 30 }, 1);
    ids.m9 = insertMaterial(ids.p4, { name: '水泥', spec: 'P.O42.5', quantity: 1000, unit: '吨', targetPrice: 430 }, 0);
    ids.m10 = insertMaterial(ids.p4, { name: '螺纹钢', spec: 'HRB400', quantity: 300, unit: '吨', targetPrice: 3750 }, 1);

    // 报价
    ids.q1 = insertQuote({ projectId: ids.p1, materialId: ids.m1, supplierId: ids.supC, offerId: ids.of6, enterpriseId: ids.entC, price: 4950, quantity: 700, deliveryDays: 12, note: '含税到工地，按批次供货。', createdBy: ids.ownerC, createdAt: '2026-12-01T09:00:00.000Z' });
    ids.q2 = insertQuote({ projectId: ids.p1, materialId: ids.m1, supplierId: ids.supA, offerId: ids.of2, enterpriseId: ids.entA, price: 4880, quantity: 600, deliveryDays: 14, note: '可定尺加工，运费另计。', createdBy: ids.ownerA, createdAt: '2026-12-02T09:00:00.000Z' });
    ids.q3 = insertQuote({ projectId: ids.p1, materialId: ids.m2, supplierId: ids.supB, offerId: ids.of4, enterpriseId: ids.entB, price: 27.5, quantity: 5000, deliveryDays: 5, note: '国标 II 型，提供检测报告。', createdBy: ids.ownerB, createdAt: '2026-12-03T09:00:00.000Z' });
    ids.q4 = insertQuote({ projectId: ids.p2, materialId: ids.m4, supplierId: ids.supA, offerId: ids.of1, enterpriseId: ids.entA, price: 3690, quantity: 800, deliveryDays: 7, note: '常备现货，可分批发货。', createdBy: ids.ownerA, createdAt: '2026-12-04T09:00:00.000Z' });
    ids.q5 = insertQuote({ projectId: ids.p2, materialId: ids.m5, supplierId: ids.supB, offerId: ids.of4, enterpriseId: ids.entB, price: 28.8, quantity: 4000, deliveryDays: 5, note: '', createdBy: ids.ownerB, createdAt: '2026-12-05T09:00:00.000Z' });
    ids.q6 = insertQuote({ projectId: ids.p3, materialId: ids.m7, supplierId: ids.supC, offerId: ids.of7, enterpriseId: ids.entC, price: 21200, quantity: 120, deliveryDays: 10, note: '按料单定尺，含税。', createdBy: ids.ownerC, createdAt: '2026-12-06T09:00:00.000Z' });
    ids.q7 = insertQuote({ projectId: ids.p3, materialId: ids.m8, supplierId: ids.supB, offerId: ids.of4, enterpriseId: ids.entB, price: 28.5, quantity: 2500, deliveryDays: 5, note: '', createdBy: ids.ownerB, createdAt: '2026-12-07T09:00:00.000Z' });

    // 锁定供货意向
    insertLock({ projectId: ids.p1, materialId: ids.m1, quoteId: ids.q1, supplierId: ids.supC, enterpriseId: ids.entC, quantity: 300, note: '首批 300 吨，分两批交付。', createdBy: ids.ownerE, createdAt: '2026-12-08T09:00:00.000Z' });
    insertLock({ projectId: ids.p1, materialId: ids.m2, quoteId: ids.q3, supplierId: ids.supB, enterpriseId: ids.entB, quantity: 1000, note: '样板区先行供货。', createdBy: ids.ownerE, createdAt: '2026-12-09T09:00:00.000Z' });
    insertLock({ projectId: ids.p2, materialId: ids.m4, quoteId: ids.q4, supplierId: ids.supA, enterpriseId: ids.entA, quantity: 200, note: '高安全项目，仅录用常规 A 级货源。', createdBy: ids.ownerE, createdAt: '2026-12-10T09:00:00.000Z' });

    // 信用记录
    insertCredit({ enterpriseId: ids.entA, kind: 'qualification', title: '营业执照、ISO9001 质量管理体系认证已核验', summary: '平台已核对营业执照与质量管理体系认证信息，有效期以证书原件为准。', sourceName: '平台人工核验', publishedAt: '2026-10-15', createdAt: '2026-10-15T09:00:00.000Z' });
    insertCredit({ enterpriseId: ids.entA, kind: 'performance', title: '杭州某产业园项目钢材供应履约记录', summary: '2026 年 8 月按期交付螺纹钢 600 吨，项目方反馈未发生质量异议。', sourceName: '平台履约记录', publishedAt: '2026-11-02', createdAt: '2026-11-02T09:00:00.000Z' });
    insertCredit({ enterpriseId: ids.entA, kind: 'honor', title: '2026 年度诚信示范企业', summary: '杭州市建筑建材商会年度诚信评价入选企业（演示数据）。', sourceName: '杭州市建筑建材商会（演示）', sourceUrl: 'https://example.org/demo/honor-a', publishedAt: '2026-11-20', validUntil: '2027-11-20', createdAt: '2026-11-20T09:00:00.000Z' });
    insertCredit({ enterpriseId: ids.entB, kind: 'qualification', title: '营业执照、ISO9001 质量管理体系认证已核验', summary: '平台已核对营业执照与质量管理体系认证信息。', sourceName: '平台人工核验', publishedAt: '2026-10-18', createdAt: '2026-10-18T09:00:00.000Z' });
    insertCredit({ enterpriseId: ids.entB, kind: 'violation', title: '2026 年第三季度抽检标识不规范通报', summary: '抽检发现部分批次标识信息不完整，企业已完成整改（演示数据）。', sourceName: '宁波市建材行业协会（演示）', sourceUrl: 'https://example.org/demo/notice-b', publishedAt: '2026-10-08', createdAt: '2026-10-08T09:00:00.000Z' });
    insertCredit({ enterpriseId: ids.entC, kind: 'qualification', title: '营业执照、ISO9001、钢结构工程专业承包资质已核验', summary: '平台已核对营业执照、质量管理体系认证与钢结构工程专业承包资质。', sourceName: '平台人工核验', publishedAt: '2026-10-20', createdAt: '2026-10-20T09:00:00.000Z' });
    insertCredit({ enterpriseId: ids.entC, kind: 'performance', title: '吴江某厂房钢结构供货履约记录', summary: '2026 年 9 月完成 H 型钢 700 吨供货，按约定节点交付。', sourceName: '平台履约记录', publishedAt: '2026-11-10', createdAt: '2026-11-10T09:00:00.000Z' });
    insertCredit({ enterpriseId: ids.entC, kind: 'honor', title: '2026 年度优秀会员单位', summary: '苏州市钢结构行业协会年度优秀会员单位（演示数据）。', sourceName: '苏州市钢结构行业协会（演示）', sourceUrl: 'https://example.org/demo/honor-c', publishedAt: '2026-11-05', validUntil: '2027-11-05', createdAt: '2026-11-05T09:00:00.000Z' });
    insertCredit({ enterpriseId: ids.entE, kind: 'qualification', title: '房地产开发企业资质（演示核验）', summary: '平台已核对房地产开发企业资质信息，具体以主管部门登记为准。', sourceName: '平台人工核验', publishedAt: '2026-10-21', createdAt: '2026-10-21T09:00:00.000Z' });
    insertCredit({ enterpriseId: ids.entE, kind: 'performance', title: '滨江科创园一期项目履约记录', summary: '一期项目按节点完成材料采购对接，未发生平台受理的履约投诉。', sourceName: '平台履约记录', publishedAt: '2026-11-12', createdAt: '2026-11-12T09:00:00.000Z' });
    insertCredit({ enterpriseId: ids.entG, kind: 'violation', title: '虚假货源信息投诉核实', summary: '举报线索经人工核验成立，平台已作违规记录（演示数据）。', sourceName: '平台举报核验', publishedAt: '2026-11-20', createdAt: '2026-11-20T09:00:00.000Z' });
    insertCredit({ enterpriseId: ids.entG, kind: 'blacklist', title: '列入平台供货风险名单', summary: '因多次提供虚假货源信息，经人工核验后列入风险名单（演示数据）。', sourceName: '平台人工核验', publishedAt: '2026-11-25', createdAt: '2026-11-25T09:00:00.000Z' });

    // 待核验线索
    db.run("INSERT INTO clues (enterprise_id, kind, title, detail, source_url, submitted_by, status, created_at) VALUES (?, 'report', ?, ?, '', ?, 'pending', '2026-12-10T09:00:00.000Z')",
      ids.entB, '报价明显低于市场（演示线索）', '同类 SBS 防水卷材报价低于平台正常参考区间约 25%，请平台核实是否存在以次充好。', ids.person1);
    db.run("INSERT INTO clues (enterprise_id, kind, title, detail, source_url, submitted_by, status, created_at) VALUES (?, 'update', ?, ?, '', ?, 'pending', '2026-12-12T09:00:00.000Z')",
      ids.entA, '新增环境管理体系认证（演示）', '企业称已取得 ISO14001 环境管理体系认证，待平台核验原件。', ids.ownerA);

    // 商会公告归档
    db.run(`INSERT INTO announcements (title, source_name, source_url, published_at, summary, content, status, created_by, created_at, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, 'archived', ?, ?, ?)`,
    '关于开展 2026 年度建筑建材企业诚信评价的通知', '杭州市建筑建材商会（演示）', 'https://example.org/demo/notice-1', '2026-11-01',
    '商会启动 2026 年度建筑建材企业诚信评价，企业可自愿申报，评价结果公示后归档。',
    '各会员单位：\n为引导建筑建材企业诚信经营，商会决定开展 2026 年度建筑建材企业诚信评价工作。企业可自愿申报，申报材料经商会审核后在官网公示。公示无异议的结果将作为行业荣誉信息归档。\n本公告为演示数据，不代表任何真实商会文件。',
    ids.admin, '2026-11-01T10:00:00.000Z', '2026-11-01T10:00:00.000Z');
    db.run(`INSERT INTO announcements (title, source_name, source_url, published_at, summary, content, status, created_by, created_at, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, 'archived', ?, ?, ?)`,
    '关于 2026 年第三季度建材抽检情况的通报', '宁波市建材行业协会（演示）', 'https://example.org/demo/notice-2', '2026-10-15',
    '协会通报第三季度建材抽检情况，对标识不规范提出整改要求。',
    '各相关企业：\n2026 年第三季度协会组织对部分建材产品开展抽检，发现个别批次存在标识信息不完整问题，已要求相关企业限期整改。\n本通报为演示数据，不代表任何真实行业协会文件。',
    ids.admin, '2026-10-15T10:00:00.000Z', '2026-10-15T10:00:00.000Z');
    db.run(`INSERT INTO announcements (title, source_name, source_url, published_at, summary, content, status, created_by, created_at, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, 'archived', ?, ?, ?)`,
    '2026 年度钢结构行业优秀会员单位公示', '苏州市钢结构行业协会（演示）', 'https://example.org/demo/notice-3', '2026-11-05',
    '协会公示 2026 年度钢结构行业优秀会员单位名单。',
    '根据协会年度工作安排，经会员单位申报与协会评审，现将 2026 年度钢结构行业优秀会员单位名单予以公示。公示期内如有异议，可向协会秘书处反映。\n本公示为演示数据，不代表任何真实行业协会文件。',
    ids.admin, '2026-11-05T10:00:00.000Z', '2026-11-05T10:00:00.000Z');
  });

  return ids;
}

module.exports = { seedDemo, DEMO_PASSWORD };

if (require.main === module) {
  const db = openDb();
  const ok = seedDemo(db);
  console.log(ok ? '已写入演示数据' : '数据库已有数据，跳过演示数据写入');
}
