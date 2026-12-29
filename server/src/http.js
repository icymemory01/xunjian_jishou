'use strict';

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

class HttpError extends Error {
  constructor(status, message, code, extra) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code || undefined;
    this.extra = extra || undefined;
  }
}

function sendJson(res, status, data, extraHeaders) {
  const body = JSON.stringify(data === undefined ? null : data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...(extraHeaders || {})
  });
  res.end(body);
}

function sendError(res, err) {
  if (err instanceof HttpError) {
    sendJson(res, err.status, { error: err.message, code: err.code, ...(err.extra || {}) });
    return;
  }
  console.error('[xunjian] unhandled error:', err);
  sendJson(res, 500, { error: '服务器内部错误，请稍后再试' });
}

function readJson(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const fail = (status, message) => {
      if (done) return;
      done = true;
      reject(new HttpError(status, message));
    };
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > maxBytes) {
        fail(413, '请求内容过大');
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      if (!chunks.length) return resolve({});
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) return resolve({});
      try {
        const parsed = JSON.parse(text);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch (_) {
        reject(new HttpError(400, '请求内容不是合法的 JSON'));
      }
    });
    req.on('error', (err) => fail(400, err.message || '读取请求失败'));
  });
}

function readRaw(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    const fail = (status, message) => {
      if (done) return;
      done = true;
      reject(new HttpError(status, message));
    };
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > maxBytes) {
        fail(413, '文件过大');
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => fail(400, err.message || '读取文件失败'));
  });
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx < 1) continue;
    const key = part.slice(0, idx).trim();
    let value = part.slice(idx + 1).trim();
    try { value = decodeURIComponent(value); } catch (_) { /* keep raw */ }
    out[key] = value;
  }
  return out;
}

function clientIp(req) {
  const xri = req.headers['x-real-ip'];
  if (xri) return String(xri).trim();
  const xff = req.headers['x-forwarded-for'];
  if (xff) return String(xff).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function checkSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  const host = String(req.headers.host || '').toLowerCase();
  let originHost = '';
  try { originHost = new URL(origin).host.toLowerCase(); } catch (_) { throw new HttpError(403, '来源不合法'); }
  if (host && originHost !== host) throw new HttpError(403, '跨站请求被拒绝');
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, '跨站请求被拒绝');
}

function parsePagination(searchParams, defaultPageSize = 12, maxPageSize = 50) {
  const pageRaw = Number(searchParams.get('page') || 1);
  const sizeRaw = Number(searchParams.get('pageSize') || defaultPageSize);
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
  const pageSize = Number.isFinite(sizeRaw) && sizeRaw >= 1 ? Math.min(maxPageSize, Math.floor(sizeRaw)) : defaultPageSize;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function paginated(items, total, page, pageSize) {
  return { items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.woff2': 'font/woff2'
};

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch (_) { decoded = '/'; }
  if (decoded === '/') decoded = '/index.html';
  const safePath = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(config.siteDir, safePath);
  if (!filePath.startsWith(config.siteDir + path.sep) && filePath !== config.siteDir) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isFile()) return streamFile(req, res, filePath);
    // SPA 回退：无扩展名的路径返回 index.html
    if (!path.extname(decoded)) return streamFile(req, res, path.join(config.siteDir, 'index.html'));
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  });
}

function streamFile(req, res, filePath) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const cache = ext === '.html' ? 'no-cache' : (ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=3600');
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff'
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(filePath).pipe(res);
  });
}

module.exports = {
  HttpError,
  sendJson,
  sendError,
  readJson,
  readRaw,
  parseCookies,
  clientIp,
  checkSameOrigin,
  parsePagination,
  paginated,
  serveStatic,
  MIME
};
