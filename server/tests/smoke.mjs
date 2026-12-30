import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xunjian-jsq-smoke-'));
const dataDir = path.join(tmp, 'data');
const uploadsDir = path.join(tmp, 'uploads');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadsDir, { recursive: true });

// 预置最小行情规则（无演示账号与演示货源，便于逐项断言）
const schema = fs.readFileSync(path.join(root, 'server', 'src', 'schema.sql'), 'utf8');
const initDb = new DatabaseSync(path.join(dataDir, 'xunjian.db'));
initDb.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
initDb.exec(schema);
const nowIso = new Date().toISOString();
const insRule = initDb.prepare('INSERT INTO jsq_price_rules (category, market_low, market_high, explainable_ratio, note, updated_at) VALUES (?, ?, ?, ?, ?, ?)');
insRule.run('螺纹钢', 3400, 4000, 0.65, '测试区间', nowIso);
insRule.run('角钢', 3900, 4500, 0.65, '测试区间', nowIso);
initDb.close();

const port = 19000 + Math.floor(Math.random() * 800);
const base = `http://127.0.0.1:19000`.replace('19000', String(port));
const PASSWORD = 'TestPass1234';
const operatorPhone = '13900009999';

const server = spawn(process.execPath, ['server/server.js'], {
  cwd: root,
  env: {
    ...process.env,
    HOST: '127.0.0.1', PORT: String(port),
    XUNJIAN_DATA_DIR: dataDir, XUNJIAN_UPLOADS_DIR: uploadsDir,
    XUNJIAN_SEED_DEMO: '0', XUNJIAN_SEED_SAFE: '0', XUNJIAN_OTP_MODE: 'demo',
    XUNJIAN_OPERATOR_IDENTIFIERS: operatorPhone
  },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
});
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d.toString(); });
server.stderr.on('data', (d) => { serverLog += d.toString(); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitHealth() {
  for (let i = 0; i < 80; i += 1) {
    try { const r = await fetch(`${base}/api/health`); if (r.ok) return; } catch (_) { /* retry */ }
    await sleep(150);
  }
  throw new Error(`server did not start\n${serverLog}`);
}

const sessions = {};
const session = (name) => (sessions[name] || (sessions[name] = { cookie: '' }));
async function call(who, method, apiPath, body) {
  const sess = typeof who === 'string' ? session(who) : who;
  const headers = {};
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
  assert.equal(res.status, status, `${label}: expected ${status}, got ${res.status}: ${JSON.stringify(res.data)}`);
  return res.data;
}
async function register(name, { phone, email, realName, applyAdmin = false }) {
  const codeRes = expectStatus(await call(name, 'POST', '/api/auth/request-code', { phone, purpose: 'register' }), 200, `code ${name}`);
  const res = await call(name, 'POST', '/api/auth/register', {
    name: realName, city: '测试城', phone, email, password: PASSWORD, code: codeRes.demoCode
  });
  return expectStatus(res, 200, `register ${name}`).user;
}

let seq = 0;
function listingBody(overrides = {}) {
  seq += 1;
  return {
    zone: 'urgent', category: '螺纹钢', spec: `HRB400 Φ16 测试规格 ${seq}`, quantity: 10, price: 3800, city: '杭州',
    location: '测试仓', is_new: false, has_warranty: false, has_id_mark: true, description: '自动化测试急售货源描述，信息完整可核验，支持现场看货。',
    contact_phone: '13900000001', images: [], negotiable: true, pickup_required: false, ...overrides
  };
}
function urgentBody(overrides = {}) {
  return listingBody({
    zone: 'urgent', is_new: false, has_warranty: false, has_id_mark: false, price: 2800,
    scene_tags: ['自建房', '临时设施'], storage_duration: '3-6个月', rust_level: '轻微浮锈',
    rust_description: '表面轻微浮锈，端头少量弯折。', shape_description: '直条为主，带捆',
    price_reason: '工地收尾剩余，按急售处理，可现场看货。', can_inspect: true, ...overrides
  });
}

let operator, sellerA, sellerB, buyer;
const ids = {};
let imageFileId = null;
let vipListingId = null;
let secondBListing = null;
let angleListingId = null;

async function step(name, fn) {
  try { await fn(); console.log(`ok - ${name}`); }
  catch (err) { console.error(`FAIL - ${name}`); throw err; }
}

await waitHealth();
try {
  await step('guest bootstrap + basic data isolation', async () => {
    const d = expectStatus(await call('guest', 'GET', '/api/bootstrap'), 200);
    assert.equal(d.user, null);
    assert.equal(d.stats.urgent_active, 0);
    assert.equal(d.dictionaries.price_rules.length, 2);
    const gated = expectStatus(await call('guest', 'GET', '/api/listings?zone=urgent&project_type=strict'), 200);
    assert.equal(gated.strictBlocked, true);
    assert.equal(gated.items.length, 0);
    const ack = expectStatus(await call('guest', 'GET', '/api/listings?zone=urgent&project_type=strict&risk_ack=1'), 200);
    assert.equal(ack.strictBlocked, false);
  });

  await step('register operator + users via demo OTP; operator role restrictions', async () => {
    operator = await register('operator', { phone: operatorPhone, email: 'op@test.local', realName: '测试运营' });
    assert.equal(operator.isOperator, true);
    sellerA = await register('sellerA', { phone: '13900000001', email: 'sellerA@test.local', realName: '卖家甲' });
    sellerB = await register('sellerB', { phone: '13900000002', email: 'sellerB@test.local', realName: '卖家乙' });
    buyer = await register('buyer', { phone: '13900000003', email: 'buyer@test.local', realName: '买家丙' });
    assert.equal(sellerA.isOperator, false);
    expectStatus(await call('operator', 'GET', '/api/operator/overview'), 200);
    assert.equal((await call('sellerA', 'GET', '/api/operator/overview')).status, 403);
    assert.equal((await call('operator', 'POST', '/api/listings', urgentBody({ contact_phone: '13900009999' }))).status, 403);
    const dup = await call('sellerA', 'POST', '/api/auth/request-code', { phone: '13900000001', purpose: 'register' });
    assert.equal(dup.status, 429, 'OTP 60s cooldown');
    const wrong = await call('temp', 'POST', '/api/auth/register', {
      name: '错码', city: '测试城', phone: '13900000099', email: 'wrong@test.local', password: PASSWORD, code: '000000'
    });
    assert.equal(wrong.status, 400);
  });

  await step('publish validation: urgent only, urgent listing lifecycle', async () => {
    // 本站只做急售：常规分区请求被拒绝（常规货源在 xunjian）
    const regularAttempt = await call('sellerA', 'POST', '/api/listings', urgentBody({ zone: 'regular' }));
    assert.equal(regularAttempt.status, 400, JSON.stringify(regularAttempt.data));
    assert.match(String(regularAttempt.data.error || regularAttempt.data.message || ''), /只发布急售|常规/);

    // 急售货源必须选择适用场景、存放时长、锈蚀外观
    assert.equal((await call('sellerA', 'POST', '/api/listings', urgentBody({ scene_tags: [] }))).status, 400);
    assert.equal((await call('sellerA', 'POST', '/api/listings', urgentBody({ storage_duration: '' }))).status, 400);
    // 低价缺原因拒绝
    assert.equal((await call('sellerA', 'POST', '/api/listings', urgentBody({ price: 2800, price_reason: '' }))).status, 400);
    const low = expectStatus(await call('sellerA', 'POST', '/api/listings', urgentBody({ spec: 'HRB400 Φ12 低价测试' })), 200, 'urgent low publish');
    assert.equal(low.status, 'active');
    assert.equal(low.price.check, 'low');
    ids.urgentLow = low.id;
    // 再发一条在售急售货源，方便后续验证基础额度与“常规列表”请求也只返回急售货源
    const second = expectStatus(await call('sellerA', 'POST', '/api/listings', urgentBody({ spec: 'HRB400 Φ18 急售测试', price: 3700 })), 200, 'urgent second publish');
    assert.equal(second.status, 'active');
    ids.urgentSecond = second.id;

    const pub = expectStatus(await call('guest', 'GET', '/api/listings?zone=urgent&project_type=relaxed&risk_ack=1'), 200);
    assert.equal(pub.total, 2);
    assert.ok(pub.items.some((x) => x.id === low.id));
    assert.ok(pub.items.find((x) => x.id === low.id).price_reason);
    const detail = expectStatus(await call('guest', 'GET', `/api/listings/${low.id}`), 200);
    assert.equal(detail.listing.seller.credit.grade, 'B'); // 新卖家基础 70 + 资料完整度 10 = 80 分
    assert.equal(detail.viewer.is_owner, false);
    // 旧 zone=regular 参数不再返回常规列表，只返回本站急售货源
    const viaRegular = expectStatus(await call('guest', 'GET', '/api/listings?zone=regular&project_type=relaxed&risk_ack=1'), 200);
    assert.equal(viaRegular.total, 2);
    assert.ok(viaRegular.items.every((x) => x.zone === 'urgent'));
    // 用户项目类型偏好
    expectStatus(await call('buyer', 'POST', '/api/account/project-type', { projectType: 'strict' }), 200);
    const me = expectStatus(await call('buyer', 'GET', '/api/auth/me'), 200);
    assert.equal(me.user.projectType, 'strict');
  });

  await step('abnormal low price auto-block, owner preview, appeal, operator restore', async () => {
    const ab = expectStatus(await call('sellerA', 'POST', '/api/listings', urgentBody({ spec: 'HRB400 Φ14 异常低价测试', price: 1800 })), 200, 'abnormal publish');
    assert.equal(ab.status, 'blocked');
    ids.blocked = ab.id;
    const pub = expectStatus(await call('guest', 'GET', '/api/listings?zone=urgent&project_type=relaxed&risk_ack=1'), 200);
    assert.equal(pub.total, 2, 'blocked listing should not be public');
    assert.equal((await call('guest', 'GET', `/api/listings/${ab.id}`)).status, 404);
    const ownerDetail = expectStatus(await call('sellerA', 'GET', `/api/listings/${ab.id}`), 200);
    assert.equal(ownerDetail.listing.status, 'blocked');
    assert.ok(ownerDetail.listing.blocked_reason);
    const ov = expectStatus(await call('sellerA', 'GET', '/api/seller/overview'), 200);
    // 基础额度 3：在售 2 + 被拦截 1 = 3，已用完
    assert.equal(ov.quota.used, 3);
    assert.equal(ov.quota.limit, 3);
    assert.equal((await call('sellerA', 'POST', '/api/listings', urgentBody({ spec: '超出额度测试' }))).status, 409);
    const appeal = expectStatus(await call('sellerA', 'POST', `/api/listings/${ab.id}/appeal`, { message: '该批为拆旧料，有入库记录，低价因锈蚀较重，请运营复核。' }), 200);
    assert.ok(appeal.ok);
    let opOv = expectStatus(await call('operator', 'GET', '/api/operator/overview'), 200);
    assert.ok(opOv.appeals.some((a) => a.id === ab.id && a.status === 'appealing'));
    expectStatus(await call('operator', 'POST', `/api/operator/listings/${ab.id}/appeal/approve`, {}), 200);
    const d2 = expectStatus(await call('guest', 'GET', `/api/listings/${ab.id}`), 200);
    assert.equal(d2.listing.status, 'active');
    const pub2 = expectStatus(await call('guest', 'GET', '/api/listings?zone=urgent&project_type=relaxed&risk_ack=1'), 200);
    assert.equal(pub2.total, 3);
  });

  await step('base quota, VIP application/approval, VIP stats and image upload', async () => {
    // sellerB 基础额度 3
    for (let i = 0; i < 3; i += 1) {
      const r = expectStatus(await call('sellerB', 'POST', '/api/listings', urgentBody({
        spec: `Q235B 测试规格 B${i + 1}`, price: 3700, price_reason: '按参考区间内测试定价，无异常低价。',
        contact_phone: '13900000002'
      })), 200, `sellerB publish ${i}`);
      assert.equal(r.status, 'active');
      if (i === 0) secondBListing = r.id;
      if (i === 1) ids.bListing2 = r.id;
      if (i === 2) ids.bListing3 = r.id;
    }
    const ov = expectStatus(await call('sellerB', 'GET', '/api/seller/overview'), 200);
    assert.equal(ov.quota.limit, 3);
    assert.equal(ov.quota.used, 3);
    assert.equal((await call('sellerB', 'POST', '/api/listings', urgentBody({ spec: '超基础额度', contact_phone: '13900000002' }))).status, 409);
    assert.equal(ov.vip.stats, null);
    expectStatus(await call('sellerB', 'POST', '/api/seller/vip-apply', { note: '测试 VIP 额度与数据统计' }), 200);
    assert.equal((await call('sellerB', 'POST', '/api/seller/vip-apply', { note: '重复' })).status, 409);
    let opOv = expectStatus(await call('operator', 'GET', '/api/operator/overview'), 200);
    const req = opOv.vipRequests.find((v) => v.seller_name === '卖家乙');
    assert.ok(req);
    expectStatus(await call('operator', 'POST', `/api/operator/vip-requests/${req.id}/approve`, {}), 200);
    const ov2 = expectStatus(await call('sellerB', 'GET', '/api/seller/overview'), 200);
    assert.equal(ov2.quota.limit, 20);
    assert.equal(ov2.vip.active, true);
    assert.ok(ov2.vip.stats);

    // 上传图片（1x1 PNG）
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    const upRes = await fetch(`${base}/api/uploads?filename=${encodeURIComponent('测试图片.png')}`, {
      method: 'POST', headers: { cookie: session('sellerB').cookie, 'content-type': 'application/octet-stream' }, body: png
    });
    const up = await upRes.json();
    assert.equal(upRes.status, 200, JSON.stringify(up));
    assert.ok(up.id);
    imageFileId = up.id;
    assert.equal((await fetch(`${base}/uploads/${imageFileId}`)).status, 404, 'unattached file not public');
    const pub = expectStatus(await call('sellerB', 'POST', '/api/listings', urgentBody({
      spec: '角钢 L50 测试图片货源', category: '角钢', price: 2800, price_reason: '旧库存角钢，急售处理。',
      contact_phone: '13900000002', images: [imageFileId]
    })), 200, 'publish with image');
    assert.equal(pub.status, 'active');
    vipListingId = pub.id;
    angleListingId = pub.id;
    assert.equal((await fetch(`${base}/uploads/${imageFileId}`)).status, 200);
  });

  await step('contact, favorite, inquiries, reply, report/doubt, operator resolve, credit', async () => {
    const contact = expectStatus(await call('buyer', 'POST', `/api/listings/${vipListingId}/contact`, {}), 200);
    assert.equal(contact.contact_phone, '13900000002');
    const fav = expectStatus(await call('buyer', 'POST', `/api/listings/${vipListingId}/favorite`, {}), 200);
    assert.equal(fav.favorited, true);
    const detailFav = expectStatus(await call('buyer', 'GET', `/api/listings/${vipListingId}`), 200);
    assert.equal(detailFav.favorite, true);
    const inquiry = expectStatus(await call('buyer', 'POST', `/api/listings/${vipListingId}/inquiries`, {
      kind: 'intent', message: '想了解 5 吨角钢，能否按 2700 元/吨出？', intent_quantity: 5, intent_price: 2700
    }), 200);
    let sellerOv = expectStatus(await call('sellerB', 'GET', '/api/seller/overview'), 200);
    const q = sellerOv.inquiries_seller.find((x) => x.id === inquiry.id);
    assert.ok(q);
    // 其他卖家不能回复
    assert.equal((await call('sellerA', 'POST', `/api/inquiries/${inquiry.id}/reply`, { reply: '不是我' })).status, 403);
    expectStatus(await call('sellerB', 'POST', `/api/inquiries/${inquiry.id}/reply`, { reply: '可以小批量试提，请先现场看货。' }), 200);
    const buyerDetail = expectStatus(await call('buyer', 'GET', `/api/listings/${vipListingId}`), 200);
    assert.ok(buyerDetail.my_inquiries.some((x) => x.seller_reply));
    assert.equal(buyerDetail.listing.inquiries_count, 1, 'detail includes inquiry count');
    assert.equal(buyerDetail.listing.intents_count, 1, 'detail includes intent count');
    assert.equal(buyerDetail.listing.replied_count, 1, 'detail includes replied count');
    assert.equal(buyerDetail.listing.contact_count, 1, 'detail includes contact count');
    // 举报 + 存疑
    const rep = expectStatus(await call('buyer', 'POST', `/api/listings/${vipListingId}/report`, { kind: 'report', reason: '描述与实物不符', detail: '测试举报内容' }), 200);
    assert.ok(rep.ok);
    const dupRep = expectStatus(await call('buyer', 'POST', `/api/listings/${vipListingId}/report`, { kind: 'report', reason: '描述与实物不符', detail: '重复' }), 200);
    assert.equal(dupRep.already, true);
    expectStatus(await call('buyer', 'POST', `/api/listings/${vipListingId}/report`, { kind: 'doubt', reason: '', detail: '' }), 200);
    let opOv = expectStatus(await call('operator', 'GET', '/api/operator/overview'), 200);
    assert.equal(opOv.reports.length, 2);
    const reportRow = opOv.reports.find((r) => r.kind === 'report');
    const doubtRow = opOv.reports.find((r) => r.kind === 'doubt');
    expectStatus(await call('operator', 'POST', `/api/operator/reports/${reportRow.id}/resolve`, { action: 'confirm', note: '测试核实成立', points: 12 }), 200);
    expectStatus(await call('operator', 'POST', `/api/operator/reports/${doubtRow.id}/resolve`, { action: 'dismiss', note: '测试驳回存疑' }), 200);
    sellerOv = expectStatus(await call('sellerB', 'GET', '/api/seller/overview'), 200);
    assert.ok(sellerOv.credit.indicators.violations_count >= 1);
    assert.equal(sellerOv.credit.events.length >= 1, true);
    // 货源已下架
    const pub = expectStatus(await call('guest', 'GET', '/api/listings?zone=urgent&project_type=relaxed&risk_ack=1'), 200);
    assert.ok(!pub.items.some((x) => x.id === vipListingId));
    assert.equal((await call('guest', 'GET', `/api/listings/${vipListingId}`)).status, 404);
  });

  await step('offline/renew, operator force offline, manual violation, price rule re-evaluation', async () => {
    // 卖家下架 + 重新上架
    expectStatus(await call('sellerB', 'POST', `/api/listings/${secondBListing}/offline`, {}), 200);
    expectStatus(await call('sellerB', 'POST', `/api/listings/${secondBListing}/renew`, {}), 200);
    // 运营强制下架
    expectStatus(await call('operator', 'POST', `/api/operator/listings/${ids.bListing2}/offline`, { reason: '测试巡查下架' }), 200);
    let opOv = expectStatus(await call('operator', 'GET', '/api/operator/overview'), 200);
    assert.ok(!opOv.listings.some((l) => l.id === ids.bListing2));
    // 手动违规
    const before = expectStatus(await call('sellerA', 'GET', '/api/seller/overview'), 200).credit.indicators.violations_count;
    expectStatus(await call('operator', 'POST', `/api/operator/sellers/${sellerA.id}/violation`, { reason: '测试手动违规', points: 10 }), 200);
    const after = expectStatus(await call('sellerA', 'GET', '/api/seller/overview'), 200).credit.indicators.violations_count;
    assert.equal(after, before + 1);
    // 修改角钢行情规则前，先发布一条在售角钢低价货源，用于核验规则变更后的自动重新评估
    const angle2 = expectStatus(await call('sellerB', 'POST', '/api/listings', urgentBody({
      category: '角钢', spec: 'L63 测试调价拦截货源', price: 2800, price_reason: '旧库存角钢，急售处理。',
      contact_phone: '13900000002'
    })), 200, 'publish angle for rule re-evaluation');
    assert.equal(angle2.status, 'active');
    const rule = opOv.priceRules.find((r) => r.category === '角钢');
    assert.ok(rule);
    expectStatus(await call('operator', 'POST', `/api/operator/price-rules/${rule.id}`, { market_low: 4500, market_high: 5000, explainable_ratio: 0.65, note: '测试调整区间' }), 200);
    opOv = expectStatus(await call('operator', 'GET', '/api/operator/overview'), 200);
    assert.ok(opOv.appeals.some((a) => a.id === angle2.id && a.status === 'blocked'));
    const pub = expectStatus(await call('guest', 'GET', '/api/listings?zone=urgent&project_type=relaxed&risk_ack=1'), 200);
    assert.ok(!pub.items.some((x) => x.id === angle2.id));
    // 非法价格区间校验
    const badRule = await call('operator', 'POST', `/api/operator/price-rules/${rule.id}`, { market_low: 5000, market_high: 4500, explainable_ratio: 0.65, note: '' });
    assert.equal(badRule.status, 400);
  });

  await step('password reset invalidates sessions', async () => {
    const u = await register('resetUser', { phone: '13900000004', email: 'reset@test.local', realName: '重置测试' });
    const codeRes = expectStatus(await call('resetUser', 'POST', '/api/auth/request-code', { identifier: 'reset@test.local', purpose: 'reset' }), 200);
    expectStatus(await call('resetUser', 'POST', '/api/auth/password/reset', { identifier: 'reset@test.local', code: codeRes.demoCode, password: 'ResetPass5678' }), 200);
    const meAfterReset = expectStatus(await call('resetUser', 'GET', '/api/auth/me'), 200);
    assert.equal(meAfterReset.user, null);
    assert.equal((await call('resetUser2', 'POST', '/api/auth/login-password', { identifier: '13900000004', password: PASSWORD })).status, 401);
    const nl = expectStatus(await call('resetUser2', 'POST', '/api/auth/login-password', { identifier: '13900000004', password: 'ResetPass5678' }), 200);
    assert.equal(nl.user.name, '重置测试');
    void u;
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
