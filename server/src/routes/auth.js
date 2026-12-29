'use strict';

const config = require('../config');
const { HttpError, sendJson } = require('../http');
const {
  hashPassword, verifyPassword, validatePassword, isPhone, isEmail, normalizeEmail,
  hashOtp, generateOtp, limiters
} = require('../security');
const {
  decorateUser, getUserByIdentifier, nowISO, isSuperIdentifier
} = require('../context');
const { syncSuperAdmin, createSession, clearSession, destroyUserSessions } = require('../session');

function guard(limiter, key, limit, windowMs, message) {
  if (!limiters[limiter].consume(key, limit, windowMs)) {
    throw new HttpError(429, message || '请求过于频繁，请稍后再试');
  }
}

function latestOtp(db, phone, purpose) {
  return db.get(
    'SELECT * FROM otp_codes WHERE phone = ? AND purpose = ? ORDER BY id DESC LIMIT 1',
    phone, purpose
  );
}

function verifyOtp(db, phone, purpose, code) {
  const row = latestOtp(db, phone, purpose);
  if (!row) throw new HttpError(400, '请先获取验证码');
  if (Number(row.used)) throw new HttpError(400, '验证码已使用，请重新获取');
  if (Number(row.expires_at) < Date.now()) throw new HttpError(400, '验证码已过期，请重新获取');
  if (Number(row.attempts) >= 5) throw new HttpError(429, '验证码尝试次数过多，请重新获取');
  const expected = hashOtp(phone, purpose, String(code || '').trim());
  if (expected !== row.code_hash) {
    db.run('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?', row.id);
    throw new HttpError(400, '验证码不正确');
  }
  db.run('UPDATE otp_codes SET used = 1 WHERE id = ?', row.id);
}

function createAdminApplication(db, user, reason) {
  db.run(
    "INSERT INTO admin_applications (user_id, reason, status, created_at) VALUES (?, ?, 'pending', ?)",
    user.id, String(reason || '').trim().slice(0, 500), nowISO()
  );
  db.run("UPDATE users SET admin_request_status = 'pending', updated_at = ? WHERE id = ?", nowISO(), user.id);
}

function registerRoutes(router) {
  router.post('/api/auth/request-code', async (ctx) => {
    const { db, req, res, ip } = ctx;
    const body = await require('../http').readJson(req);
    guard('otpIp', `otp:${ip}`, 12, 10 * 60 * 1000, '验证码请求过于频繁，请稍后再试');
    const purpose = String(body.purpose || '').trim();
    if (!['register', 'login', 'reset'].includes(purpose)) throw new HttpError(400, '验证码用途不合法');
    let phone;
    if (purpose === 'reset') {
      const identifier = String(body.identifier || '').trim();
      const user = getUserByIdentifier(db, identifier);
      if (!user) throw new HttpError(404, '账号不存在');
      phone = user.phone;
    } else {
      phone = String(body.phone || body.identifier || '').trim();
      if (!isPhone(phone)) throw new HttpError(400, '请输入正确的 11 位手机号');
    }
    const previous = latestOtp(db, phone, purpose);
    if (previous && Date.now() - Number(previous.created_at) < 60 * 1000) {
      const wait = Math.ceil((60 * 1000 - (Date.now() - Number(previous.created_at))) / 1000);
      throw new HttpError(429, `验证码发送过于频繁，请 ${wait} 秒后再试`);
    }
    if (config.otpMode !== 'demo') {
      throw new HttpError(503, '当前环境未启用真实短信通道，请联系管理员');
    }
    const code = generateOtp();
    const now = Date.now();
    db.run('UPDATE otp_codes SET used = 1 WHERE phone = ? AND purpose = ? AND used = 0', phone, purpose);
    db.run(
      'INSERT INTO otp_codes (phone, purpose, code_hash, expires_at, used, attempts, created_at) VALUES (?, ?, ?, ?, 0, 0, ?)',
      phone, purpose, hashOtp(phone, purpose, code), now + 5 * 60 * 1000, now
    );
    sendJson(res, 200, {
      ok: true,
      demo: true,
      demoCode: code,
      expiresInSeconds: 300,
      cooldownSeconds: 60,
      message: '演示环境：验证码已生成并显示在页面上，5 分钟内有效'
    });
  });

  router.post('/api/auth/register', async (ctx) => {
    const { db, req, res, ip } = ctx;
    const body = await require('../http').readJson(req);
    guard('authIp', `register:${ip}`, 30, 10 * 60 * 1000);
    const name = String(body.name || '').trim();
    const city = String(body.city || '').trim();
    const phone = String(body.phone || '').trim();
    const email = normalizeEmail(body.email);
    const password = String(body.password || '');
    const code = String(body.code || '').trim();
    if (name.length < 2 || name.length > 30) throw new HttpError(400, '姓名需为 2-30 个字符');
    if (city.length > 30) throw new HttpError(400, '城市名称过长');
    if (!isPhone(phone)) throw new HttpError(400, '请输入正确的 11 位手机号');
    if (!isEmail(email)) throw new HttpError(400, '请输入正确的邮箱');
    const pwdError = validatePassword(password);
    if (pwdError) throw new HttpError(400, pwdError);
    if (!/^\d{6}$/.test(code)) throw new HttpError(400, '请输入 6 位验证码');
    if (db.get('SELECT id FROM users WHERE phone = ?', phone)) throw new HttpError(409, '该手机号已注册');
    if (db.get('SELECT id FROM users WHERE email = ? COLLATE NOCASE', email)) throw new HttpError(409, '该邮箱已注册');
    verifyOtp(db, phone, 'register', code);

    const now = nowISO();
    const superUser = isSuperIdentifier(phone) || isSuperIdentifier(email);
    let userId;
    try {
      const result = db.run(`
        INSERT INTO users (name, phone, email, city, password_hash, is_admin, is_super_admin, admin_request_status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, name, phone, email, city, hashPassword(password), superUser ? 1 : 0, superUser ? 1 : 0,
      superUser ? 'approved' : 'none', now, now);
      userId = result.lastInsertRowid;
    } catch (err) {
      if (/UNIQUE|constraint/i.test(String(err.message))) throw new HttpError(409, '手机号或邮箱已注册');
      throw err;
    }
    let user = db.get('SELECT * FROM users WHERE id = ?', userId);
    if (!superUser && Boolean(body.applyAdmin)) {
      createAdminApplication(db, user, '个人注册时申请平台管理员');
      user = db.get('SELECT * FROM users WHERE id = ?', userId);
    }
    user = syncSuperAdmin(db, user);
    createSession(db, req, res, user);
    sendJson(res, 200, { user: decorateUser(db, user), message: '注册成功' });
  });

  router.post('/api/auth/login-password', async (ctx) => {
    const { db, req, res, ip } = ctx;
    const body = await require('../http').readJson(req);
    guard('authIp', `login:${ip}`, 80, 10 * 60 * 1000);
    const identifier = String(body.identifier || '').trim();
    const password = String(body.password || '');
    if (!identifier || !password) throw new HttpError(400, '请输入账号和密码');
    const failKey = `fail:${ip}:${identifier.toLowerCase()}`;
    if (limiters.loginFail.count(failKey, 15 * 60 * 1000) >= 8) {
      throw new HttpError(429, '登录失败次数过多，请 15 分钟后再试');
    }
    const user = getUserByIdentifier(db, identifier);
    if (!user || !verifyPassword(password, user.password_hash)) {
      limiters.loginFail.hit(failKey, 15 * 60 * 1000);
      throw new HttpError(401, '账号或密码不正确');
    }
    limiters.loginFail.clear(failKey);
    const synced = syncSuperAdmin(db, user);
    createSession(db, req, res, synced);
    sendJson(res, 200, { user: decorateUser(db, synced), message: '登录成功' });
  });

  router.post('/api/auth/login-code', async (ctx) => {
    const { db, req, res, ip } = ctx;
    const body = await require('../http').readJson(req);
    guard('authIp', `login-code:${ip}`, 40, 10 * 60 * 1000);
    const phone = String(body.phone || '').trim();
    const code = String(body.code || '').trim();
    if (!isPhone(phone)) throw new HttpError(400, '请输入正确的 11 位手机号');
    if (!/^\d{6}$/.test(code)) throw new HttpError(400, '请输入 6 位验证码');
    const user = db.get('SELECT * FROM users WHERE phone = ?', phone);
    if (!user) throw new HttpError(401, '该手机号尚未注册');
    verifyOtp(db, phone, 'login', code);
    const synced = syncSuperAdmin(db, user);
    createSession(db, req, res, synced);
    sendJson(res, 200, { user: decorateUser(db, synced), message: '登录成功' });
  });

  router.post('/api/auth/logout', async (ctx) => {
    clearSession(ctx.db, ctx.req, ctx.res);
    sendJson(ctx.res, 200, { ok: true });
  });

  router.post('/api/auth/password/reset', async (ctx) => {
    const { db, req, res, ip } = ctx;
    const body = await require('../http').readJson(req);
    guard('authIp', `reset:${ip}`, 20, 10 * 60 * 1000);
    const identifier = String(body.identifier || '').trim();
    const code = String(body.code || '').trim();
    const password = String(body.password || '');
    if (!identifier) throw new HttpError(400, '请输入手机号或邮箱');
    if (!/^\d{6}$/.test(code)) throw new HttpError(400, '请输入 6 位验证码');
    const pwdError = validatePassword(password);
    if (pwdError) throw new HttpError(400, pwdError);
    const user = getUserByIdentifier(db, identifier);
    if (!user) throw new HttpError(404, '账号不存在');
    verifyOtp(db, user.phone, 'reset', code);
    db.run('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', hashPassword(password), nowISO(), user.id);
    destroyUserSessions(db, user.id);
    sendJson(res, 200, { ok: true, message: '密码已重置，请重新登录' });
  });

  router.get('/api/auth/me', async (ctx) => {
    sendJson(ctx.res, 200, { user: ctx.user ? decorateUser(ctx.db, ctx.user) : null });
  });
}

module.exports = { registerRoutes };
