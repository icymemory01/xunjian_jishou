'use strict';

function median(values) {
  const nums = values.map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

const LIVE_OFFER_JOIN = `
  FROM offers o
  JOIN suppliers s ON s.id = o.supplier_id
  JOIN enterprises e ON e.id = o.enterprise_id
  WHERE o.status = 'active' AND s.status = 'active' AND e.status = 'active'
`;

/** 同品类正常（非急售/经济型）有效货源达到 3 条时用中位价，否则退回供应商申报成本。 */
function priceInsights(db, offers) {
  const out = offers.map((o) => ({ ...o, price_reference: null, price_warning: '' }));
  if (!out.length) return out;

  const materials = Array.from(new Set(out.map((o) => o.material)));
  const refs = new Map();
  for (const material of materials) {
    const rows = db.all(
      `SELECT o.price ${LIVE_OFFER_JOIN} AND o.material = ? COLLATE NOCASE AND o.source_type = 'normal'`,
      material
    );
    if (rows.length >= 3) {
      refs.set(material.toLowerCase(), { type: 'median', value: median(rows.map((r) => r.price)), sample: rows.length });
    }
  }

  for (const offer of out) {
    const key = String(offer.material || '').toLowerCase();
    const ref = refs.get(key);
    if (ref) offer.price_reference = ref;
    // 急售 / 经济型不进普通低价异常提示：急售低价本身有单独原因与限制。
    if (offer.source_type !== 'normal') continue;
    if (ref && ref.value > 0 && Number(offer.price) < ref.value * 0.75) {
      offer.price_warning = `低于同品类参考中位价约 ${Math.round((1 - offer.price / ref.value) * 100)}%（样本 ${ref.sample} 条），仅作提示，需人工复核`;
    } else if (offer.cost !== null && offer.cost !== undefined && Number(offer.price) < Number(offer.cost)) {
      offer.price_warning = '低于供应商申报成本，仅作提示，需人工复核';
    }
  }
  return out;
}

module.exports = { median, priceInsights, LIVE_OFFER_JOIN };
