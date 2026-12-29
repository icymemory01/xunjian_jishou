'use strict';

const { parseJSON } = require('../context');

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function gradeOf(score) {
  if (score >= 90) return 'AAA';
  if (score >= 80) return 'AA';
  if (score >= 70) return 'A';
  if (score >= 60) return 'B';
  if (score >= 45) return 'C';
  return 'D';
}

const KIND_LABELS = {
  qualification: '资质核验',
  performance: '履约记录',
  honor: '商会荣誉',
  violation: '违规通报',
  blacklist: '风险名单'
};

const SOURCES = {
  qualification: '平台人工核验',
  performance: '平台履约记录',
  honor: '属地商会公开荣誉',
  violation: '商会 / 协会公开通报',
  blacklist: '平台人工核验'
};

/** 信用分 = 平台核验基准分 + 荣誉加分 - 违规扣分 - 风险名单扣分；仅作展示参考，不构成担保。 */
function computeCredit(db, enterprise) {
  const rows = db.all('SELECT kind, COUNT(*) AS c FROM credit_records WHERE enterprise_id = ? GROUP BY kind', enterprise.id);
  const counts = { qualification: 0, performance: 0, honor: 0, violation: 0, blacklist: 0 };
  for (const row of rows) counts[row.kind] = Number(row.c);
  const honorAdd = Math.min(10, counts.honor * 2);
  const violationSub = Math.min(30, counts.violation * 6);
  const blacklistSub = counts.blacklist > 0 ? 25 : 0;
  const base = Number(enterprise.credit_score || 0);
  const score = clamp(base + honorAdd - violationSub - blacklistSub, 0, 100);
  return {
    base_score: base,
    score,
    grade: gradeOf(score),
    adjustment: honorAdd - violationSub - blacklistSub,
    counts,
    breakdown: { honor_add: honorAdd, violation_sub: violationSub, blacklist_sub: blacklistSub }
  };
}

function verifiedCounts(db, enterpriseId) {
  const supplier = db.get("SELECT COUNT(*) AS c FROM suppliers WHERE enterprise_id = ? AND status = 'active'", enterpriseId);
  const offer = db.get(`
    SELECT COUNT(*) AS c FROM offers o
    JOIN suppliers s ON s.id = o.supplier_id
    WHERE o.enterprise_id = ? AND o.status = 'active' AND s.status = 'active'
  `, enterpriseId);
  return { suppliers: Number(supplier.c), offers: Number(offer.c) };
}

function serializeRecord(row) {
  return {
    id: row.id,
    enterprise_id: row.enterprise_id,
    kind: row.kind,
    kind_label: KIND_LABELS[row.kind] || row.kind,
    title: row.title,
    summary: row.summary,
    source_name: row.source_name,
    source_url: row.source_url,
    published_at: row.published_at,
    valid_until: row.valid_until,
    created_at: row.created_at,
    reviewed_at: row.reviewed_at
  };
}

function parseList(value) {
  return parseJSON(value, []);
}

module.exports = { clamp, gradeOf, KIND_LABELS, SOURCES, computeCredit, verifiedCounts, serializeRecord, parseList };
