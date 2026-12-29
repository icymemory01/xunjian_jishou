'use strict';

/**
 * 默认行情参考区间（元/吨，演示用初始配置，运营可在运营台维护）。
 * 这是平台规则配置，不是演示货源；共享数据库清空演示数据后仍会保留。
 */
const DEFAULT_PRICE_RULES = [
  ['螺纹钢', 3400, 4000, 0.65],
  ['盘螺', 3600, 4200, 0.65],
  ['圆钢', 3500, 4100, 0.65],
  ['热轧卷板', 3400, 4000, 0.65],
  ['冷轧卷板', 4200, 4800, 0.65],
  ['H型钢', 4200, 5000, 0.65],
  ['工字钢', 4000, 4800, 0.65],
  ['槽钢', 3900, 4600, 0.65],
  ['角钢', 3900, 4500, 0.65],
  ['钢管', 4200, 5200, 0.65],
  ['钢板', 3600, 4400, 0.65],
  ['其他钢材', 2500, 5000, 0.65]
];

function ensureDefaultPriceRules(db) {
  const count = Number(db.get('SELECT COUNT(*) AS c FROM jsq_price_rules').c);
  if (count > 0) return count;
  const now = new Date().toISOString();
  for (const [category, low, high, ratio] of DEFAULT_PRICE_RULES) {
    db.run(
      'INSERT OR IGNORE INTO jsq_price_rules (category, market_low, market_high, explainable_ratio, note, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      category, low, high, ratio, '平台初始参考区间，运营可在运营台维护；仅作风险提示，不是成交价', now
    );
  }
  return DEFAULT_PRICE_RULES.length;
}

module.exports = { DEFAULT_PRICE_RULES, ensureDefaultPriceRules };
