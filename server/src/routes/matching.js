'use strict';

const { HttpError, sendJson } = require('../http');
const { requireUser, canViewProject } = require('../context');
const { matchProject } = require('../services/matching');

function registerRoutes(router) {
  router.get('/api/matching', async (ctx) => {
    const user = requireUser(ctx);
    const projectId = Number(ctx.searchParams.get('projectId') || 0);
    if (!Number.isInteger(projectId) || projectId <= 0) throw new HttpError(400, '请选择要匹配的项目');
    const project = ctx.db.get('SELECT * FROM projects WHERE id = ?', projectId);
    if (!project || !canViewProject(ctx.db, project, user)) throw new HttpError(404, '项目不存在或暂不可匹配');
    const result = matchProject(ctx.db, project);
    sendJson(ctx.res, 200, {
      ...result,
      disclaimer: '匹配分为规则测算结果（供应规模 25%、地区运距 15%、报价竞争力 25%、质量等级 15%、资质达标 20%），仅供对接参考，不构成中标、成交或质量承诺。'
    });
  });
}

module.exports = { registerRoutes };
