'use strict';

const { sendJson, readJson } = require('../http');
const { requireUser, decorateUser, nowISO } = require('../context');
const v = require('../validate');

function registerRoutes(router) {
  router.post('/api/account/project-type', async (ctx) => {
    const user = requireUser(ctx);
    const body = await readJson(ctx.req);
    const projectType = v.oneOf(body.projectType, ['relaxed', 'strict'], { label: '项目类型' });
    ctx.db.run('UPDATE users SET project_type = ?, updated_at = ? WHERE id = ?', projectType, nowISO(), user.id);
    const updated = ctx.db.get('SELECT * FROM users WHERE id = ?', user.id);
    sendJson(ctx.res, 200, {
      user: decorateUser(updated),
      message: projectType === 'strict'
        ? '已设置为严格档项目。急售区货源将自动隐藏，主动查看需二次确认。'
        : '已设置为宽松档项目。可查看并使用急售区货源。'
    });
  });
}

module.exports = { registerRoutes };
