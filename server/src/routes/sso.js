'use strict';

const crypto = require('node:crypto');
const config = require('../config');
const { HttpError, sendJson, readJson } = require('../http');
const {
  hashPassword, randomToken, isPhone, isEmail, normalizeEmail, newId, limiters
} = require('../security');
const { decorateUser, getUserByIdentifier, isOperatorIdentifier, nowISO, requireUser } = require('../context');
const { syncOperator, createSession } = require('../session');

function verifySsoToken(token, secret) {
  if (!secret || secret.length < 32) throw new HttpError(503, '主站登录联动尚未配置共享密钥');
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new HttpError(400, '登录凭证无效');
  const expected = crypto.createHmac('sha256', secret).update(parts[0]).digest('base64url');
  const left = Buffer.from(parts[1]);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) {
    throw new HttpError(401, '登录凭证签名无效');
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  } catch (_) {
    throw new HttpError(400, '登录凭证内容无效');
  }
  if (!payload || payload.aud !== 'xunjian-jishou') throw new HttpError(401, '登录凭证来源无效');
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(payload.exp) || payload.exp <= now) throw new HttpError(401, '登录凭证已过期');
  if (!payload.iat || payload.iat > now + 60) throw new HttpError(401, '登录凭证时间无效');
  if (!payload.jti) throw new HttpError(400, '登录凭证缺少唯一标识');
  return payload;
}

function signOutboundToken(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return body + '.' + signature;
}

function registerRoutes(router) {
  // 急售区 -> 主站 xunjian：把当前登录账号一次性交还给主站，由主站建立自己的会话。
  router.post('/api/auth/sso-xunjian', async (ctx) => {
    const user = requireUser(ctx);
    if (!config.ssoSecret || config.ssoSecret.length < 32) {
      throw new HttpError(503, '主站登录联动尚未配置共享密钥');
    }
    if (!user.phone && !user.email) throw new HttpError(400, '当前账号缺少手机号或邮箱，无法联动登录');
    const now = Math.floor(Date.now() / 1000);
    const token = signOutboundToken({
      aud: 'xunjian',
      sub: user.id,
      phone: user.phone || '',
      email: user.email || '',
      name: user.name || user.company_name || '',
      city: user.city || '',
      jti: crypto.randomBytes(16).toString('hex'),
      iat: now,
      exp: now + 120
    }, config.ssoSecret);
    sendJson(ctx.res, 200, {
      ok: true,
      url: `${config.xunjianOrigin}/api/auth/sso-xunjian?token=${encodeURIComponent(token)}`,
      expiresInSeconds: 120
    });
  });

  router.post('/api/auth/sso', async (ctx) => {
    const { db, req, res, ip } = ctx;
    if (!limiters.authIp.consume(`sso:${ip}`, 30, 10 * 60 * 1000)) {
      throw new HttpError(429, '登录联动请求过于频繁，请稍后再试');
    }
    const body = await readJson(req);
    const payload = verifySsoToken(body.token, config.ssoSecret);
    const phone = String(payload.phone || '').trim();
    const email = normalizeEmail(payload.email);
    if (!isPhone(phone) || !isEmail(email)) {
      throw new HttpError(400, '主站账号缺少有效的手机号或邮箱，无法联动登录');
    }
    const rawName = String(payload.name || '').trim();
    const name = (rawName.length >= 2 ? rawName : '寻建用户').slice(0, 30);
    const city = String(payload.city || '').trim().slice(0, 30);
    const now = Date.now();
    let user = db.transaction(() => {
      db.run('DELETE FROM jsq_sso_tokens WHERE used_at < ?', now - 24 * 3600 * 1000);
      try {
        db.run('INSERT INTO jsq_sso_tokens (jti, used_at) VALUES (?, ?)', payload.jti, now);
      } catch (err) {
        if (/UNIQUE|constraint/i.test(String(err.message))) {
          throw new HttpError(409, '该登录凭证已使用，请回到主站重新点击“急售”');
        }
        throw err;
      }
      let found = getUserByIdentifier(db, phone) || getUserByIdentifier(db, email);
      if (!found) {
        const userId = newId('usr');
        const nowText = nowISO();
        const operator = isOperatorIdentifier(phone) || isOperatorIdentifier(email);
        db.run(`
          INSERT INTO users (
            id, role, company_name, city, contact, account, password_hash, created_at,
            name, phone, email, enterprise_role, membership_status, updated_at,
            is_admin, is_super_admin, is_operator, project_type
          ) VALUES (?, 'individual', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'primary', 'active', ?, 0, 0, ?, 'relaxed')
        `, userId, name, city, phone, phone, hashPassword(randomToken(32)), nowText, name, phone, email, nowText, operator ? 1 : 0);
        found = db.get('SELECT * FROM users WHERE id = ?', userId);
      }
      return found;
    });
    user = syncOperator(db, user);
    createSession(db, req, res, user);
    sendJson(res, 200, { user: decorateUser(user), message: '登录成功' });
  });
}

module.exports = { registerRoutes };
