'use strict';

const { parseJSON, isActiveEnterpriseMember } = require('../context');
const { median } = require('./pricing');
const { computeCredit } = require('./credit');

function normCity(value) {
  return String(value || '').trim().replace(/市$/u, '').toLowerCase();
}

function splitRequirements(value) {
  return String(value || '')
    .split(/[,，、;；\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function scoreCandidate(project, material, offer, priceRef) {
  const qty = Math.max(Number(material.quantity) || 0, 1);
  const scale = 25 * Math.min(1, (Number(offer.monthly_qty) || 0) / qty);
  const region = normCity(offer.supplier_city) && normCity(offer.supplier_city) === normCity(project.city) ? 15 : 6;

  let priceScore = 15;
  const target = Number(material.target_price);
  const price = Number(offer.price);
  if (Number.isFinite(target) && target > 0) {
    priceScore = price <= target ? 25 : Math.max(0, 25 * (target / price));
  } else if (priceRef && priceRef > 0) {
    priceScore = price <= priceRef ? 25 : Math.max(0, 25 * (priceRef / price));
  }

  const quality = { A: 15, B: 10, C: 5 }[offer.quality_grade] ?? 5;

  const required = splitRequirements(project.qualification_required);
  const certs = parseJSON(offer.supplier_certifications, []).map((c) => String(c).toLowerCase());
  let qualification = 20;
  if (required.length) {
    const matched = required.filter((req) => {
      const needle = req.toLowerCase();
      return certs.some((cert) => cert === needle || cert.includes(needle) || needle.includes(cert));
    }).length;
    qualification = 20 * (matched / required.length);
  }

  const total = scale + region + priceScore + quality + qualification;
  return {
    total: Math.round(total * 10) / 10,
    breakdown: {
      scale: Math.round(scale * 10) / 10,
      region: Math.round(region * 10) / 10,
      price: Math.round(priceScore * 10) / 10,
      quality: Math.round(quality * 10) / 10,
      qualification: Math.round(qualification * 10) / 10
    }
  };
}

function baseOfferView(o) {
  return {
    id: o.id,
    enterprise_id: o.enterprise_id,
    enterprise_name: o.enterprise_name,
    supplier_id: o.supplier_id,
    supplier_name: o.supplier_name,
    supplier_city: o.supplier_city,
    supplier_certifications: parseJSON(o.supplier_certifications, []),
    material: o.material,
    spec: o.spec,
    monthly_qty: o.monthly_qty,
    unit: o.unit,
    price: o.price,
    cost: undefined,
    lead_days: o.lead_days,
    source_type: o.source_type,
    quality_grade: o.quality_grade,
    note: o.note,
    urgent_reason: o.urgent_reason,
    batch: o.batch,
    warehouse: o.warehouse,
    usage_limit: o.usage_limit,
    inspection_note: o.inspection_note,
    images: parseJSON(o.images, [])
  };
}

/**
 * 匹配评分：供应规模 25%、地区运距 15%、报价竞争力 25%、质量等级 15%、资质达标 20%。
 * 高安全项目自动排除急售与经济型货源；本企业（或本企业成员发布）的项目不向自己推荐。
 */
function matchProject(db, project) {
  const materials = db.all('SELECT * FROM project_materials WHERE project_id = ? ORDER BY sort_order ASC, id ASC', project.id);
  const result = [];

  for (const material of materials) {
    const rows = db.all(`
      SELECT o.*, s.name AS supplier_name, s.city AS supplier_city, s.certifications AS supplier_certifications,
             e.name AS enterprise_name, e.credit_score AS enterprise_score
      FROM offers o
      JOIN suppliers s ON s.id = o.supplier_id
      JOIN enterprises e ON e.id = o.enterprise_id
      WHERE o.status = 'active' AND s.status = 'active' AND e.status = 'active'
        AND lower(trim(o.material)) = lower(trim(?))
      ORDER BY o.price ASC
    `, material.name);

    let screened = 0;
    const allowed = [];
    for (const row of rows) {
      if (project.enterprise_id && row.enterprise_id === project.enterprise_id) continue;
      if (!project.enterprise_id && isActiveEnterpriseMember(db, project.owner_user_id, row.enterprise_id)) continue;
      if (project.risk_level === 'high' && row.source_type !== 'normal') {
        screened += 1;
        continue;
      }
      allowed.push(row);
    }

    let priceRef = null;
    if (!Number.isFinite(Number(material.target_price)) || Number(material.target_price) <= 0) {
      const normalPrices = allowed.filter((o) => o.source_type === 'normal').map((o) => Number(o.price));
      priceRef = normalPrices.length >= 2 ? median(normalPrices) : null;
    }

    const creditCache = new Map();
    const candidates = allowed.map((offer) => {
      const score = scoreCandidate(project, material, offer, priceRef);
      if (!creditCache.has(offer.enterprise_id)) {
        creditCache.set(offer.enterprise_id, computeCredit(db, { id: offer.enterprise_id, credit_score: offer.enterprise_score }));
      }
      return { ...baseOfferView(offer), enterprise_credit: creditCache.get(offer.enterprise_id), score: score.total, breakdown: score.breakdown };
    }).sort((a, b) => b.score - a.score || a.price - b.price).slice(0, 8);

    result.push({
      material: {
        id: material.id,
        name: material.name,
        spec: material.spec,
        quantity: material.quantity,
        unit: material.unit,
        target_price: material.target_price,
        locked_quantity: material.locked_quantity
      },
      candidates,
      screened,
      note: project.risk_level === 'high' ? '高安全项目已自动屏蔽急售与经济型货源' : ''
    });
  }

  return {
    project: {
      id: project.id,
      title: project.title,
      city: project.city,
      stage: project.stage,
      risk_level: project.risk_level,
      enterprise_id: project.enterprise_id
    },
    materials: result,
    weights: { scale: 25, region: 15, price: 25, quality: 15, qualification: 20 }
  };
}

module.exports = { matchProject, scoreCandidate };
