'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SERVER_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(SERVER_DIR, '..');

function parseEnvFile(text) {
  const out = {};
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx < 1) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

const envFile = path.join(SERVER_DIR, '.env');
if (fs.existsSync(envFile)) {
  const fileEnv = parseEnvFile(fs.readFileSync(envFile, 'utf8'));
  for (const [key, value] of Object.entries(fileEnv)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function numberEnv(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const superAdminIdentifiers = new Set(
  String(process.env.XUNJIAN_SUPER_ADMIN_IDENTIFIERS || '')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean)
);

const config = {
  rootDir: ROOT_DIR,
  serverDir: SERVER_DIR,
  siteDir: path.resolve(ROOT_DIR, 'site'),
  dataDir: path.resolve(process.env.XUNJIAN_DATA_DIR || path.join(SERVER_DIR, 'data')),
  uploadsDir: path.resolve(process.env.XUNJIAN_UPLOADS_DIR || path.join(SERVER_DIR, 'uploads')),
  host: process.env.HOST || '127.0.0.1',
  port: numberEnv('PORT', 8788),
  sessionDays: 30,
  cookieName: 'xj_session',
  cookieSecure: process.env.XUNJIAN_COOKIE_SECURE === '1',
  otpMode: process.env.XUNJIAN_OTP_MODE || 'demo',
  seedDemo: process.env.XUNJIAN_SEED_DEMO === '1',
  publicOrigin: process.env.XUNJIAN_PUBLIC_ORIGIN || '',
  siteName: '寻建',
  ai: {
    baseUrl: String(process.env.XUNJIAN_AI_BASE_URL || '').replace(/\/+$/, ''),
    apiKey: process.env.XUNJIAN_AI_API_KEY || '',
    model: process.env.XUNJIAN_AI_MODEL || 'deepseek-chat',
    configured: Boolean(process.env.XUNJIAN_AI_API_KEY && process.env.XUNJIAN_AI_BASE_URL)
  },
  superAdminIdentifiers
};

module.exports = config;
