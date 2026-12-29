'use strict';

const crypto = require('node:crypto');

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(password), salt, SCRYPT.keylen, {
    N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: SCRYPT.maxmem
  });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('hex')}$${key.toString('hex')}`;
}

function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = Buffer.from(parts[4], 'hex');
    const expected = Buffer.from(parts[5], 'hex');
    if (!expected.length) return false;
    const actual = crypto.scryptSync(String(password), salt, expected.length, {
      N, r, p, maxmem: Math.max(SCRYPT.maxmem, 128 * N * r * 2)
    });
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch (_) {
    return false;
  }
}

function validatePassword(password) {
  const value = String(password || '');
  if (value.length < 8 || value.length > 64) return '密码长度需为 8-64 位';
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) return '密码需同时包含字母和数字';
  return null;
}

function isPhone(value) {
  return /^1[3-9]\d{9}$/.test(String(value || '').trim());
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function hashOtp(phone, purpose, code) {
  return sha256(`${phone}|${purpose}|${code}`);
}

function generateOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

class SlidingWindow {
  constructor() {
    this.buckets = new Map();
  }

  prune(now = Date.now()) {
    if (this.buckets.size < 4000) return;
    for (const [key, arr] of this.buckets) {
      if (!arr.length || now - arr[arr.length - 1] > 24 * 3600 * 1000) this.buckets.delete(key);
    }
  }

  entries(key, windowMs, now = Date.now()) {
    const arr = this.buckets.get(key);
    if (!arr) return [];
    const keep = arr.filter((t) => now - t < windowMs);
    if (keep.length) this.buckets.set(key, keep);
    else this.buckets.delete(key);
    return keep;
  }

  count(key, windowMs) {
    return this.entries(key, windowMs).length;
  }

  hit(key, windowMs, now = Date.now()) {
    this.prune(now);
    const arr = this.entries(key, windowMs, now);
    arr.push(now);
    this.buckets.set(key, arr);
    return arr.length;
  }

  /** 返回 true 表示允许本次请求（并会计入一次）。 */
  consume(key, limit, windowMs) {
    if (this.count(key, windowMs) >= limit) return false;
    this.hit(key, windowMs);
    return true;
  }

  clear(key) {
    this.buckets.delete(key);
  }
}

const limiters = {
  authIp: new SlidingWindow(),
  loginFail: new SlidingWindow(),
  otpIp: new SlidingWindow(),
  aiChat: new SlidingWindow(),
  aiParse: new SlidingWindow(),
  aiPolish: new SlidingWindow(),
  fetchUrl: new SlidingWindow(),
  upload: new SlidingWindow(),
  mutation: new SlidingWindow()
};

module.exports = {
  hashPassword,
  verifyPassword,
  validatePassword,
  isPhone,
  isEmail,
  normalizeEmail,
  randomToken,
  sha256,
  hashOtp,
  generateOtp,
  newId,
  SlidingWindow,
  limiters
};
