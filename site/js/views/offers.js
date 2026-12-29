import { state } from '../store.js';
import { apiFetch } from '../api.js';
import {
  esc, fmtNum, fmtDate, fmtDateTime, icon, $, $$, qsString, pager, emptyState,
  riskBadge, sourceTypeLabel, sourceTypeBadge, qualityBadge, qualityLabel, statusBadge,
  toast, handleError, refreshView, confirmDialog, notice, badge
} from '../ui.js';

function dictValue(key, fallback) {
  return (state.bootstrap && state.bootstrap.dictionaries && state.bootstrap.dictionaries[key]) || fallback;
}

function placeholder(material) {
  return `<div class="offer-placeholder">${esc(String(material || '寻建货源').slice(0, 8))}<small>XUNJIAN · 已核验货源</small></div>`;
}

export async function offerListView({ query }) {
  const params = {
    q: query.get('q') || '',
    city: query.get('city') || '',
    source_type: query.get('source_type') || '',
    quality_grade: query.get('quality_grade') || '',
    sort: query.get('sort') || 'newest',
    page: query.get('page') || '1',
    pageSize: '12'
  };
  const data = await apiFetch(`/offers${qsString(params)}`);
  const el = document.createElement('div');
  el.className = 'page';
  const sourceTypes = dictValue('source_types', [
    { value: 'normal', label: '常规货源' }, { value: 'urgent', label: '急售货' }, { value: 'economy', label: '经济型' }
  ]);
  const grades = dictValue('quality_grades', [
    { value: 'A', label: 'A 级' }, { value: 'B', label: 'B 级' }, { value: 'C', label: 'C 级' }
  ]);
  const filters = {
    q: params.q, city: params.city, source_type: params.source_type, quality_grade: params.quality_grade, sort: params.sort
  };
  const hrefFor = (page) => `#/offers${qsString({ ...filters, page: page > 1 ? page : '' })}`;

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/">首页</a><span>/</span><span>货源大厅</span></div>
      <div class="page-head">
        <div>
          <h1 class="page-title">货源大厅</h1>
          <p class="page-sub">展示已通过平台人工核验的常规货源、急售货与经济型货源。质量等级、急售原因、批次与使用限制由供应商申报，图片与检测说明为人工图文核对材料，不代表平台质量担保。</p>
        </div>
        <div class="page-head-actions">
          <a class="btn btn-outline" href="#/matching">${icon('sparkles', 16)} 智能匹配</a>
          <a class="btn btn-primary" href="#/enterprise?tab=offers">${icon('plus', 16)} 维护本企业货源</a>
        </div>
      </div>

      <div class="filter-card">
        <form class="filter-form" id="offer-filter-form">
          <div class="field">
            <label for="of-q">关键词</label>
            <input id="of-q" name="q" type="search" maxlength="60" value="${esc(filters.q)}" placeholder="材料、规格、供应商、仓库">
          </div>
          <div class="field">
            <label for="of-city">城市</label>
            <input id="of-city" name="city" type="text" maxlength="30" value="${esc(filters.city)}" placeholder="例如：杭州">
          </div>
          <div class="field">
            <label for="of-source">货源类型</label>
            <select id="of-source" name="source_type">
              <option value="">全部类型</option>
              ${sourceTypes.map((s) => `<option value="${esc(s.value)}" ${filters.source_type === s.value ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="of-quality">质量等级</label>
            <select id="of-quality" name="quality_grade">
              <option value="">全部等级</option>
              ${grades.map((g) => `<option value="${esc(g.value)}" ${filters.quality_grade === g.value ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="of-sort">排序</label>
            <select id="of-sort" name="sort">
              <option value="newest" ${filters.sort === 'newest' ? 'selected' : ''}>最新上线</option>
              <option value="price_asc" ${filters.sort === 'price_asc' ? 'selected' : ''}>价格从低到高</option>
              <option value="price_desc" ${filters.sort === 'price_desc' ? 'selected' : ''}>价格从高到低</option>
            </select>
          </div>
          <div class="filter-actions">
            <button class="btn btn-dark" type="submit">筛选</button>
            <a class="btn btn-outline" href="#/offers">重置</a>
          </div>
        </form>
      </div>

      <div class="results-meta">
        <span>共找到 <strong>${esc(fmtNum(data.total, 0))}</strong> 条已上线货源</span>
        <span>第 ${esc(data.page)} / ${esc(data.pages)} 页</span>
      </div>

      ${data.items.length ? `
      <div class="cards-grid">
        ${data.items.map((o) => {
          const img = (o.images || [])[0];
          return `
          <article class="card offer-card hover-lift">
            <div class="offer-media">
              ${img ? `<img src="/uploads/${esc(img)}" alt="${esc(o.material)} 实物图片" loading="lazy">` : placeholder(o.material)}
              <div class="offer-media-badges">
                ${badge('已核验', 'badge-green')}
                ${sourceTypeBadge(o.source_type)}
                ${qualityBadge(o.quality_grade)}
              </div>
            </div>
            <div class="offer-body">
              <a class="offer-material" href="#/offers/${o.id}">${esc(o.material)}</a>
              <div class="offer-spec">${esc(o.spec || '规格待确认')}</div>
              <div class="offer-price-row"><span class="offer-price">¥${esc(fmtNum(o.price))}</span><span class="offer-price-unit">/${esc(o.unit)}</span></div>
              <div class="offer-supplier">${esc(o.supplier_name)} <span class="muted">· ${esc(o.supplier_city || '城市未填')}</span></div>
              <div class="offer-meta">
                <span>月供 ${esc(fmtNum(o.monthly_qty))} ${esc(o.unit)}</span>
                <span>交期 ${esc(o.lead_days)} 天</span>
                <span>${esc(o.enterprise_name)}</span>
              </div>
              ${o.price_warning ? `<div class="offer-warning">${icon('alert', 13)} ${esc(o.price_warning)}</div>` : ''}
            </div>
            <div class="offer-foot">
              <span class="small muted">${o.source_type === 'urgent' ? '急售 · 需核对使用限制' : o.source_type === 'economy' ? '经济型 · 高安全项目禁用' : '常规货源'}</span>
              <a class="btn btn-ghost btn-sm" href="#/offers/${o.id}">查看详情 ${icon('arrowRight', 14)}</a>
            </div>
          </article>`;
        }).join('')}
      </div>
      ${pager({ page: data.page, pages: data.pages, makeHref: hrefFor })}` : emptyState({
        iconName: 'truck',
        title: '暂时没有符合条件的已核验货源',
        text: '调整筛选条件，或由企业负责人在企业中心新增货源并等待平台核验。',
        action: '<a class="btn btn-primary" href="#/enterprise?tab=offers">去企业中心维护货源</a>'
      })}
    </div>`;

  const form = $('#offer-filter-form', el);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const next = {
      q: fd.get('q') || '', city: fd.get('city') || '', source_type: fd.get('source_type') || '',
      quality_grade: fd.get('quality_grade') || '', sort: fd.get('sort') || 'newest'
    };
    location.hash = `#/offers${qsString(next)}`;
  });

  return { el, title: '货源大厅 · 寻建' };
}

export async function offerDetailView({ params }) {
  const o = await apiFetch(`/offers/${params.id}`);
  const el = document.createElement('div');
  el.className = 'page';
  const images = o.images || [];
  const status = o.status || 'active';

  const urgentHtml = o.source_type === 'urgent' ? `
    <div class="urgent-box">
      <h4>${icon('alert', 14)} 急售信息（供应商申报，平台人工图文核对）</h4>
      <div class="kv-list">
        <div class="kv-row"><span class="kv-label">急售原因</span><span class="kv-value">${esc(o.urgent_reason || '—')}</span></div>
        <div class="kv-row"><span class="kv-label">批次</span><span class="kv-value">${esc(o.batch || '—')}</span></div>
        <div class="kv-row"><span class="kv-label">仓库</span><span class="kv-value">${esc(o.warehouse || '—')}</span></div>
        <div class="kv-row"><span class="kv-label">生产日期</span><span class="kv-value">${esc(o.production_date || '—')}</span></div>
        <div class="kv-row"><span class="kv-label">使用限制</span><span class="kv-value">${esc(o.usage_limit || '—')}</span></div>
        <div class="kv-row"><span class="kv-label">检测说明</span><span class="kv-value">${esc(o.inspection_note || '—')}</span></div>
      </div>
    </div>` : '';

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/offers">货源大厅</a><span>/</span><span>货源详情</span></div>
      ${o.canManage && status !== 'active' ? notice(status === 'rejected' ? 'danger' : 'warn', `<strong>当前状态：${esc(status === 'pending_review' ? '待核验' : status === 'rejected' ? '已驳回' : '已下线')}</strong>${o.reject_reason ? ` · ${esc(o.reject_reason)}` : ''}${status === 'pending_review' ? ' · 通过人工核验后才会进入货源大厅与智能匹配' : ''}`) : ''}
      <div class="offer-detail-grid">
        <div class="detail-main">
          <div class="hero-card">
            <div class="tags">
              ${status === 'active' ? badge('已核验', 'badge-green') : statusBadge(status, 'offer')}
              ${sourceTypeBadge(o.source_type)}
              ${qualityBadge(o.quality_grade)}
              ${badge(o.supplier_city || '城市未填', 'badge-outline')}
            </div>
            <h1>${esc(o.material)} <span style="font-size:.62em;color:var(--muted);font-weight:600">${esc(o.spec || '')}</span></h1>
            <div class="meta-grid">
              <div class="meta-box"><span>报价</span><strong>¥${esc(fmtNum(o.price))} / ${esc(o.unit)}</strong></div>
              <div class="meta-box"><span>月供数量</span><strong>${esc(fmtNum(o.monthly_qty))} ${esc(o.unit)}</strong></div>
              <div class="meta-box"><span>交期</span><strong>${esc(o.lead_days)} 天</strong></div>
              <div class="meta-box"><span>质量等级</span><strong>${esc(qualityLabel(o.quality_grade))}</strong></div>
              <div class="meta-box"><span>货源类型</span><strong>${esc(sourceTypeLabel(o.source_type))}</strong></div>
              <div class="meta-box"><span>上架时间</span><strong>${esc(fmtDate(o.created_at))}</strong></div>
            </div>
            <div class="inline-actions" style="margin-top:16px">
              ${o.canManage ? `<a class="btn btn-outline btn-sm" href="#/enterprise?tab=offers&edit=${o.id}">${icon('edit', 15)} 维护货源</a>` : ''}
              ${o.canManage && ['active', 'pending_review'].includes(status) ? `<button class="btn btn-outline btn-sm" type="button" id="offline-offer-btn">下线货源</button>` : ''}
              ${o.canManage && ['offline', 'rejected'].includes(status) ? `<button class="btn btn-primary btn-sm" type="button" id="resubmit-offer-btn">重新提交核验</button>` : ''}
              ${o.canManage ? `<span class="small muted">${o.cost !== undefined && o.cost !== null ? `申报成本：¥${esc(fmtNum(o.cost))}/${esc(o.unit)}（仅本企业与管理员可见）` : '未填写申报成本'}</span>` : ''}
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>${icon('image', 17)} 实物图片与说明</h3><span class="small muted">图片为人工图文核对材料</span></div>
            <div class="panel-body">
              <div class="gallery">
                ${images.length ? images.map((id) => `<a class="gallery-item" href="/uploads/${esc(id)}" target="_blank" rel="noopener"><img src="/uploads/${esc(id)}" alt="${esc(o.material)} 实物图片" loading="lazy"></a>`).join('') : `<div class="gallery-empty">${esc(o.material)}</div>`}
              </div>
              ${o.note ? `<p style="color:var(--ink-2);font-size:14px;line-height:1.85;margin-top:14px;white-space:pre-wrap">${esc(o.note)}</p>` : ''}
              ${urgentHtml}
              ${o.price_warning ? notice('warn', `<strong>价格提示：</strong>${esc(o.price_warning)}。该提示只基于平台内同品类数据或供应商申报成本，不构成市场价格结论。`) : ''}
              ${o.price_reference ? `<p class="small muted" style="margin-top:10px">参考中位价：¥${esc(fmtNum(o.price_reference.value))}（同品类正常货源 ${esc(o.price_reference.sample)} 条）；当前报价 ¥${esc(fmtNum(o.price))}。</p>` : ''}
              <p class="small muted" style="margin-top:12px">急售标签不等于质量保证。平台尚未做现场抽检、第三方检测接入或自动 AI 识图；已核验仅表示供应商资料、货源信息与图文材料经过人工核对。</p>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>${icon('truck', 17)} 供应商信息</h3></div>
            <div class="panel-body">
              <div class="kv-list">
                <div class="kv-row"><span class="kv-label">供应商</span><span class="kv-value">${esc(o.supplier ? o.supplier.name : o.supplier_name)}</span></div>
                <div class="kv-row"><span class="kv-label">所在城市</span><span class="kv-value">${esc(o.supplier ? o.supplier.city : o.supplier_city || '—')}</span></div>
                <div class="kv-row"><span class="kv-label">供应能力</span><span class="kv-value">${esc(o.supplier ? o.supplier.capacity || '—' : '—')}</span></div>
                <div class="kv-row"><span class="kv-label">资质认证</span><span class="kv-value">${(o.supplier && o.supplier.certifications && o.supplier.certifications.length) ? o.supplier.certifications.map((c) => `<span class="tag">${esc(c)}</span>`).join(' ') : '—'}</span></div>
                ${o.supplier && o.supplier.description ? `<div class="kv-row"><span class="kv-label">供应说明</span><span class="kv-value">${esc(o.supplier.description)}</span></div>` : ''}
                ${o.supplier && o.supplier.contact_phone ? `<div class="kv-row"><span class="kv-label">联系人</span><span class="kv-value">${esc(o.supplier.contact_name || '—')} · ${esc(o.supplier.contact_phone)}</span></div>` : ''}
              </div>
            </div>
          </div>
        </div>

        <aside class="detail-side">
          <div class="panel">
            <div class="panel-head"><h3>${icon('shield', 17)} 企业信用档案</h3></div>
            <div class="panel-body">
              <div class="credit-score-box">
                <div class="score-ring" style="--score-deg:${esc(Math.round((o.enterprise.credit.score / 100) * 360))}deg">
                  <div class="score-ring-inner"><strong>${esc(o.enterprise.credit.score)}</strong><span>信用分</span></div>
                </div>
                <div>
                  <div style="font-weight:800;font-size:16px;color:var(--ink)">${esc(o.enterprise.name)}</div>
                  <div class="small muted" style="margin-top:4px">平台测算等级：<strong>${esc(o.enterprise.credit.grade)}</strong></div>
                  <div class="small muted">已核验供应商 ${esc(o.enterprise.verified.suppliers)} 家 · 货源 ${esc(o.enterprise.verified.offers)} 条</div>
                </div>
              </div>
              <div class="chips" style="margin-top:12px">
                <span class="tag">荣誉 ${esc(o.enterprise.credit.counts.honor)}</span>
                <span class="tag">违规 ${esc(o.enterprise.credit.counts.violation)}</span>
                <span class="tag">风险名单 ${esc(o.enterprise.credit.counts.blacklist)}</span>
              </div>
              <a class="btn btn-outline btn-sm btn-block" style="margin-top:14px" href="#/credit/${o.enterprise.id}">查看完整信用档案</a>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>如何对接</h3></div>
            <div class="panel-body">
              <div class="research-note">
                项目发布方在项目详情中查看本企业提交的报价并锁定供货意向。平台不提供在线支付、资金托管、履约担保或供应链金融；报价与锁定均不代表成交，交易与履约由双方线下自主完成。
              </div>
              <div class="inline-actions" style="margin-top:12px">
                <a class="btn btn-primary btn-sm" href="#/projects">找项目报价</a>
                <a class="btn btn-outline btn-sm" href="#/matching">智能匹配</a>
              </div>
            </div>
          </div>

          <div class="panel">
            <div class="panel-head"><h3>记录时间</h3></div>
            <div class="panel-body">
              <div class="kv-list">
                <div class="kv-row"><span class="kv-label">创建时间</span><span class="kv-value">${esc(fmtDateTime(o.created_at))}</span></div>
                <div class="kv-row"><span class="kv-label">最近更新</span><span class="kv-value">${esc(fmtDateTime(o.updated_at || o.created_at))}</span></div>
                <div class="kv-row"><span class="kv-label">当前状态</span><span class="kv-value">${esc(status === 'active' ? '已上线' : status === 'pending_review' ? '待核验' : status === 'rejected' ? '已驳回' : '已下线')}</span></div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>`;

  const offlineBtn = $('#offline-offer-btn', el);
  if (offlineBtn) {
    offlineBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '下线货源', message: '下线后该货源不再展示与参与匹配，已有报价对应的报价也会失效，无法继续锁定。确定下线吗？',
        confirmText: '下线货源', danger: true
      });
      if (!ok) return;
      try {
        await apiFetch(`/offers/${o.id}/offline`, { method: 'POST', body: {} });
        toast('货源已下线', 'success');
        refreshView();
      } catch (err) { handleError(err); }
    });
  }
  const resubmitBtn = $('#resubmit-offer-btn', el);
  if (resubmitBtn) {
    resubmitBtn.addEventListener('click', async () => {
      try {
        await apiFetch(`/offers/${o.id}/resubmit`, { method: 'POST', body: {} });
        toast('货源已重新提交核验', 'success');
        refreshView();
      } catch (err) { handleError(err); }
    });
  }

  return { el, title: `${o.material} ${o.spec || ''} · 寻建` };
}
