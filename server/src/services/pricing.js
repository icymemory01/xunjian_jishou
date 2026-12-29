'use strict';

const { HttpError } = require('../http');

/** 以同品类参考区间判断：正常 / 可解释低价 / 异常低价（自动拦截） */
function classifyPrice(rule, price) {
  const low = Number(rule.market_low);
  const high = Number(rule.market_high);
  const mid = (low + high) / 2;
  const cutoff = low * Number(rule.explainable_ratio || 0.65);
  const p = Number(price);
  let check = 'normal';
  if (p < cutoff) check = 'abnormal';
  else if (p < low) check = 'low';
  const deviation = mid > 0 ? Math.round(((mid - p) / mid) * 1000) / 10 : 0;
  return {
    low,
    high,
    mid,
    cutoff: Math.round(cutoff * 100) / 100,
    check,
    deviation,
    below_low_percent: low > 0 ? Math.round((1 - p / low) * 1000) / 10 : 0
  };
}

function getRuleByCategory(db, category) {
  const rule = db.get('SELECT * FROM jsq_price_rules WHERE category = ?', String(category || '').trim());
  if (!rule) throw new HttpError(400, '该品类暂未配置参考区间，请选择已有品类');
  return rule;
}

function listRules(db) {
  return db.all('SELECT * FROM jsq_price_rules ORDER BY id ASC').map((r) => ({
    id: r.id,
    category: r.category,
    market_low: r.market_low,
    market_high: r.market_high,
    explainable_ratio: r.explainable_ratio,
    note: r.note,
    updated_at: r.updated_at
  }));
}

function publicRule(rule) {
  if (!rule) return null;
  return {
    id: rule.id,
    category: rule.category,
    market_low: rule.market_low,
    market_high: rule.market_high,
    explainable_ratio: rule.explainable_ratio,
    note: rule.note,
    updated_at: rule.updated_at
  };
}

module.exports = { classifyPrice, getRuleByCategory, listRules, publicRule };
