'use strict';

const http = require('node:http');
const config = require('./src/config');
const { openDb } = require('./src/db');
const { Router } = require('./src/router');
const {
  sendError, checkSameOrigin, clientIp, serveStatic
} = require('./src/http');
const { getUserFromRequest } = require('./src/session');
const { seedDemo } = require('./seed');

const db = openDb();
if (config.seedDemo && Number(db.get('SELECT COUNT(*) AS c FROM users').c) === 0) {
  seedDemo(db);
  console.log('[xunjian] demo data seeded (fictional sample data)');
}

const router = new Router();
require('./src/routes/auth').registerRoutes(router);
require('./src/routes/account').registerRoutes(router);
require('./src/routes/enterprise').registerRoutes(router);
require('./src/routes/suppliers').registerRoutes(router);
require('./src/routes/offers').registerRoutes(router);
require('./src/routes/projects').registerRoutes(router);
require('./src/routes/matching').registerRoutes(router);
require('./src/routes/credit').registerRoutes(router);
require('./src/routes/ai').registerRoutes(router);
require('./src/routes/admin').registerRoutes(router);
require('./src/routes/misc').registerRoutes(router);

const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', CSP);
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      checkSameOrigin(req);
    }
    if (pathname === '/api' || pathname.startsWith('/api/') || pathname.startsWith('/uploads/')) {
      const user = getUserFromRequest(db, req);
      const ctx = {
        req, res, db, url, pathname, searchParams: url.searchParams, user,
        ip: clientIp(req), config
      };
      await router.handle(ctx);
      return;
    }
    serveStatic(req, res, pathname);
  } catch (err) {
    if (!res.headersSent) sendError(res, err);
    else { try { res.end(); } catch (_) { /* ignore */ } }
  }
});

server.headersTimeout = 20000;
server.requestTimeout = 120000;
server.keepAliveTimeout = 5000;

server.listen(config.port, config.host, () => {
  console.log(`[xunjian] 寻建 · xunjian-jishou listening on http://${config.host}:${config.port}`);
  console.log(`[xunjian] data=${config.dataDir} uploads=${config.uploadsDir} ai=${config.ai.configured ? 'configured' : 'local-fallback'} seed=${config.seedDemo}`);
});

let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  server.close(() => {
    try { db.close(); } catch (_) { /* ignore */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
