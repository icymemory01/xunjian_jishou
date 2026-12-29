'use strict';

/**
 * 清空数据库与上传文件。需显式传 --yes 才会执行；--seed 同时写入演示数据。
 * 用法：node server/scripts/reset-db.js --yes [--seed]
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('../src/config');
const { openDb, closeDb } = require('../src/db');
const { seedDemo } = require('../seed');

if (!process.argv.includes('--yes')) {
  console.error('此操作会删除数据与上传文件。确认执行请追加 --yes');
  process.exit(1);
}

for (const suffix of ['xunjian.db', 'xunjian.db-wal', 'xunjian.db-shm']) {
  const file = path.join(config.dataDir, suffix);
  if (fs.existsSync(file)) fs.rmSync(file);
}
if (fs.existsSync(config.uploadsDir)) {
  for (const name of fs.readdirSync(config.uploadsDir)) {
    fs.rmSync(path.join(config.uploadsDir, name), { force: true, recursive: true });
  }
}
const db = openDb();
if (process.argv.includes('--seed') || config.seedDemo) {
  seedDemo(db);
  console.log('已清空并写入演示数据');
} else {
  console.log('已清空数据库与上传文件（未写入演示数据）');
}
closeDb();
