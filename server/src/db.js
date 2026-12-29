'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

let instance = null;

function createApi(sqlite) {
  return {
    raw: sqlite,
    get(sql, ...params) {
      return sqlite.prepare(sql).get(...params);
    },
    all(sql, ...params) {
      return sqlite.prepare(sql).all(...params);
    },
    run(sql, ...params) {
      const result = sqlite.prepare(sql).run(...params);
      return {
        changes: Number(result.changes || 0),
        lastInsertRowid: Number(result.lastInsertRowid || 0)
      };
    },
    exec(sql) {
      sqlite.exec(sql);
    },
    transaction(fn) {
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const value = fn();
        sqlite.exec('COMMIT');
        return value;
      } catch (err) {
        try { sqlite.exec('ROLLBACK'); } catch (_) { /* ignore */ }
        throw err;
      }
    },
    close() {
      sqlite.close();
    }
  };
}

function openDb() {
  if (instance) return instance;
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const sqlite = new DatabaseSync(path.join(config.dataDir, 'xunjian.db'));
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA busy_timeout = 5000;');
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  sqlite.exec(schema);
  migrateUsers(sqlite);
  instance = createApi(sqlite);
  return instance;
}

/**
 * 共享数据库模式：xunjian 旧库的 users 表是 TEXT id、字段较老；
 * 新站启动时只补齐自己需要的三个列，不重建、不删除旧站用户数据。
 */
function migrateUsers(sqlite) {
  const existing = new Set(sqlite.prepare('PRAGMA table_info(users)').all().map((col) => col.name));
  const addColumn = (name, ddl) => {
    if (!existing.has(name)) sqlite.exec(`ALTER TABLE users ADD COLUMN ${name} ${ddl}`);
  };
  addColumn('project_type', "TEXT NOT NULL DEFAULT 'relaxed'");
  addColumn('vip_expires_at', 'TEXT');
  addColumn('is_operator', 'INTEGER NOT NULL DEFAULT 0');
  // 旧站的平台管理员/超级管理员在急售区对应“平台运营”角色。
  sqlite.exec('UPDATE users SET is_operator = 1 WHERE is_operator = 0 AND (is_admin = 1 OR is_super_admin = 1)');
}

function closeDb() {
  if (instance) {
    try { instance.close(); } catch (_) { /* ignore */ }
    instance = null;
  }
}

module.exports = { openDb, closeDb, createApi };
