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
  instance = createApi(sqlite);
  return instance;
}

function closeDb() {
  if (instance) {
    try { instance.close(); } catch (_) { /* ignore */ }
    instance = null;
  }
}

module.exports = { openDb, closeDb, createApi };
