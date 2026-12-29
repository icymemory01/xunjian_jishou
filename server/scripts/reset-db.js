'use strict';

/**
 * 清空急售区业务数据与上传文件。需显式传 --yes 才会执行。
 *
 * 共享数据库模式说明：
 * - 新站与 xunjian.wwyl-room.cn 共用 users 表，因此本脚本不会删除数据库文件，
 *   也不会删除 users、旧站业务表或旧站会话。
 * - 只清空 jsq_* 急售区业务表、上传目录，并补回默认行情参考区间。
 * 用法：node server/scripts/reset-db.js --yes
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('../src/config');
const { openDb, closeDb } = require('../src/db');
const { ensureDefaultPriceRules } = require('../src/defaults');

if (!process.argv.includes('--yes')) {
  console.error('此操作会清空急售区业务数据与上传文件。确认执行请追加 --yes');
  process.exit(1);
}

const db = openDb();

// 子表优先清理；users 与旧站表保持不变。
const tables = [
  'jsq_contact_events', 'jsq_favorites', 'jsq_inquiries', 'jsq_reports', 'jsq_credit_events',
  'jsq_vip_requests', 'jsq_listing_events', 'jsq_listings', 'jsq_price_rules',
  'jsq_files', 'jsq_sessions', 'jsq_otp_codes'
];

db.transaction(() => {
  for (const table of tables) db.run(`DELETE FROM ${table}`);
  try { db.run("DELETE FROM sqlite_sequence WHERE name LIKE 'jsq_%'"); } catch (_) { /* no AUTOINCREMENT rows */ }
  ensureDefaultPriceRules(db);
});

if (fs.existsSync(config.uploadsDir)) {
  for (const name of fs.readdirSync(config.uploadsDir)) {
    fs.rmSync(path.join(config.uploadsDir, name), { force: true, recursive: true });
  }
}

console.log('已清空急售区业务数据与上传文件；共享 users 账号与 xunjian 旧站数据保持不变。');
console.log('已恢复默认行情参考区间；新站从空货源开始。');
closeDb();
