import { esc, fmtNum, fmtDate, badge, icon } from '../ui.js';

export function zoneBadge() {
  return badge('急售区', 'badge-accent');
}

export function creditGradeBadge(credit, large = false) {
  if (!credit) return '';
  const cls = credit.grade === 'A' ? 'badge-green' : credit.grade === 'B' ? 'badge-blue' : credit.grade === 'C' ? 'badge-amber' : 'badge-red';
  return `<span class="badge ${cls} ${large ? 'badge-lg' : ''}">信用 ${esc(credit.grade)} · ${esc(credit.score)}</span>`;
}

export function priceReferenceText(ref) {
  if (!ref) return '';
  return `参考区间 ¥${fmtNum(ref.low)}–${fmtNum(ref.high)}/吨`;
}

export function listingCard(item) {
  const img = (item.images || [])[0];
  const low = item.price_reference && item.price_reference.check === 'low';
  const riskFlags = [];
  if (!item.has_warranty) riskFlags.push('无质保资料');
  if (item.rust_level) riskFlags.push(`锈蚀：${item.rust_level}`);
  if (item.storage_duration) riskFlags.push(`存放：${item.storage_duration}`);
  const riskSummary = riskFlags.slice(0, 3).join(' · ');
  const media = img
    ? `<img src="/uploads/${esc(img)}" alt="${esc(item.category)} ${esc(item.spec)}" loading="lazy">`
    : `<div class="listing-placeholder"><strong>${esc(item.category)}</strong><span>${esc(item.spec)}</span><small>卖家自行展示信息</small></div>`;
  return `
    <article class="card listing-card hover-lift">
      <a class="listing-media" href="#/listings/${item.id}" aria-label="查看 ${esc(item.category)} ${esc(item.spec)}">${media}
        <div class="listing-media-badges">
          ${zoneBadge(item.zone)}
          ${low ? badge('低于参考区间', 'badge-amber') : ''}
        </div>
      </a>
      <div class="listing-body">
        <div class="listing-title-row">
          <a class="listing-title" href="#/listings/${item.id}">${esc(item.category)} <span>${esc(item.spec)}</span></a>
        </div>
        <div class="listing-params">
          ${item.diameter ? `<span>直径 ${esc(item.diameter)}</span>` : ''}
          ${item.length ? `<span>长度 ${esc(item.length)}</span>` : ''}
          ${item.material_grade ? `<span>材质 ${esc(item.material_grade)}</span>` : ''}
          <span>数量 ${esc(fmtNum(item.quantity))} ${esc(item.unit)}</span>
        </div>
        <div class="listing-price-row">
          <span class="listing-price">¥${esc(fmtNum(item.price))}</span><span class="listing-unit">/${esc(item.unit)}</span>
          ${item.negotiable ? '<span class="tag">可议价</span>' : '<span class="tag">一口价</span>'}
          ${item.pickup_required ? '<span class="tag">需自提</span>' : ''}
        </div>
        <div class="listing-location">${icon('pin', 13)} ${esc(item.city || '城市未填')}${item.location ? ` · ${esc(item.location)}` : ''}</div>
        <div class="listing-tags">
          ${item.storage_duration ? `<span class="tag">存放 ${esc(item.storage_duration)}</span>` : ''}${item.rust_level ? `<span class="tag">${esc(item.rust_level)}</span>` : ''}${(item.scene_tags || []).slice(0, 3).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}
          <span class="tag">${item.has_warranty ? '有质保资料' : '无质保资料'}</span>
          <span class="tag">${item.has_id_mark ? '有编号标识' : '无编号标识'}</span>
          ${item.can_inspect ? '<span class="tag">可现场看货</span>' : ''}
        </div>
        ${riskSummary ? `<div class="listing-risk-line">${icon('alert', 13)} 风险摘要：${esc(riskSummary)}</div>` : ''}
        <div class="listing-stats">
          <span>浏览 ${esc(item.views || 0)}</span>
          <span>咨询 ${esc(item.inquiries_count || 0)}</span>
          <span>意向 ${esc(item.intents_count || 0)}</span>
          <span>已回复 ${esc(item.replied_count || 0)}</span>
          <span>联系 ${esc(item.contact_count || 0)}</span>
        </div>
        <div class="listing-seller">
          <div class="listing-seller-main">
            <span class="listing-seller-name">${esc(item.seller.name)}</span>
            <span class="small muted">${esc(item.seller.city || '')}${item.seller.is_vip ? ' · VIP' : ''}</span>
          </div>
          <div class="listing-seller-credit">${creditGradeBadge(item.seller.credit)}</div>
        </div>
        ${item.price_reason && low ? `<div class="listing-reason">${icon('alert', 13)} 卖家低价说明：${esc(String(item.price_reason).slice(0, 60))}${String(item.price_reason).length > 60 ? '…' : ''}</div>` : ''}
      </div>
      <div class="listing-foot">
        <span class="small muted">${esc(fmtDate(item.published_at))} 发布</span>
        <a class="btn btn-ghost btn-sm" href="#/listings/${item.id}">查看详情 ${icon('arrowRight', 14)}</a>
      </div>
    </article>`;
}
