'use strict';

const { HttpError, sendError } = require('./http');

class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, handler) {
    const keys = [];
    const source = pattern.replace(/:[A-Za-z_][A-Za-z0-9_]*/g, (m) => {
      keys.push(m.slice(1));
      return '([^/]+)';
    });
    this.routes.push({
      method: method.toUpperCase(),
      regex: new RegExp(`^${source}/?$`),
      keys,
      handler
    });
    return this;
  }

  get(pattern, handler) { return this.add('GET', pattern, handler); }
  post(pattern, handler) { return this.add('POST', pattern, handler); }
  put(pattern, handler) { return this.add('PUT', pattern, handler); }
  delete(pattern, handler) { return this.add('DELETE', pattern, handler); }

  match(method, pathname) {
    for (const route of this.routes) {
      if (route.method !== method.toUpperCase()) continue;
      const m = pathname.match(route.regex);
      if (!m) continue;
      const params = {};
      route.keys.forEach((key, index) => {
        try { params[key] = decodeURIComponent(m[index + 1]); } catch (_) { params[key] = m[index + 1]; }
      });
      return { route, params };
    }
    return null;
  }

  async handle(ctx) {
    const found = this.match(ctx.req.method, ctx.pathname);
    if (!found) {
      try { throw new HttpError(404, '接口不存在'); } catch (err) { sendError(ctx.res, err); }
      return;
    }
    ctx.params = found.params;
    try {
      await found.route.handler(ctx);
    } catch (err) {
      if (!ctx.res.headersSent) sendError(ctx.res, err);
      else {
        console.error('[xunjian] error after headers sent:', err);
        try { ctx.res.end(); } catch (_) { /* ignore */ }
      }
    }
  }
}

module.exports = { Router };
