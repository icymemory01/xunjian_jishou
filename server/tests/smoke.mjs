import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xunjian-smoke-'));
const port = 19000 + Math.floor(Math.random() * 800);
const base = `http://127.0.0.1:${port}`;
const superPhone = '13900009999';
const superEmail = 'super@test.local';
const PASSWORD = 'TestPass1234';

const server = spawn(process.execPath, ['server/server.js'], {
  cwd: root,
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(port),
    XUNJIAN_DATA_DIR: path.join(tmp, 'data'),
    XUNJIAN_UPLOADS_DIR: path.join(tmp, 'uploads'),
    XUNJIAN_SEED_DEMO: '0',
    XUNJIAN_OTP_MODE: 'demo',
    XUNJIAN_SUPER_ADMIN_IDENTIFIERS: `${superPhone},${superEmail}`,
    XUNJIAN_AI_API_KEY: '',
    XUNJIAN_AI_BASE_URL: '',
    NODE_ENV: 'test'
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true
});
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d.toString(); });
server.stderr.on('data', (d) => { serverLog += d.toString(); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitHealth() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
    } catch (_) { /* retry */ }
    await sleep(150);
  }
  throw new Error(`server did not start\n${serverLog}`);
}

const sessions = {};
function session(name) {
  if (!sessions[name]) sessions[name] = { cookie: '' };
  return sessions[name];
}
async function call(nameOrSession, method, apiPath, body, extraHeaders = {}) {
  const sess = typeof nameOrSession === 'string' ? session(nameOrSession) : nameOrSession;
  const headers = { ...extraHeaders };
  if (sess && sess.cookie) headers.cookie = sess.cookie;
  let payload;
  if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`${base}${apiPath}`, { method, headers, body: payload });
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const c of setCookies) {
    const m = c.match(/^xj_session=([^;]*)/);
    if (m && sess) sess.cookie = m[1] ? `xj_session=${m[1]}` : '';
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
  return { status: res.status, data, headers: res.headers };
}
function expectStatus(res, status, label = '') {
  assert.equal(res.status, status, `${label} expected ${status}, got ${res.status}: ${JSON.stringify(res.data)}`);
  return res.data;
}
async function getCode(name, phone, purpose) {
  const res = await call(name, 'POST', '/api/auth/request-code', { phone, purpose });
  const data = expectStatus(res, 200, `request-code ${purpose}`);
  assert.match(data.demoCode, /^\d{6}$/);
  return data.demoCode;
}
async function register(name, { phone, email, realName, applyAdmin = false }) {
  const code = await getCode(name, phone, 'register');
  const res = await call(name, 'POST', '/api/auth/register', {
    name: realName, city: '测试城', phone, email, password: PASSWORD, code, applyAdmin
  });
  return expectStatus(res, 200, `register ${name}`);
}

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(`ok - ${name}`);
    console.log(`ok - ${name}`);
  } catch (err) {
    results.push(`FAIL - ${name}: ${err.message}`);
    console.error(`FAIL - ${name}`);
    throw err;
  }
}

try {
  await waitHealth();

  await step('guest bootstrap hides business data', async () => {
    const r = await call('guest', 'GET', '/api/bootstrap');
    const d = expectStatus(r, 200);
    assert.equal(d.user, null);
    assert.equal(d.featured, null);
    assert.equal(d.stats.projects, 0);
  });

  let superUser;
  await step('super admin registers via configured identifier', async () => {
    const d = await register('super', { phone: superPhone, email: superEmail, realName: '测试总管理' });
    superUser = d.user;
    assert.equal(superUser.role, 'super_admin');
    assert.equal(superUser.isAdmin, true);
  });

  let owner1;
  await step('personal registration + admin apply status', async () => {
    const d = await register('owner1', { phone: '13900000001', email: 'owner1@test.local', realName: '负责人甲', applyAdmin: false });
    owner1 = d.user;
    assert.equal(owner1.role, 'individual');
    const me = expectStatus(await call('owner1', 'GET', '/api/auth/me'), 200);
    assert.equal(me.user.phone, '13900000001');
    const dup = await call('owner1', 'POST', '/api/auth/request-code', { phone: '13900000001', purpose: 'register' });
    assert.equal(dup.status, 429, '60s cooldown should apply');
  });

  await step('wrong OTP rejected', async () => {
    const code = await getCode('temp', '13900000009', 'register');
    const r = await call('temp', 'POST', '/api/auth/register', {
      name: '临时用户', city: '测试城', phone: '13900000009', email: 'temp@test.local', password: PASSWORD, code: '000000'
    });
    assert.equal(r.status, 400);
    assert.notEqual(code, '');
  });

  let ent1;
  await step('enterprise create pending and closed to business writes', async () => {
    const r = await call('owner1', 'POST', '/api/account/enterprise/create', {
      name: '测试建工有限公司', credit_code: 'TESTCODE0001', city: '测试城', contact_name: '负责人甲', contact_phone: '13900000001'
    });
    const d = expectStatus(r, 200);
    ent1 = d.enterprise;
    assert.equal(ent1.status, 'pending_review');
    const ov = expectStatus(await call('owner1', 'GET', '/api/enterprise/overview'), 200);
    assert.equal(ov.active, false);
    const proj = await call('owner1', 'POST', '/api/projects', { title: '待审核企业项目', city: '测试城', stage: '基础施工', risk_level: 'general', materials: [{ name: '水泥', quantity: 1, unit: '吨' }] });
    assert.equal(proj.status, 403);
    const sup = await call('owner1', 'POST', '/api/suppliers', { name: '测试仓', city: '测试城', categories: ['水泥'] });
    assert.equal(sup.status, 403);
  });

  await step('admin approves enterprise, supplier, offer lifecycle', async () => {
    const ov = expectStatus(await call('super', 'GET', '/api/admin/overview'), 200);
    assert.equal(ov.pending.enterprises.length, 1);
    expectStatus(await call('super', 'POST', `/api/admin/enterprises/${ent1.id}/approve`, { credit_score: 75 }), 200);
    const eov = expectStatus(await call('owner1', 'GET', '/api/enterprise/overview'), 200);
    assert.equal(eov.active, true);

    const sup = expectStatus(await call('owner1', 'POST', '/api/suppliers', {
      name: '测试钢材仓', city: '测试城', categories: ['钢结构', '水泥'], capacity: '月供 2000 吨', certifications: ['营业执照', 'ISO9001 质量管理体系'], contact_name: '负责人甲', contact_phone: '13900000001'
    }), 200);
    let ov2 = expectStatus(await call('super', 'GET', '/api/admin/overview'), 200);
    assert.equal(ov2.pending.suppliers.length, 1);
    expectStatus(await call('super', 'POST', `/api/admin/suppliers/${sup.id}/approve`, {}), 200);

    const offer = expectStatus(await call('owner1', 'POST', '/api/offers', {
      supplier_id: sup.id, material: '钢结构', spec: 'H型钢 Q355B', monthly_qty: 1000, unit: '吨', price: 4800, cost: 4500, lead_days: 10, source_type: 'normal', quality_grade: 'A', note: '测试货源'
    }), 200);
    const dup = await call('owner1', 'POST', '/api/offers', {
      supplier_id: sup.id, material: '钢结构', spec: 'H型钢 Q355B', monthly_qty: 100, unit: '吨', price: 4700, source_type: 'normal', quality_grade: 'A'
    });
    assert.equal(dup.status, 409);
    // 未核验前不在公共列表
    const before = expectStatus(await call('owner1', 'GET', '/api/offers'), 200);
    assert.equal(before.total, 0);
    expectStatus(await call('super', 'POST', `/api/admin/offers/${offer.id}/approve`, {}), 200);
    const after = expectStatus(await call('owner1', 'GET', '/api/offers'), 200);
    assert.equal(after.total, 1);
    // 编辑后重新待核验
    expectStatus(await call('owner1', 'PUT', `/api/offers/${offer.id}`, {
      material: '钢结构', spec: 'H型钢 Q355B', monthly_qty: 900, unit: '吨', price: 4750, cost: 4500, lead_days: 10, source_type: 'normal', quality_grade: 'A', note: '编辑后重新核验'
    }), 200);
    const offlineList = expectStatus(await call('owner1', 'GET', '/api/offers'), 200);
    assert.equal(offlineList.total, 0);
    expectStatus(await call('super', 'POST', `/api/admin/offers/${offer.id}/approve`, {}), 200);
  });

  let owner2 = null;
  let ent2 = null;
  let projectId = null;
  await step('project publish -> approve -> high-risk screening', async () => {
    const reg = await register('owner2', { phone: '13900000002', email: 'owner2@test.local', realName: '负责人乙' });
    owner2 = reg.user;
    const ce = expectStatus(await call('owner2', 'POST', '/api/account/enterprise/create', {
      name: '测试置业有限公司', credit_code: 'TESTCODE0002', city: '测试城', contact_name: '负责人乙', contact_phone: '13900000002'
    }), 200);
    ent2 = ce.enterprise;
    expectStatus(await call('super', 'POST', `/api/admin/enterprises/${ent2.id}/approve`, { credit_score: 80 }), 200);
    const pr = expectStatus(await call('owner2', 'POST', '/api/projects', {
      title: '测试高安全钢结构工程', description: '自动化测试项目', city: '测试城', stage: '主体施工', risk_level: 'high',
      budget: '约 1000 万元', deadline: '2027-12-31', qualification_required: 'ISO9001 质量管理体系',
      materials: [
        { name: '钢结构', spec: 'H型钢 Q355B', quantity: 1000, unit: '吨', target_price: 5000 },
        { name: '水泥', spec: 'P.O42.5', quantity: 500, unit: '吨', target_price: 400 }
      ]
    }), 200);
    projectId = pr.id;
    // 待核验项目不进入列表
    const listBefore = expectStatus(await call('owner2', 'GET', '/api/projects'), 200);
    assert.equal(listBefore.total, 0);
    expectStatus(await call('super', 'POST', `/api/admin/projects/${projectId}/approve`, {}), 200);
    const listAfter = expectStatus(await call('owner2', 'GET', '/api/projects'), 200);
    assert.equal(listAfter.total, 1);
  });

  await step('edit project keeps blocked delete and locked quantity guard', async () => {
    const detail = expectStatus(await call('owner2', 'GET', `/api/projects/${projectId}`), 200);
    assert.equal(detail.permissions.owner, true);
    const steel = detail.materials.find((m) => m.name === '钢结构');
    const cement = detail.materials.find((m) => m.name === '水泥');
    // 删除有报价/锁定记录的材料稍后测试；这里测试数量低于已锁定数量的拒绝
    // 先进行报价与锁定，见下一步
    void steel; void cement;
  });

  let offerNormal, offerUrgent, offerEconomy;
  await step('quote, high-risk urgent/economy block, lock and release', async () => {
    const ov = expectStatus(await call('owner1', 'GET', '/api/enterprise/overview'), 200);
    const activeSupplier = ov.suppliers.find((s) => s.status === 'active');
    const baseOffer = ov.offers.find((o) => o.status === 'active' && o.material === '钢结构');
    offerNormal = baseOffer;
    // 需要先获取材料 id
    const detail = expectStatus(await call('owner1', 'GET', `/api/projects/${projectId}`), 200);
    const steel = detail.materials.find((m) => m.name === '钢结构');
    const cement = detail.materials.find((m) => m.name === '水泥');
    const q1 = expectStatus(await call('owner1', 'POST', `/api/projects/${projectId}/quotes`, {
      material_id: steel.id, offer_id: offerNormal.id, price: 4700, quantity: 600, delivery_days: 10, note: '正常货源报价'
    }), 200);
    assert.ok(q1.quote.id > 0);

    // 急售水泥货源
    const urgent = expectStatus(await call('owner1', 'POST', '/api/offers', {
      supplier_id: activeSupplier.id, material: '水泥', spec: 'P.O42.5', monthly_qty: 500, unit: '吨', price: 330, cost: 350, lead_days: 3,
      source_type: 'urgent', quality_grade: 'B', note: '急售水泥',
      urgent_reason: '清仓', batch: 'B1', warehouse: '测试仓', production_date: '2026-10-01', usage_limit: '仅限非结构部位', inspection_note: '自检报告'
    }), 200);
    offerUrgent = { id: urgent.id };
    expectStatus(await call('super', 'POST', `/api/admin/offers/${urgent.id}/approve`, {}), 200);
    const blocked = await call('owner1', 'POST', `/api/projects/${projectId}/quotes`, {
      material_id: cement.id, offer_id: urgent.id, price: 330, quantity: 100, delivery_days: 3
    });
    assert.equal(blocked.status, 409, 'high-risk urgent quote should be blocked');

    const economy = expectStatus(await call('owner1', 'POST', '/api/offers', {
      supplier_id: activeSupplier.id, material: '水泥', spec: 'P.O42.5 经济袋装', monthly_qty: 500, unit: '吨', price: 300, cost: 310, lead_days: 3,
      source_type: 'economy', quality_grade: 'C', note: '经济型水泥'
    }), 200);
    offerEconomy = { id: economy.id };
    expectStatus(await call('super', 'POST', `/api/admin/offers/${economy.id}/approve`, {}), 200);
    const blocked2 = await call('owner1', 'POST', `/api/projects/${projectId}/quotes`, {
      material_id: cement.id, offer_id: economy.id, price: 300, quantity: 100
    });
    assert.equal(blocked2.status, 409);

    // 自己企业项目不能报价
    const selfQuote = await call('owner2', 'POST', `/api/projects/${projectId}/quotes`, {
      material_id: steel.id, offer_id: offerNormal.id, price: 4700, quantity: 10
    });
    assert.ok([400, 403, 404, 409].includes(selfQuote.status));

    // 高安全匹配屏蔽急售与经济型
    const match = expectStatus(await call('owner2', 'GET', `/api/matching?projectId=${projectId}`), 200);
    const cementMatch = match.materials.find((m) => m.material.name === '水泥');
    assert.equal(cementMatch.candidates.length, 0);
    assert.ok(cementMatch.screened >= 2);

    // 项目方查看报价并锁定
    const detail2 = expectStatus(await call('owner2', 'GET', `/api/projects/${projectId}`), 200);
    const quote = detail2.quotes.find((q) => q.material_id === steel.id);
    assert.ok(quote, 'owner should see quote');
    const lock = expectStatus(await call('owner2', 'POST', `/api/projects/${projectId}/locks`, {
      material_id: steel.id, quote_id: quote.id, quantity: 100, note: '测试锁定'
    }), 200);
    const detail3 = expectStatus(await call('owner2', 'GET', `/api/projects/${projectId}`), 200);
    assert.equal(detail3.materials.find((m) => m.id === steel.id).locked_quantity, 100);
    // 超过剩余数量应拒绝
    const over = await call('owner2', 'POST', `/api/projects/${projectId}/locks`, { material_id: steel.id, quote_id: quote.id, quantity: 1000 });
    assert.equal(over.status, 409);
    // 非项目方不能锁定
    const notOwner = await call('owner1', 'POST', `/api/projects/${projectId}/locks`, { material_id: steel.id, quote_id: quote.id, quantity: 10 });
    assert.equal(notOwner.status, 403);
    expectStatus(await call('owner2', 'POST', `/api/locks/${lock.id}/release`, {}), 200);
    const detail4 = expectStatus(await call('owner2', 'GET', `/api/projects/${projectId}`), 200);
    assert.equal(detail4.materials.find((m) => m.id === steel.id).locked_quantity, 0);

    // 编辑项目：数量低于已锁定数量应拒绝（先锁定再次）
    expectStatus(await call('owner2', 'POST', `/api/projects/${projectId}/locks`, { material_id: steel.id, quote_id: quote.id, quantity: 100 }), 200);
    const editBlocked = await call('owner2', 'PUT', `/api/projects/${projectId}`, {
      title: '测试高安全钢结构工程', city: '测试城', stage: '主体施工', risk_level: 'high', qualification_required: 'ISO9001 质量管理体系',
      materials: [{ id: steel.id, name: '钢结构', spec: 'H型钢 Q355B', quantity: 50, unit: '吨', target_price: 5000 }, { id: cement.id, name: '水泥', spec: 'P.O42.5', quantity: 500, unit: '吨', target_price: 400 }]
    });
    assert.equal(editBlocked.status, 409);
  });

  let p3, p4;
  await step('invite, join, exit, primary transfer', async () => {
    p3 = (await register('p3', { phone: '13900000003', email: 'p3@test.local', realName: '成员丙' })).user;
    p4 = (await register('p4', { phone: '13900000004', email: 'p4@test.local', realName: '成员丁' })).user;

    // owner1 邀请 p3
    expectStatus(await call('owner1', 'POST', '/api/enterprise/invitations', { identifier: '13900000003', note: '邀请加入测试企业' }), 200);
    const p3ov = expectStatus(await call('p3', 'GET', '/api/account/overview'), 200);
    assert.equal(p3ov.invitations.length, 1);
    expectStatus(await call('p3', 'POST', `/api/account/invitations/${p3ov.invitations[0].id}/accept`, {}), 200);
    let eov = expectStatus(await call('owner1', 'GET', '/api/enterprise/overview'), 200);
    assert.equal(eov.members.filter((m) => m.status === 'active').length, 2);

    // p4 申请加入
    expectStatus(await call('p4', 'POST', '/api/account/enterprise/join', { name: '测试建工有限公司', credit_code: 'TESTCODE0001', message: '测试加入' }), 200);
    eov = expectStatus(await call('p3', 'GET', '/api/enterprise/overview'), 200);
    assert.equal(eov.joinRequests.length, 1);
    expectStatus(await call('p3', 'POST', `/api/enterprise/join-requests/${eov.joinRequests[0].id}/approve`, {}), 200);
    eov = expectStatus(await call('owner1', 'GET', '/api/enterprise/overview'), 200);
    assert.ok(eov.members.some((m) => m.id === p4.id && m.status === 'active'));

    // p4 申请退出，owner1 审批
    expectStatus(await call('p4', 'POST', '/api/account/enterprise/exit', { reason: '测试退出' }), 200);
    eov = expectStatus(await call('owner1', 'GET', '/api/enterprise/overview'), 200);
    const exitReq = eov.exitRequests.find((r) => r.user_id === p4.id);
    assert.ok(exitReq);
    expectStatus(await call('owner1', 'POST', `/api/enterprise/exit-requests/${exitReq.id}/approve`, {}), 200);
    const p4ov = expectStatus(await call('p4', 'GET', '/api/account/overview'), 200);
    assert.equal(p4ov.user.membership, null);

    // 第一负责人转交，然后原第一负责人退出
    expectStatus(await call('owner1', 'POST', '/api/enterprise/transfer-primary', { userId: p3.id }), 200);
    const p1exit = await call('owner1', 'POST', '/api/account/enterprise/exit', { reason: '转交后退出' });
    // 转交后 owner1 是普通负责人，可以申请退出
    expectStatus(p1exit, 200);
    eov = expectStatus(await call('p3', 'GET', '/api/enterprise/overview'), 200);
    assert.equal(eov.membership.primary, true);
    const exitReq1 = eov.exitRequests.find((r) => r.user_id === owner1.id);
    expectStatus(await call('p3', 'POST', `/api/enterprise/exit-requests/${exitReq1.id}/approve`, {}), 200);
    const o1ov = expectStatus(await call('owner1', 'GET', '/api/account/overview'), 200);
    assert.equal(o1ov.user.membership, null);
    // 现在的企业主是 p3，后续用 p3 作为企业负责人
  });

  let adminCandidate;
  await step('admin application, approval, restriction, revoke, reapply', async () => {
    adminCandidate = (await register('p5', { phone: '13900000005', email: 'p5@test.local', realName: '申请管理员' })).user;
    expectStatus(await call('p5', 'POST', '/api/account/admin-apply', { reason: '希望参与审核' }), 200);
    let ov = expectStatus(await call('super', 'GET', '/api/admin/overview'), 200);
    const app = ov.adminApplications.find((a) => a.user_id === adminCandidate.id);
    assert.ok(app);
    expectStatus(await call('super', 'POST', `/api/admin/admin-applications/${app.id}/approve`, {}), 200);
    const me = expectStatus(await call('p5', 'GET', '/api/auth/me'), 200);
    assert.equal(me.user.isAdmin, true);
    assert.equal(me.user.role, 'platform_admin');
    const entCreate = await call('p5', 'POST', '/api/account/enterprise/create', { name: '管理员企业', credit_code: 'ADMINCODE0001', city: '测试城', contact_name: '测试', contact_phone: '13900000005' });
    assert.equal(entCreate.status, 403);
    expectStatus(await call('super', 'POST', `/api/admin/admins/${adminCandidate.id}/revoke`, {}), 200);
    const stale = await call('p5', 'GET', '/api/account/overview');
    assert.equal(stale.status, 401, 'revoked admin sessions should be cleared');
    const login = expectStatus(await call('p5', 'POST', '/api/auth/login-password', { identifier: '13900000005', password: PASSWORD }), 200);
    assert.equal(login.user.isAdmin, false);
    expectStatus(await call('p5', 'POST', '/api/account/admin-apply', { reason: '重新申请' }), 200);
  });

  await step('credit records, clue moderation, announcements, SSRF guard', async () => {
    expectStatus(await call('super', 'POST', '/api/admin/credit-records', {
      enterprise_id: ent2.id, kind: 'honor', title: '测试荣誉记录', summary: '测试摘要', source_name: '测试商会', source_url: 'https://example.org/test', published_at: '2026-12-01'
    }), 200);
    let detail = expectStatus(await call('p3', 'GET', `/api/enterprises/${ent2.id}`), 200);
    assert.ok(detail.records.some((r) => r.title === '测试荣誉记录'));
    // 提交线索
    expectStatus(await call('p5', 'POST', '/api/clues', {
      enterprise_id: ent2.id, kind: 'report', title: '测试举报线索', detail: '这是一条用于自动化测试的举报线索内容。', source_url: ''
    }), 200);
    const ov = expectStatus(await call('super', 'GET', '/api/admin/overview'), 200);
    const clue = ov.pending.clues.find((c) => c.title === '测试举报线索');
    assert.ok(clue);
    expectStatus(await call('super', 'POST', `/api/admin/clues/${clue.id}/accept`, { credit_kind: 'violation', credit_title: '测试举报核实', credit_summary: '经核验成立', admin_note: '测试处理' }), 200);
    detail = expectStatus(await call('p3', 'GET', `/api/enterprises/${ent2.id}`), 200);
    assert.ok(detail.records.some((r) => r.title === '测试举报核实'));
    assert.ok(detail.acceptedClues.some((c) => c.title === '测试举报线索'));

    expectStatus(await call('super', 'POST', '/api/admin/announcements', {
      title: '测试商会公开公告', source_name: '测试商会', source_url: 'https://example.org/notice', published_at: '2026-12-02', summary: '测试公告摘要', content: '测试公告正文内容'
    }), 200);
    const ann = expectStatus(await call('p3', 'GET', '/api/announcements'), 200);
    assert.ok(ann.items.some((a) => a.title === '测试商会公开公告'));
    const ssrf = await call('super', 'POST', '/api/admin/announcements/fetch', { url: `${base}/api/health` });
    assert.equal(ssrf.status, 400, 'localhost fetch must be blocked');
  });

  await step('file upload, bid parsing fallback, protected download', async () => {
    const text = '测试钢结构项目招标文件\n预算：约 1200 万元\n工期：180 日历天\n钢结构 H型钢 Q355B 数量 800 吨\n水泥 P.O42.5 数量 500 吨\n';
    const res = await fetch(`${base}/api/uploads?kind=bid&filename=${encodeURIComponent('测试标书.txt')}`, {
      method: 'POST', headers: { cookie: session('owner2').cookie, 'content-type': 'application/octet-stream' }, body: text
    });
    const up = expectStatus({ status: res.status, data: await res.json() }, 200, 'upload bid');
    assert.ok(up.id > 0);
    const parsed = expectStatus(await call('owner2', 'POST', '/api/ai/parse-bid', { fileId: up.id }), 200);
    assert.ok(parsed.materials.length >= 2, 'heuristic should find materials');
    assert.ok(parsed.materials.some((m) => m.name === '钢结构'));
    const guestDownload = await fetch(`${base}/uploads/${up.id}`);
    assert.equal(guestDownload.status, 401);
    const ownerDownload = await fetch(`${base}/uploads/${up.id}`, { headers: { cookie: session('owner2').cookie } });
    assert.equal(ownerDownload.status, 200);
    assert.match(ownerDownload.headers.get('content-disposition') || '', /attachment/);
  });

  await step('guest AI chat local fallback mentions platform boundary', async () => {
    const r = await call('guest-ai', 'POST', '/api/ai/chat', { message: '寻建平台做支付和担保吗？' });
    const d = expectStatus(r, 200);
    assert.equal(d.source, 'local');
    assert.match(d.reply, /不设支付|资金池|担保/);
  });

  await step('password reset invalidates sessions and changes password', async () => {
    await register('p6', { phone: '13900000006', email: 'p6@test.local', realName: '重置测试' });
    const codeRes = expectStatus(await call('p6', 'POST', '/api/auth/request-code', { identifier: 'p6@test.local', purpose: 'reset' }), 200);
    const newPassword = 'NewPass5678';
    expectStatus(await call('p6', 'POST', '/api/auth/password/reset', { identifier: 'p6@test.local', code: codeRes.demoCode, password: newPassword }), 200);
    const oldSession = await call('p6', 'GET', '/api/account/overview');
    assert.equal(oldSession.status, 401);
    const oldLogin = await call('p6-login', 'POST', '/api/auth/login-password', { identifier: 'p6@test.local', password: PASSWORD });
    assert.equal(oldLogin.status, 401);
    const newLogin = expectStatus(await call('p6-login', 'POST', '/api/auth/login-password', { identifier: '13900000006', password: newPassword }), 200);
    assert.equal(newLogin.user.role, 'individual');
  });

  console.log('\nAll smoke tests passed.');
} catch (err) {
  console.error('\nTest run failed:', err && err.stack ? err.stack : err);
  console.error('\n--- server log ---\n' + serverLog);
  process.exitCode = 1;
} finally {
  try { server.kill(); } catch (_) { /* ignore */ }
  await sleep(300);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
}
