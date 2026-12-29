import { state, loadBootstrap } from '../store.js';
import { apiFetch } from '../api.js';
import {
  esc, fmtNum, fmtDate, fmtDateTime, icon, $, $$, qsString, pager, emptyState, toast, handleError,
  refreshView, openModal, confirmDialog, setButtonBusy, notice, badge, safeHttpUrl
} from '../ui.js';
import { listingCard, creditGradeBadge } from './cards.js';

const URGENT_RISK_HTML = `
  <div class="risk-banner">
    <span class="risk-icon">${icon('alert', 19)}</span>
    <div>
      <strong>急售区风险提示：</strong>本区为急售、低价、状态不确定的钢材尾货、余料或旧库存。平台未做实物质检，不对锈蚀程度作“可用 / 不可用”判定，状态以实物为准。请现场看货、自行验货；严格档项目（桥梁、隧道、市政主干、公共建筑、大型重点工程等）不推荐、不展示急售货。
    </div>
  </div>`;

const STRICT_GATE_HTML = (zone, note = '') => `
  <div class="strict-gate">
    <div class="strict-gate-icon">${icon('shield', 30)}</div>
    <div>
      <h2>严格档项目不展示${zone === 'urgent' ? '急售区' : ''}货源</h2>
      <p>你当前选择 / 保存的项目类型为<strong>严格档</strong>。急售区货源状态不确定、平台未做实物质检，严格档项目只展示符合常规要求的合规货源。${note}</p>
      <div class="inline-actions" style="margin-top:14px">
        <button type="button" class="btn btn-primary" id="urgent-gate-ack">我已知悉风险，仍要查看急售区</button>
        <a class="btn btn-outline" href="#/urgent?project_type=relaxed">切换为宽松档查看</a>
        <a class="btn btn-ghost" href="#/offers">前往货源大厅</a>
      </div>
    </div>
  </div>`;

function statusText(status) {
  return { active: '在售', offline: '已下架', blocked: '被拦截', appealing: '申诉中', expired: '已过期' }[status] || status;
}

function statusCls(status) {
  return { active: 'badge-green', offline: 'badge-outline', blocked: 'badge-red', appealing: 'badge-amber', expired: 'badge-outline' }[status] || 'badge-outline';
}

function hoursText(h) {
  if (h === null || h === undefined) return '暂无数据';
  return `${h} 小时`;
}

function loginFor(rawPath) {
  const next = encodeURIComponent(rawPath || '/');
  location.hash = `#/login?next=${next}`;
}

function detailGatePage() {
  const el = document.createElement('div');
  el.className = 'page';
  el.innerHTML = `<div class="container">
    <div class="breadcrumb"><a href="#/">首页</a><span>/</span><a href="#/urgent">急售区</a><span>/</span><span>货源详情</span></div>
    ${URGENT_RISK_HTML}
    ${STRICT_GATE_HTML('urgent', '该货源属于急售区，直接查看同样需要二次确认。')}
  </div>`;
  return el;
}

export async function listingsListView({ route, query, raw }) {
  const zone = route.name === 'urgent' ? 'urgent' : 'regular';
  const user = state.user;
  const projectType = (query.get('project_type') || (user ? user.projectType : 'relaxed')) === 'strict' ? 'strict' : 'relaxed';
  const ack = sessionStorage.getItem('xj_urgent_risk_ack') === '1';
  const needsGate = zone === 'urgent' && projectType === 'strict' && !ack;
  const dict = (state.bootstrap && state.bootstrap.dictionaries) || {};

  if (needsGate) {
    const el = document.createElement('div');
    el.className = 'page';
    el.innerHTML = `<div class="container">
      <div class="breadcrumb"><a href="#/">首页</a><span>/</span><span>急售区</span></div>
      <div class="page-head"><div><h1 class="page-title">急售区</h1><p class="page-sub">急售、低价、状态不确定的钢材尾货、余料和旧库存信息专区。与货源大厅并列，独立规则、独立风险提示。</p></div></div>
      ${URGENT_RISK_HTML}
      ${STRICT_GATE_HTML('urgent')}
    </div>`;
    const ackBtn = $('#urgent-gate-ack', el);
    if (ackBtn) ackBtn.addEventListener('click', () => { sessionStorage.setItem('xj_urgent_risk_ack', '1'); refreshView(); });
    return { el, title: '急售区 · 寻建' };
  }

  const filters = {
    category: query.get('category') || '',
    spec: query.get('spec') || '',
    q: query.get('q') || '',
    city: query.get('city') || '',
    price_min: query.get('price_min') || '',
    price_max: query.get('price_max') || '',
    price_band: query.get('price_band') || '',
    storage_duration: query.get('storage_duration') || '',
    rust_level: query.get('rust_level') || '',
    has_warranty: query.get('has_warranty') || '',
    has_id_mark: query.get('has_id_mark') || '',
    can_inspect: query.get('can_inspect') || '',
    scene: query.get('scene') || '',
    min_credit: query.get('min_credit') || '',
    sort: query.get('sort') || 'comprehensive',
    page: query.get('page') || '1',
    pageSize: '12',
    project_type: projectType
  };
  const apiParams = { ...filters, zone, risk_ack: ack ? '1' : '0' };
  const data = await apiFetch(`/listings${qsString(apiParams)}`);
  const el = document.createElement('div');
  el.className = 'page';
  const rules = dict.price_rules || [];
  const sortOptions = zone === 'urgent' ? dict.urgent_sort : dict.regular_sort;
  const filterQuery = { ...filters };
  delete filterQuery.page;
  delete filterQuery.pageSize;
  if (zone !== 'urgent') delete filterQuery.project_type;
  const hrefFor = (page) => `#/${zone === 'urgent' ? 'urgent' : 'offers'}${qsString({ ...filterQuery, page: page > 1 ? page : '' })}`;

  const regularFilters = `
    <div class="filter-group"><h4>品类规格</h4>
      <select name="category" aria-label="品类"><option value="">全部品类</option>${rules.map((r) => `<option value="${esc(r.category)}" ${filters.category === r.category ? 'selected' : ''}>${esc(r.category)}</option>`).join('')}</select>
      <input name="spec" type="search" maxlength="60" value="${esc(filters.spec)}" placeholder="规格 / 直径 / 材质">
    </div>
    <div class="filter-group"><h4>地域</h4><input name="city" type="search" maxlength="30" value="${esc(filters.city)}" placeholder="存放城市"></div>
    <div class="filter-group"><h4>价格区间（元/吨）</h4>
      <div class="range-row"><input name="price_min" type="number" min="0" step="1" value="${esc(filters.price_min)}" placeholder="最低"><span>—</span><input name="price_max" type="number" min="0" step="1" value="${esc(filters.price_max)}" placeholder="最高"></div>
    </div>
    <div class="filter-group"><h4>关键词</h4><input name="q" type="search" maxlength="60" value="${esc(filters.q)}" placeholder="描述、地点、卖家"></div>`;

  const urgentFilters = `
    <div class="filter-group"><h4>项目类型</h4>
      <select name="project_type" aria-label="项目类型">
        <option value="relaxed" ${projectType === 'relaxed' ? 'selected' : ''}>宽松档（自建房 / 临时设施等）</option>
        <option value="strict" ${projectType === 'strict' ? 'selected' : ''}>严格档（桥梁 / 隧道 / 重点工程）</option>
      </select>
      <span class="field-hint">严格档项目只展示常规合规货源，急售区货源自动隐藏。</span>
    </div>
    <div class="filter-group"><h4>品类规格</h4>
      <select name="category" aria-label="品类"><option value="">全部品类</option>${rules.map((r) => `<option value="${esc(r.category)}" ${filters.category === r.category ? 'selected' : ''}>${esc(r.category)}</option>`).join('')}</select>
      <input name="spec" type="search" maxlength="60" value="${esc(filters.spec)}" placeholder="规格 / 直径 / 材质">
    </div>
    <div class="filter-group"><h4>价格偏离度</h4>
      <select name="price_band" aria-label="价格偏离度">
        <option value="">不限</option>
        <option value="below" ${filters.price_band === 'below' ? 'selected' : ''}>低于参考区间</option>
        <option value="in_range" ${filters.price_band === 'in_range' ? 'selected' : ''}>参考区间内</option>
        <option value="below20" ${filters.price_band === 'below20' ? 'selected' : ''}>低于中位价 20% 以上</option>
        <option value="below30" ${filters.price_band === 'below30' ? 'selected' : ''}>低于中位价 30% 以上</option>
      </select>
    </div>
    <div class="filter-group"><h4>存放状态</h4>
      <select name="storage_duration" aria-label="存放时长"><option value="">存放时长不限</option>${(dict.storage_durations || []).map((s) => `<option value="${esc(s)}" ${filters.storage_duration === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
      <select name="rust_level" aria-label="锈蚀外观"><option value="">锈蚀外观不限</option>${(dict.rust_levels || []).map((s) => `<option value="${esc(s)}" ${filters.rust_level === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
    </div>
    <div class="filter-group"><h4>资料情况</h4>
      <select name="has_warranty" aria-label="质保资料"><option value="">质保资料不限</option><option value="1" ${filters.has_warranty === '1' ? 'selected' : ''}>有质保资料</option><option value="0" ${filters.has_warranty === '0' ? 'selected' : ''}>无质保资料</option></select>
      <select name="has_id_mark" aria-label="编号标识"><option value="">编号标识不限</option><option value="1" ${filters.has_id_mark === '1' ? 'selected' : ''}>有编号标识</option><option value="0" ${filters.has_id_mark === '0' ? 'selected' : ''}>无编号标识</option></select>
      <label class="check-row"><input type="checkbox" name="can_inspect" value="1" ${filters.can_inspect === '1' ? 'checked' : ''}><span>可现场看货</span></label>
    </div>
    <div class="filter-group"><h4>用途标签</h4>
      <select name="scene" aria-label="用途标签"><option value="">全部适用场景</option>${(dict.scene_tags || []).map((s) => `<option value="${esc(s)}" ${filters.scene === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
    </div>
    <div class="filter-group"><h4>地域</h4><input name="city" type="search" maxlength="30" value="${esc(filters.city)}" placeholder="存放城市"></div>
    <div class="filter-group"><h4>卖家信用</h4>
      <select name="min_credit" aria-label="卖家信用"><option value="">不限</option><option value="90" ${filters.min_credit === '90' ? 'selected' : ''}>A 级（90 分及以上）</option><option value="75" ${filters.min_credit === '75' ? 'selected' : ''}>B 级及以上（75 分及以上）</option><option value="60" ${filters.min_credit === '60' ? 'selected' : ''}>C 级及以上（60 分及以上）</option></select>
    </div>`;

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/">首页</a><span>/</span><span>${zone === 'urgent' ? '急售区' : '货源大厅'}</span></div>
      <div class="page-head">
        <div>
          <h1 class="page-title">${zone === 'urgent' ? '急售区' : '货源大厅'}</h1>
          <p class="page-sub">${zone === 'urgent'
            ? '急售、低价、状态不确定的钢材尾货、余料和旧库存信息专区。与货源大厅并列，独立规则、独立风险提示。平台只做实和信息展示与联系通道，不质检、不担保、不碰资金。'
            : '常规货源区承接新货与带完整质保资料的合规货源，适合常规项目与严格档项目。质保资料由卖家自行填写，平台不对资料真实性作担保。'}</p>
        </div>
        <div class="page-head-actions">
          <a class="btn btn-outline" href="#/${zone === 'urgent' ? 'offers' : 'urgent'}">${zone === 'urgent' ? '去货源大厅' : '去急售区'}</a>
          <a class="btn btn-primary" href="#/seller/publish">${icon('plus', 15)} 发布货源</a>
        </div>
      </div>
      ${zone === 'urgent' ? URGENT_RISK_HTML : `<div class="risk-banner risk-regular"><span class="risk-icon">${icon('shield', 19)}</span><div><strong>常规货源说明：</strong>本区由卖家声明为新货并带质保资料；平台未核对资料真实性，不提供质检报告，不背书质量与资料真伪，请买家自行核对并进行必要的到货验收。</div></div>`}
      <div class="listing-layout">
        <details class="filter-side card" open>
          <summary>筛选条件</summary>
          <form id="listing-filter-form">
            <div class="filter-group mobile-sort"><h4>排序</h4>
              <select name="sort">${(sortOptions || []).map((o) => `<option value="${esc(o.value)}" ${filters.sort === o.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>
            </div>
            ${zone === 'urgent' ? urgentFilters : regularFilters}
            <div class="filter-actions">
              <button type="submit" class="btn btn-primary btn-sm btn-block" id="listing-filter-submit">应用筛选</button>
              <a class="btn btn-outline btn-sm btn-block" href="#/${zone === 'urgent' ? 'urgent' : 'offers'}${zone === 'urgent' ? '?project_type=relaxed' : ''}">重置</a>
            </div>
            ${zone === 'urgent' ? `<p class="filter-note">严格档项目不展示急售货源；如你已二次确认，可继续浏览但请自行判断用途适配性。</p>` : ''}
          </form>
        </details>
        <div class="listing-main">
          <div class="results-meta">
            <span>共找到 <strong>${esc(fmtNum(data.total, 0))}</strong> 条在售货源</span>
            <label class="sort-inline">排序：
              <select id="listing-sort-top">
                ${(sortOptions || []).map((o) => `<option value="${esc(o.value)}" ${filters.sort === o.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
              </select>
            </label>
          </div>
          ${data.items.length ? `
            <div class="cards-grid listing-grid">${data.items.map(listingCard).join('')}</div>
            ${pager({ page: data.page, pages: data.pages, makeHref: hrefFor })}
          ` : emptyState({
            iconName: zone === 'urgent' ? 'truck' : 'building',
            title: zone === 'urgent' ? '暂时没有符合条件的急售货源' : '暂时没有符合条件的常规货源',
            text: '可以调整筛选条件，或发布一条货源信息等待买家联系。',
            action: '<a class="btn btn-primary" href="#/seller/publish">发布货源</a>'
          })}
        </div>
      </div>
    </div>`;

  const form = $('#listing-filter-form', el);
  const buildQuery = (overrides = {}) => {
    const fd = new FormData(form);
    const next = { ...filters };
    for (const key of ['category', 'spec', 'city', 'price_min', 'price_max', 'price_band', 'storage_duration', 'rust_level', 'has_warranty', 'has_id_mark', 'scene', 'min_credit', 'sort', 'project_type', 'q']) {
      if (fd.has(key)) next[key] = fd.get(key) || '';
      else if (['q', 'has_id_mark'].includes(key)) next[key] = '';
    }
    next.can_inspect = form.querySelector('[name="can_inspect"]')?.checked ? '1' : '';
    if (zone !== 'urgent') { delete next.project_type; }
    Object.assign(next, overrides);
    delete next.page; delete next.pageSize;
    return next;
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const next = buildQuery();
    location.hash = `#/${zone === 'urgent' ? 'urgent' : 'offers'}${qsString(next)}`;
  });
  const sortTop = $('#listing-sort-top', el);
  sortTop.addEventListener('change', () => {
    const next = buildQuery({ sort: sortTop.value });
    location.hash = `#/${zone === 'urgent' ? 'urgent' : 'offers'}${qsString(next)}`;
  });
  const mobileSort = form.querySelector('.mobile-sort select');
  if (mobileSort) mobileSort.addEventListener('change', () => {
    const next = buildQuery({ sort: mobileSort.value });
    location.hash = `#/${zone === 'urgent' ? 'urgent' : 'offers'}${qsString(next)}`;
  });

  return { el, title: `${zone === 'urgent' ? '急售区' : '货源大厅'} · 寻建` };
}

export async function listingDetailView({ params, raw }) {
  const d = await apiFetch(`/listings/${params.id}`);
  const l = d.listing;
  const viewer = d.viewer;
  const ack = sessionStorage.getItem('xj_urgent_risk_ack') === '1';
  if (viewer.requires_risk_ack && !ack) {
    const gate = detailGatePage();
    const ackBtn = $('#urgent-gate-ack', gate);
    if (ackBtn) ackBtn.addEventListener('click', () => { sessionStorage.setItem('xj_urgent_risk_ack', '1'); refreshView(); });
    return { el: gate, title: '急售货源详情 · 寻建' };
  }

  const el = document.createElement('div');
  el.className = 'page';
  const publicVisible = l.status === 'active' && l.expires_at >= new Date().toISOString();
  const canInteract = publicVisible && !viewer.is_owner && !viewer.is_operator;
  const credit = l.seller.credit;
  const ref = l.price_reference || {};
  const deviationText = Number(ref.deviation) >= 0 ? `低于中位价约 ${esc(Math.abs(Number(ref.deviation)))}%` : `高于中位价约 ${esc(Math.abs(Number(ref.deviation)))}%`;
  const statusHtml = publicVisible ? '' : `<div class="status-banner status-${esc(l.status === 'blocked' ? 'rejected' : 'pending')}">
      <strong>当前状态：${esc(statusText(l.status))}</strong>${l.blocked_reason ? ` · ${esc(l.blocked_reason)}` : ''}${l.appeal_text ? `<br>卖家申诉说明：${esc(l.appeal_text)}` : ''}${l.appeal_result ? `<br>申诉结果：${esc(l.appeal_result === 'approved' ? '已通过' : '未通过')}` : ''}
      <div class="inline-actions" style="margin-top:10px"><a class="btn btn-outline btn-sm" href="#/seller?tab=listings">去卖家中心处理</a></div>
    </div>`;

  const images = l.images || [];
  const gallery = images.length
    ? images.map((id) => `<a class="gallery-item" href="/uploads/${esc(id)}" target="_blank" rel="noopener"><img src="/uploads/${esc(id)}" alt="${esc(l.category)} 卖家自行展示图片" loading="lazy"></a>`).join('')
    : `<div class="gallery-item gallery-placeholder">${icon('image', 30)}<span>卖家暂未上传图片</span></div>`;

  const sceneBlock = l.zone === 'urgent'
    ? `<div class="scene-box">
        <div class="scene-apply"><h4>${icon('check', 15)} 适用场景（卖家选择的用途标签）</h4><div class="chips">${(l.scene_tags || []).map((t) => `<span class="badge badge-green">${esc(t)}</span>`).join('') || '<span class="small muted">卖家未填写</span>'}</div></div>
        <div class="scene-avoid"><h4>${icon('alert', 15)} 不适用场景</h4><p>桥梁、隧道、市政主干、公共建筑、大型重点工程等严格档项目，及任何需要平台质检背书、承重结构或受力构件的用途。</p></div>
      </div>`
    : `<div class="scene-box">
        <div class="scene-apply"><h4>${icon('check', 15)} 适用场景</h4><p>常规项目与严格档项目（需买家自行核对质保资料、编号与实物）。</p></div>
        <div class="scene-avoid"><h4>${icon('alert', 15)} 注意事项</h4><p>资料真实性由卖家自行填写，平台未核对；请买家自行核验并按需送检，不以平台页面作为合规背书。</p></div>
      </div>`;

  const myInquiries = d.my_inquiries || [];
  const inspectionTips = `
    <ul class="tips-list">
      <li>核对品类、直径、长度、数量 / 过磅数与实际是否一致，注意混规格、短尺与弯曲。</li>
      <li>观察锈蚀外观与锈层范围，必要时要求现场取样或委托第三方检测；平台不判断“可用 / 不可用”。</li>
      <li>核对是否有质保书、编号标识，并注意平台不对其真实性作担保；不要仅凭照片、视频或编号作判断。</li>
      <li>确认是否可现场看货、是否可小批量试提、是否需要自提、是否可议价及交期；留存沟通记录。</li>
      <li>交易与验货由双方在线下完成，平台不代收代付、不担保交易，请自行确认对方身份与来源合法性。</li>
    </ul>`;

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/">首页</a><span>/</span><a href="#/${l.zone === 'urgent' ? 'urgent' : 'offers'}">${l.zone === 'urgent' ? '急售区' : '货源大厅'}</a><span>/</span><span>货源详情</span></div>
      ${l.zone === 'urgent' ? URGENT_RISK_HTML : `<div class="risk-banner risk-regular"><span class="risk-icon">${icon('shield', 19)}</span><div><strong>常规货源说明：</strong>卖家声明该货源为新货并带质保资料。平台未核实资料真实性，不提供质检报告或质量结论。</div></div>`}
      ${statusHtml}
      <div class="detail-grid">
        <div class="detail-main">
          <div class="hero-card">
            <div class="tags">
              ${l.zone === 'urgent' ? badge('急售区', 'badge-accent') : badge('常规货源', 'badge-green')}
              ${l.price_reference && l.price_reference.check === 'low' ? badge('低于参考区间', 'badge-amber') : ''}
              ${badge(`${l.category}`, 'badge-outline')}
              ${badge(`信用 ${credit ? `${credit.grade} · ${credit.score}` : '暂无'}`, 'badge-outline')}
            </div>
            <h1>${esc(l.category)} <span class="detail-spec">${esc(l.spec)}</span></h1>
            <div class="meta-grid">
              <div class="meta-box"><span>期望价格</span><strong>¥${esc(fmtNum(l.price))} / ${esc(l.unit)}</strong></div>
              <div class="meta-box"><span>数量 / 重量</span><strong>${esc(fmtNum(l.quantity))} ${esc(l.unit)}</strong></div>
              <div class="meta-box"><span>存放地</span><strong>${esc(l.city)}${l.location ? ` · ${esc(l.location)}` : ''}</strong></div>
              <div class="meta-box"><span>交易意向</span><strong>${l.negotiable ? '可议价' : '一口价'}${l.pickup_required ? ' · 需自提' : ''}</strong></div>
              <div class="meta-box"><span>发布 / 有效期至</span><strong>${esc(fmtDate(l.published_at))} / ${esc(fmtDate(l.expires_at))}</strong></div>
              <div class="meta-box"><span>浏览</span><strong>${esc(fmtNum(l.views, 0))} 次</strong></div>
            </div>
            <div class="inline-actions" style="margin-top:16px">
              ${canInteract ? `<button type="button" class="btn btn-primary btn-sm" id="contact-seller-btn">${icon('users', 15)} 联系卖家</button>
              <button type="button" class="btn btn-outline btn-sm" id="inquiry-btn">留言 / 意向</button>
              <button type="button" class="btn btn-outline btn-sm" id="favorite-btn">${d.favorite ? '已收藏' : '收藏'}</button>
              <button type="button" class="btn btn-outline btn-sm" id="doubt-btn">标记信息存疑${d.open_doubts ? `（${d.open_doubts}）` : ''}</button>
              <button type="button" class="btn btn-danger-ghost btn-sm" id="report-btn">举报</button>` : ''}
              ${viewer.is_owner && ['active', 'offline', 'expired'].includes(l.status) ? `<a class="btn btn-outline btn-sm" href="#/seller/publish/${l.id}">${icon('edit', 15)} 编辑货源</a>` : ''}
              ${viewer.is_owner && l.status === 'blocked' ? `<a class="btn btn-primary btn-sm" href="#/seller?tab=listings">去卖家中心提交申诉说明</a>` : ''}
            </div>
            ${canInteract ? `<p class="small muted" style="margin-top:10px">联系卖家、留言、收藏、举报、信息存疑标记均需登录；平台仅提供信息通道。</p>` : ''}
          </div>

          <div class="panel">
            <div class="panel-head"><h3>${icon('file', 17)} 基本参数</h3></div>
            <div class="panel-body">
              <div class="kv-list detail-kv">
                <div class="kv-row"><span class="kv-label">品类</span><span class="kv-value">${esc(l.category)}</span></div>
                <div class="kv-row"><span class="kv-label">规格</span><span class="kv-value">${esc(l.spec)}</span></div>
                <div class="kv-row"><span class="kv-label">直径 / 长度</span><span class="kv-value">${esc(l.diameter || '未填写')} / ${esc(l.length || '未填写')}</span></div>
                <div class="kv-row"><span class="kv-label">材质 / 牌号</span><span class="kv-value">${esc(l.material_grade || '未填写')}</span></div>
                <div class="kv-row"><span class="kv-label">数量 / 重量</span><span class="kv-value">${esc(fmtNum(l.quantity))} ${esc(l.unit)}</span></div>
                <div class="kv-row"><span class="kv-label">存放城市 / 地点</span><span class="kv-value">${esc(l.city)}${l.location ? ` · ${esc(l.location)}` : ''}</span></div>
                <div class="kv-row"><span class="kv-label">卖家是否声明新货</span><span class="kv-value">${l.is_new ? '是' : '否（或未声明）'}</span></div>
              </div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>${icon('history', 17)} 状态描述（事实陈述）</h3><span class="small muted">由卖家自行描述，平台不做可用性判断</span></div>
            <div class="panel-body">
              <div class="kv-list detail-kv">
                <div class="kv-row"><span class="kv-label">存放时长</span><span class="kv-value">${esc(l.storage_duration || '未填写')}</span></div>
                <div class="kv-row"><span class="kv-label">锈蚀外观</span><span class="kv-value">${esc(l.rust_level || '未填写')}</span></div>
                <div class="kv-row"><span class="kv-label">形态与捆扎</span><span class="kv-value">${esc(l.shape_description || '未填写')}</span></div>
                <div class="kv-row"><span class="kv-label">是否混规格</span><span class="kv-value">${l.mixed_specs ? '是' : '否'}</span></div>
              </div>
              ${l.rust_description ? `<div class="fact-block"><h4>外观事实描述</h4><p>${esc(l.rust_description)}</p></div>` : ''}
              ${l.description ? `<div class="fact-block"><h4>补充说明</h4><p>${esc(l.description)}</p></div>` : ''}
              <div class="notice notice-neutral">以上为卖家自行填写的事实描述；平台不背书锈蚀状态，不判断“质量好”“几乎全新”或“可用 / 不可用”。</div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>${icon('shield', 17)} 资料情况</h3><span class="small muted">只标注有 / 无，不把资料或素材作为信用加分</span></div>
            <div class="panel-body">
              <div class="doc-grid">
                <div class="doc-item ${l.has_warranty ? 'yes' : 'no'}"><span>质保资料</span><strong>${l.has_warranty ? '有（卖家声明）' : '无'}</strong></div>
                <div class="doc-item ${l.has_id_mark ? 'yes' : 'no'}"><span>编号标识</span><strong>${l.has_id_mark ? '有（卖家声明）' : '无'}</strong></div>
                <div class="doc-item ${l.can_inspect ? 'yes' : 'no'}"><span>可现场看货</span><strong>${l.can_inspect ? '可预约' : '未标注'}</strong></div>
                <div class="doc-item ${l.can_small_trial ? 'yes' : 'no'}"><span>可小批量试提</span><strong>${l.can_small_trial ? '可协商' : '未标注'}</strong></div>
              </div>
              <div class="notice notice-warn">平台不对质保书、编号标识、图片 / 视频的真实性作担保；这些素材不作为信用加分项，也不允许被用于伪装成“官方背书”。</div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>${icon('truck', 17)} 交易意向与价格说明</h3></div>
            <div class="panel-body">
              <div class="kv-list detail-kv">
                <div class="kv-row"><span class="kv-label">期望价格</span><span class="kv-value"><strong>¥${esc(fmtNum(l.price))} / ${esc(l.unit)}</strong></span></div>
                <div class="kv-row"><span class="kv-label">同品类参考区间</span><span class="kv-value">¥${esc(fmtNum(ref.low))}–${esc(fmtNum(ref.high))} /吨（中位价 ¥${esc(fmtNum(ref.mid))}）</span></div>
                <div class="kv-row"><span class="kv-label">报价相对参考</span><span class="kv-value">${deviationText}${ref.check === 'low' ? ' · 低于参考区间下限' : ' · 处于参考区间内'}</span></div>
                <div class="kv-row"><span class="kv-label">是否可议价 / 是否需自提</span><span class="kv-value">${l.negotiable ? '可议价' : '一口价'} / ${l.pickup_required ? '需自提' : '未要求自提'}</span></div>
              </div>
              ${l.price_reason ? `<div class="fact-block low-reason"><h4>低价原因（卖家填写）</h4><p>${esc(l.price_reason)}</p></div>` : ''}
              <div class="notice notice-neutral">参考区间由平台运营维护，仅用于识别明显偏离行情的风险信号，不是市场报价、成交价或平台定价；低价格不代表质量结论，也不代表一定能成交。</div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>${icon('pin', 17)} 适用场景</h3><span class="small muted">按用途风险分级，不按“好货 / 坏货”分级</span></div>
            <div class="panel-body">
              ${sceneBlock}
              <div class="notice notice-neutral" style="margin-top:12px">严格档项目（桥梁、隧道、市政主干、公共建筑、大型重点工程等）只允许展示符合常规要求的合规货源；本急售区货源对该类需求不展示、不推荐。</div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>${icon('image', 17)} 卖家自行展示图片</h3><span class="small muted">平台不对真实性作判断，不作为信用加分项</span></div>
            <div class="panel-body">
              <div class="gallery">${gallery}</div>
              <p class="small muted" style="margin-top:10px">图片由卖家自行上传；平台未对图片真实性、拍摄时间、是否来自他处作判断。请现场看货核验。</p>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>${icon('check', 17)} 现场看货建议与验货要点</h3></div>
            <div class="panel-body">${inspectionTips}</div>
          </div>

          ${myInquiries.length ? `
          <div class="panel">
            <div class="panel-head"><h3>${icon('users', 17)} 我的留言与意向</h3><span class="small muted">卖家回复后会显示在这里</span></div>
            <div class="panel-body tight">
              ${myInquiries.map((q) => `
                <div class="inquiry-item">
                  <div class="inquiry-head"><span class="badge ${q.kind === 'intent' ? 'badge-accent' : 'badge-blue'}">${q.kind === 'intent' ? `意向${q.intent_quantity ? ` · ${esc(fmtNum(q.intent_quantity))} 吨` : ''}${q.intent_price ? ` · ¥${esc(fmtNum(q.intent_price))}/吨` : ''}` : '留言'}</span><span class="small muted">${esc(fmtDateTime(q.created_at))}</span></div>
                  <p class="inquiry-message">${esc(q.message)}</p>
                  ${q.seller_reply ? `<div class="inquiry-reply"><strong>卖家回复：</strong>${esc(q.seller_reply)}<span class="small muted"> · ${esc(fmtDateTime(q.replied_at))}</span></div>` : '<div class="small muted">等待卖家回复</div>'}
                </div>`).join('')}
            </div>
          </div>` : ''}
        </div>

        <aside class="detail-side">
          <div class="panel seller-card">
            <div class="panel-head"><h3>${icon('users', 17)} 卖家信息</h3>${l.seller.is_vip ? '<span class="badge badge-accent">VIP</span>' : ''}</div>
            <div class="panel-body">
              <div class="seller-name">${esc(l.seller.name)}</div>
              <div class="small muted">${esc(l.seller.city || '城市未填')} · 会员 / 卖家信用</div>
              ${credit ? `
              <div class="credit-mini">
                <div class="score-ring" style="--score-deg:${esc(Math.round((credit.score / 100) * 360))}deg">
                  <div class="score-ring-inner"><strong>${esc(credit.score)}</strong><span>信用分</span></div>
                </div>
                <div>
                  <div class="credit-grade">${esc(credit.grade)} 级 · ${esc(credit.grade_label)}</div>
                  <div class="small muted">信用自检对象是“人和信息”，不是货</div>
                </div>
              </div>
              <div class="indicator-grid">
                <div><span>已核实违规</span><strong>${esc(credit.violations_count)} 次</strong></div>
                <div><span>被拦截次数</span><strong>${esc(credit.blocked_count)} 次</strong></div>
                <div><span>平均响应时长</span><strong>${esc(hoursText(credit.response_hours))}</strong></div>
              </div>` : '<div class="small muted">暂无信用数据</div>'}
              <p class="small muted" style="margin-top:10px">信用分不代表货物质量；平台不因视频、编号、质保书照片而加分。</p>
            </div>
          </div>
          <div class="panel">
            <div class="panel-head"><h3>联系与安全提示</h3></div>
            <div class="panel-body">
              <div class="small" style="line-height:1.9;color:var(--ink-2)">
                <div>${icon('alert', 15)} 平台不设资金池、不担保交易、不代收代付；请勿向陌生账号提前支付“保证金”“定金”。</div>
                <div style="margin-top:8px">${icon('pin', 15)} 建议先现场看货、核对规格数量与锈蚀范围，再自行决定是否继续联系与成交。</div>
                <div style="margin-top:8px">${icon('shield', 15)} 发现描述与实物不符、伪造资料或来源不明，请使用“举报”或“标记信息存疑”。</div>
              </div>
            </div>
          </div>
          <div class="panel">
            <div class="panel-head"><h3>发布 / 上架信息</h3></div>
            <div class="panel-body">
              <div class="kv-list">
                <div class="kv-row"><span class="kv-label">发布时间</span><span class="kv-value">${esc(fmtDateTime(l.published_at))}</span></div>
                <div class="kv-row"><span class="kv-label">最近更新</span><span class="kv-value">${esc(fmtDateTime(l.updated_at || l.published_at))}</span></div>
                <div class="kv-row"><span class="kv-label">有效期至</span><span class="kv-value">${esc(fmtDate(l.expires_at))}</span></div>
              </div>
            </div>
          </div>
          <div class="panel">
            <div class="panel-head"><h3>规则与帮助</h3></div>
            <div class="panel-body">
              <div class="inline-actions">
                <a class="btn btn-outline btn-sm" href="#/help">急售区规则与风险提示</a>
                <a class="btn btn-outline btn-sm" href="#/seller">卖家中心</a>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>`;

  const ensureLogin = () => {
    if (state.user) return true;
    toast('请先登录后使用该功能', 'info');
    loginFor(raw);
    return false;
  };

  const favoriteBtn = $('#favorite-btn', el);
  if (favoriteBtn) favoriteBtn.addEventListener('click', async () => {
    if (!ensureLogin()) return;
    setButtonBusy(favoriteBtn, true, '处理中…');
    try {
      const res = await apiFetch(`/listings/${l.id}/favorite`, { method: 'POST', body: {} });
      toast(res.message || '操作成功', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(favoriteBtn, false); }
  });

  const contactBtn = $('#contact-seller-btn', el);
  if (contactBtn) contactBtn.addEventListener('click', async () => {
    if (!ensureLogin()) return;
    setButtonBusy(contactBtn, true, '获取中…');
    try {
      const c = await apiFetch(`/listings/${l.id}/contact`, { method: 'POST', body: {} });
      openModal({
        title: '卖家联系方式',
        size: 'modal-sm',
        content: `
          <div class="notice notice-info" style="margin-bottom:12px">平台只提供卖家自行填写的联系方式，不参与交易、不担保交易、不代收代付。请先自行核验对方身份与货源。</div>
          <div class="kv-list">
            <div class="kv-row"><span class="kv-label">卖家</span><span class="kv-value">${esc(c.seller_name)}（${esc(c.seller_city || '城市未填')}）</span></div>
            <div class="kv-row"><span class="kv-label">联系电话</span><span class="kv-value"><strong>${esc(c.contact_phone)}</strong></span></div>
            <div class="kv-row"><span class="kv-label">微信</span><span class="kv-value">${esc(c.contact_wechat || '卖家未填写')}</span></div>
          </div>
          <p class="small muted" style="margin-top:12px">${esc(c.note || '')}</p>`,
        foot: '<button type="button" class="btn btn-primary" data-modal-close>知道了</button>'
      });
    } catch (err) { handleError(err); }
    finally { setButtonBusy(contactBtn, false); }
  });

  const inquiryBtn = $('#inquiry-btn', el);
  if (inquiryBtn) inquiryBtn.addEventListener('click', () => {
    if (!ensureLogin()) return;
    openModal({
      title: '留言 / 意向表达',
      content: `
        <form id="inquiry-form">
          <div class="notice notice-neutral" style="margin-bottom:12px">留言会发送给卖家，卖家回复后显示在本页“我的留言”中。平台不参与议价与成交。</div>
          <div class="form-grid">
            <div class="field">
              <label for="inquiry-kind">类型</label>
              <select id="inquiry-kind">
                <option value="message">留言咨询</option>
                <option value="intent">意向表达</option>
              </select>
            </div>
            <div class="field" id="intent-qty-field" hidden><label for="inquiry-qty">意向数量（吨）</label><input id="inquiry-qty" type="number" step="any" min="0.0001" placeholder="可不填"></div>
            <div class="field" id="intent-price-field" hidden><label for="inquiry-price">意向价格（元/吨）</label><input id="inquiry-price" type="number" step="any" min="0.0001" placeholder="可不填"></div>
            <div class="field full">
              <label for="inquiry-message">留言内容<span class="req">*</span></label>
              <textarea id="inquiry-message" rows="3" maxlength="500" placeholder="例如：用于临时围挡，想先看货，能否预约周六？"></textarea>
            </div>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-outline" data-modal-close>取消</button>
            <button type="submit" class="btn btn-primary" id="inquiry-submit">发送给卖家</button>
          </div>
        </form>`,
      onMount({ layer, close }) {
        const kind = $('#inquiry-kind', layer);
        const toggle = () => {
          const intent = kind.value === 'intent';
          $('#intent-qty-field', layer).hidden = !intent;
          $('#intent-price-field', layer).hidden = !intent;
        };
        kind.addEventListener('change', toggle); toggle();
        $('#inquiry-form', layer).addEventListener('submit', async (e) => {
          e.preventDefault();
          const message = $('#inquiry-message', layer).value.trim();
          if (message.length < 2) { toast('请填写留言内容', 'warn'); return; }
          const body = { kind: kind.value, message };
          if (kind.value === 'intent') {
            const q = $('#inquiry-qty', layer).value;
            const p = $('#inquiry-price', layer).value;
            if (q) body.intent_quantity = Number(q);
            if (p) body.intent_price = Number(p);
          }
          const submit = $('#inquiry-submit', layer);
          setButtonBusy(submit, true, '发送中…');
          try {
            const res = await apiFetch(`/listings/${l.id}/inquiries`, { method: 'POST', body });
            toast(res.message || '已发送给卖家', 'success');
            close();
            refreshView();
          } catch (err) { handleError(err); setButtonBusy(submit, false); }
        });
      }
    });
  });

  const reportBtn = $('#report-btn', el);
  if (reportBtn) reportBtn.addEventListener('click', () => {
    if (!ensureLogin()) return;
    openModal({
      title: '举报该货源',
      content: `
        <form id="report-form">
          <div class="notice notice-warn" style="margin-bottom:12px">平台只做形式核查与信用留痕，不担保真实性。请提供可核验的事实；举报记录会进入运营核验队列，核验成立后货源下架并记入卖家信用档案。</div>
          <div class="form-grid">
            <div class="field full">
              <label for="report-reason">举报原因<span class="req">*</span></label>
              <select id="report-reason">
                <option value="描述与实物不符">描述与实物不符</option>
                <option value="疑似伪造资料 / 编号 / 官方截图">疑似伪造资料 / 编号 / 官方截图</option>
                <option value="图片或视频疑似盗用 / 重复">图片或视频疑似盗用 / 重复</option>
                <option value="来源不明或无法说明来源">来源不明或无法说明来源</option>
                <option value="疑似异常低价引流 / 价格欺诈">疑似异常低价引流 / 价格欺诈</option>
                <option value="其他">其他</option>
              </select>
            </div>
            <div class="field full">
              <label for="report-detail">补充说明</label>
              <textarea id="report-detail" rows="3" maxlength="500" placeholder="请描述具体问题、时间、与卖家沟通情况等"></textarea>
            </div>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-outline" data-modal-close>取消</button>
            <button type="submit" class="btn btn-primary" id="report-submit">提交举报</button>
          </div>
        </form>`,
      onMount({ layer, close }) {
        $('#report-form', layer).addEventListener('submit', async (e) => {
          e.preventDefault();
          const reason = $('#report-reason', layer).value;
          const detail = $('#report-detail', layer).value.trim();
          const submit = $('#report-submit', layer);
          setButtonBusy(submit, true, '提交中…');
          try {
            const res = await apiFetch(`/listings/${l.id}/report`, { method: 'POST', body: { kind: 'report', reason, detail } });
            toast(res.message || '举报已提交', 'success');
            close();
          } catch (err) { handleError(err); setButtonBusy(submit, false); }
        });
      }
    });
  });

  const doubtBtn = $('#doubt-btn', el);
  if (doubtBtn) doubtBtn.addEventListener('click', async () => {
    if (!ensureLogin()) return;
    setButtonBusy(doubtBtn, true, '标记中…');
    try {
      const res = await apiFetch(`/listings/${l.id}/report`, { method: 'POST', body: { kind: 'doubt', reason: '', detail: '' } });
      toast(res.message || '已标记信息存疑', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(doubtBtn, false); }
  });

  return { el, title: `${l.category} ${l.spec} · 寻建` };
}
