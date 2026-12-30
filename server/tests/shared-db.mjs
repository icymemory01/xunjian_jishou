import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

/**
 * 共享数据库回归：模拟 xunjian 旧库（TEXT id 的 users + 旧 sessions/otp 表），
 * 验证新站能补齐列与 jsq_ 表、旧站旧表不被破坏、旧超管可登录运营台、新注册写入旧站兼容字段。
 */
const require = createRequire(import.meta.url);
const { hashPassword } = require('../src/security');
const root = path.resolve(import.meta.dirname, '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jsq-shared-'));
const dataDir = path.join(tmp, 'data');
const uploadsDir = path.join(tmp, 'uploads');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadsDir, { recursive: true });
const dbPath = path.join(dataDir, 'xunjian.db');

const old = new DatabaseSync(dbPath);
old.exec(`
CREATE TABLE users (
  id TEXT PRIMARY KEY, role TEXT NOT NULL, company_name TEXT NOT NULL, city TEXT NOT NULL, contact TEXT NOT NULL,
  account TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL,
  name TEXT, phone TEXT, email TEXT, enterprise_id TEXT, enterprise_role TEXT,
  membership_status TEXT NOT NULL DEFAULT 'active', reviewed_at TEXT, reviewed_by TEXT, updated_at TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0, is_super_admin INTEGER NOT NULL DEFAULT 0,
  admin_request_status TEXT NOT NULL DEFAULT '', admin_requested_at TEXT, admin_reviewed_at TEXT, admin_reviewed_by TEXT
);
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT, role TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE otp_codes (id INTEGER PRIMARY KEY AUTOINCREMENT, target TEXT NOT NULL, channel TEXT NOT NULL, account_type TEXT NOT NULL, purpose TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE projects (id TEXT PRIMARY KEY, title TEXT);
INSERT INTO projects (id, title) VALUES ('proj-old-1', '旧站示例项目');
`);
const now = new Date().toISOString();
const adminPhone = '19800000001';
old.prepare(`INSERT INTO users (id, role, company_name, city, contact, account, password_hash, created_at, name, phone, email, enterprise_role, membership_status, updated_at, is_admin, is_super_admin) VALUES (?, 'individual', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'primary', 'active', ?, 1, 1)`)
  .run('usr-old-admin', '旧站超管', '杭州', adminPhone, adminPhone, hashPassword('OldAdmin12345'), now, '旧站超管', adminPhone, 'oldadmin@test.local', now);
old.prepare("INSERT INTO sessions (token_hash, user_id, role, created_at, expires_at) VALUES ('old-token', 'usr-old-admin', 'individual', 1, 9999999999999)").run();
old.prepare("INSERT INTO otp_codes (target, channel, account_type, purpose, code_hash, expires_at, created_at) VALUES (?, 'phone', 'individual', 'login', 'x', 1, 1)").run(adminPhone);
old.close();

const port = 18900 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['server/server.js'], {
  cwd: root,
  env: {
    ...process.env, HOST: '127.0.0.1', PORT: String(port), XUNJIAN_DATA_DIR: dataDir, XUNJIAN_UPLOADS_DIR: uploadsDir,
    XUNJIAN_SEED_DEMO: '0', XUNJIAN_SEED_SAFE: '0', XUNJIAN_OTP_MODE: 'demo', XUNJIAN_OPERATOR_IDENTIFIERS: adminPhone,
    XUNJIAN_SSO_SECRET: 'shared-db-sso-test-secret-0123456789abcdef'
  },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
});
let log = '';
server.stdout.on('data', (d) => { log += d.toString(); });
server.stderr.on('data', (d) => { log += d.toString(); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(method, p, body, cookie = '') {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  let payload;
  if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(base + p, { method, headers, body: payload });
  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie()[0] || '' : '';
  let data = null;
  try { data = await res.json(); } catch (_) { /* ignore */ }
  return { status: res.status, data, setCookie };
}

try {
  for (let i = 0; i < 80; i += 1) {
    try { const r = await fetch(`${base}/api/health`); if (r.ok) break; } catch (_) { /* retry */ }
    await sleep(150);
  }
  assert.equal((await call('GET', '/api/health')).status, 200, log);
  const boot = await call('GET', '/api/bootstrap');
  assert.equal(boot.data.dictionaries.price_rules.length, 12, '默认行情规则自动补齐');
  assert.equal(boot.data.stats.sellers, 0, '不迁移演示货源');

  const db = new DatabaseSync(dbPath);
  const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  for (const c of ['project_type', 'vip_expires_at', 'is_operator']) assert.ok(cols.includes(c), `补齐列 ${c}`);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM projects').get().c, 1, '旧站业务表保留');
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM sessions').get().c, 1, '旧站会话表保留');
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name='jsq_sessions'").get().c, 1);
  db.close();

  const login = await call('POST', '/api/auth/login-password', { identifier: adminPhone, password: 'OldAdmin12345' });
  assert.equal(login.status, 200, JSON.stringify(login));
  assert.equal(login.data.user.isOperator, true, '旧站超管在新站自动成为运营');
  const cookie = login.setCookie.split(';')[0];
  assert.equal((await call('GET', '/api/operator/overview', undefined, cookie)).status, 200);

  const ssoSecret = 'shared-db-sso-test-secret-0123456789abcdef';
  const nowSeconds = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({
    aud: 'xunjian-jishou', sub: 'usr-old-admin', phone: adminPhone, email: 'oldadmin@test.local',
    name: '旧站超管', city: '杭州', jti: 'shared-db-sso-test-jti', iat: nowSeconds, exp: nowSeconds + 120
  }), 'utf8').toString('base64url');
  const token = payload + '.' + crypto.createHmac('sha256', ssoSecret).update(payload).digest('base64url');
  const sso = await call('POST', '/api/auth/sso', { token });
  assert.equal(sso.status, 200, JSON.stringify(sso));
  assert.equal(sso.data.user.id, 'usr-old-admin', '联动登录使用共享的老站账号');
  assert.equal(sso.data.user.phone, adminPhone);
  assert.equal(sso.data.user.isOperator, true);
  assert.ok(sso.setCookie.includes('xj_session='));
  assert.equal((await call('POST', '/api/auth/sso', { token })).status, 409, '一次性令牌不可重放');

  // 反向联动：急售区 -> 主站。需要登录，并签发 aud=xunjian 的短时令牌。
  assert.equal((await call('POST', '/api/auth/sso-xunjian')).status, 401);
  const reverse = await call('POST', '/api/auth/sso-xunjian', undefined, cookie);
  assert.equal(reverse.status, 200, JSON.stringify(reverse));
  assert.ok(String(reverse.data.url).includes('/api/auth/sso-xunjian?token='));
  const reverseToken = new URL(reverse.data.url).searchParams.get('token');
  const reversePayload = JSON.parse(Buffer.from(reverseToken.split('.')[0], 'base64url').toString('utf8'));
  assert.equal(reversePayload.aud, 'xunjian');
  assert.equal(reversePayload.sub, 'usr-old-admin');

  const code = await call('POST', '/api/auth/request-code', { phone: '19800000002', purpose: 'register' });
  const reg = await call('POST', '/api/auth/register', {
    name: '共享库测试用户', city: '宁波', phone: '19800000002', email: 'shared-test@test.local', password: 'NewUser12345', code: code.data.demoCode
  });
  assert.equal(reg.status, 200, JSON.stringify(reg));
  const db2 = new DatabaseSync(dbPath);
  const row = db2.prepare("SELECT id, role, company_name, city, contact, account, name, phone, email, enterprise_role, membership_status, is_admin, is_super_admin, is_operator, project_type FROM users WHERE phone = '19800000002'").get();
  assert.ok(row && String(row.id).startsWith('usr_'));
  assert.equal(row.role, 'individual');
  assert.equal(row.company_name, '共享库测试用户');
  assert.equal(row.account, '19800000002');
  assert.equal(row.is_operator, 0);
  assert.equal(row.project_type, 'relaxed');
  assert.equal(db2.prepare("SELECT is_operator FROM users WHERE id = 'usr-old-admin'").get().is_operator, 1);
  assert.equal(db2.prepare('SELECT COUNT(*) AS c FROM projects').get().c, 1);
  assert.equal(db2.prepare('SELECT COUNT(*) AS c FROM sessions').get().c, 1);
  db2.close();

  const regCookie = reg.setCookie.split(';')[0];
  const pub = await call('POST', '/api/listings', {
    zone: 'urgent', category: '螺纹钢', spec: 'HRB400 Φ16 共享库急售测试', quantity: 5, price: 2800, city: '宁波',
    scene_tags: ['自建房'], storage_duration: '3-6个月', rust_level: '轻微浮锈',
    is_new: false, has_warranty: false, has_id_mark: false, description: '共享库测试急售货源描述，信息完整。',
    price_reason: '共享库测试急售低价原因说明。', contact_phone: '19800000002', images: []
  }, regCookie);
  assert.equal(pub.status, 200, JSON.stringify(pub));
  const detail = await call('GET', `/api/listings/${pub.data.id}`);
  assert.equal(detail.status, 200);
  assert.ok(String(detail.data.listing.seller.id).startsWith('usr_'));

  console.log('shared-db tests passed.');
} catch (err) {
  console.error('\nshared-db test failed:', err && err.stack ? err.stack : err);
  console.error('--- server log ---\n' + log);
  process.exitCode = 1;
} finally {
  try { server.kill(); } catch (_) { /* ignore */ }
  await sleep(200);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) { /* ignore */ }
}
