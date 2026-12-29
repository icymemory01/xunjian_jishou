import { state } from '../store.js';
import { apiFetch } from '../api.js';
import {
  esc, fmtNum, fmtDate, fmtDateTime, icon, $, $$, qsString, pager, emptyState, progressBar,
  riskBadge, statusBadge, sourceTypeLabel, sourceTypeBadge, qualityBadge, qualityLabel,
  toast, handleError, refreshView, confirmDialog, openModal, setButtonBusy, notice, badge
} from '../ui.js';

function dictStages() {
  return (state.bootstrap && state.bootstrap.dictionaries && state.bootstrap.dictionaries.stages)
    || ['前期规划', '设计阶段', '基础施工', '主体施工', '装饰装修', '设备安装', '竣工交付'];
}

function dictRisks() {
  return (state.bootstrap && state.bootstrap.dictionaries && state.bootstrap.dictionaries.risk_levels)
    || [
      { value: 'small', label: '自建 / 小型工程' },
      { value: 'general', label: '一般房建 / 市政工程' },
      { value: 'high', label: '桥梁 / 隧道 / 主体结构' }
    ];
}

export async function projectListView({ query }) {
  const params = {
    q: query.get('q') || '',
    city: query.get('city') || '',
    stage: query.get('stage') || '',
    risk_level: query.get('risk_level') || '',
    sort: query.get('sort') || 'newest',
    page: query.get('page') || '1',
    pageSize: '12'
  };
  const data = await apiFetch(`/projects${qsString(params)}`);
  const el = document.createElement('div');
  el.className = 'page';
  const stages = dictStages();
  const risks = dictRisks();
  const filters = {
    q: params.q, city: params.city, stage: params.stage, risk_level: params.risk_level, sort: params.sort
  };
  const hrefFor = (page) => `#/projects${qsString({ ...filters, page: page > 1 ? page : '' })}`;

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/">首页</a><span>/</span><span>项目大厅</span></div>
      <div class="page-head">
        <div>
          <h1 class="page-title">项目大厅</h1>
          <p class="page-sub">已通过平台人工核验的项目需求。材料清单与进度条写明已锁定与缺口；报价、锁定均为对接记录，不代表成交。</p>
        </div>
        <div class="page-head-actions">
          <a class="btn btn-outline" href="#/matching">${icon('sparkles', 16)} 智能匹配</a>
          <a class="btn btn-primary" href="#/projects/new">${icon('plus', 16)} 发布项目需求</a>
        </div>
      </div>

      <div class="filter-card">
        <form class="filter-form" id="project-filter-form">
          <div class="field">
            <label for="pf-q">关键词</label>
            <input id="pf-q" name="q" type="search" maxlength="60" value="${esc(filters.q)}" placeholder="项目名称、材料、城市">
          </div>
          <div class="field">
            <label for="pf-city">城市</label>
            <input id="pf-city" name="city" type="text" maxlength="30" value="${esc(filters.city)}" placeholder="例如：杭州">
          </div>
          <div class="field">
            <label for="pf-stage">项目阶段</label>
            <select id="pf-stage" name="stage">
              <option value="">全部阶段</option>
              ${stages.map((s) => `<option value="${esc(s)}" ${filters.stage === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="pf-risk">工程风险等级</label>
            <select id="pf-risk" name="risk_level">
              <option value="">全部等级</option>
              ${risks.map((r) => `<option value="${esc(r.value)}" ${filters.risk_level === r.value ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="pf-sort">排序</label>
            <select id="pf-sort" name="sort">
              <option value="newest" ${filters.sort === 'newest' ? 'selected' : ''}>最新发布</option>
              <option value="deadline" ${filters.sort === 'deadline' ? 'selected' : ''}>截止日期优先</option>
            </select>
          </div>
          <div class="filter-actions">
            <button class="btn btn-dark" type="submit">筛选</button>
            <a class="btn btn-outline" href="#/projects">重置</a>
          </div>
        </form>
      </div>

      <div class="results-meta">
        <span>共找到 <strong>${esc(fmtNum(data.total, 0))}</strong> 个已上线项目</span>
        <span>第 ${esc(data.page)} / ${esc(data.pages)} 页</span>
      </div>

      ${data.items.length ? `
      <div class="cards-grid">
        ${data.items.map((p) => `
          <article class="card project-card hover-lift risk-${esc(p.risk_level)}">
            <div class="project-top">
              <div class="badges">
                ${riskBadge(p.risk_level)}
                ${badge(p.stage || '阶段待定', 'badge-outline')}
              </div>
              <a class="project-title" href="#/projects/${p.id}">${esc(p.title)}</a>
              <div class="project-meta">
                <span>${icon('pin', 14)} ${esc(p.city || '城市待定')}</span>
                <span>${icon('clock', 14)} 截止 ${esc(fmtDate(p.deadline))}</span>
              </div>
              <div class="project-owner">发布方：${esc(p.owner_name || '—')}</div>
              <div class="project-materials">
                ${(p.materials || []).slice(0, 3).map((m) => `<span class="material-chip"><b>${esc(m.name)}</b> ${esc(fmtNum(m.quantity))}${esc(m.unit)}</span>`).join('')}
                ${(p.materials || []).length > 3 ? `<span class="tag">+${p.materials.length - 3} 项</span>` : ''}
              </div>
              <div class="project-progress">
                <div class="progress-row"><span>材料锁定进度</span><strong>${esc(p.progress)}%</strong></div>
                ${progressBar(p.progress)}
              </div>
            </div>
            <div class="project-foot">
              <span class="budget">${esc(p.budget || '预算面议')}</span>
              <a class="btn btn-ghost btn-sm" href="#/projects/${p.id}">查看详情 ${icon('arrowRight', 14)}</a>
            </div>
          </article>`).join('')}
      </div>
      ${pager({ page: data.page, pages: data.pages, makeHref: hrefFor })}` : emptyState({
        iconName: 'building',
        title: '暂时没有符合条件的已上线项目',
        text: '可以调整筛选条件，或发布一条项目需求，等待平台人工核验后上线。',
        action: '<a class="btn btn-primary" href="#/projects/new">发布项目需求</a>'
      })}
    </div>`;

  const form = $('#project-filter-form', el);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const next = {
      q: fd.get('q') || '', city: fd.get('city') || '', stage: fd.get('stage') || '',
      risk_level: fd.get('risk_level') || '', sort: fd.get('sort') || 'newest'
    };
    location.hash = `#/projects${qsString(next)}`;
  });

  return { el, title: '项目大厅 · 寻建' };
}

function statusBanner(project) {
  if (project.status === 'pending_review') {
    return notice('warn', '<strong>待平台人工核验：</strong>项目上线前仅你和本企业负责人、平台管理员可见。核验通过后会进入项目大厅与智能匹配。');
  }
  if (project.status === 'rejected') {
    return notice('danger', `<strong>项目已被驳回：</strong>${esc(project.reject_reason || '请根据平台核验意见修改后重新提交')}`);
  }
  if (project.status === 'closed') {
    return notice('neutral', '<strong>项目已关闭：</strong>不再接受新的报价与锁定供货意向，历史记录保留。');
  }
  return '';
}

export async function projectDetailView({ params, query }) {
  const d = await apiFetch(`/projects/${params.id}`);
  const p = d.project;
  const perm = d.permissions;
  const el = document.createElement('div');
  el.className = 'page';
  const myQuoteByMaterial = new Map((d.myQuotes || []).map((q) => [q.material_id, q]));
  const quotesByMaterial = new Map();
  for (const q of d.quotes || []) {
    if (!quotesByMaterial.has(q.material_id)) quotesByMaterial.set(q.material_id, []);
    quotesByMaterial.get(q.material_id).push(q);
  }

  const materialHtml = (m) => {
    const myQuote = myQuoteByMaterial.get(m.id);
    const normalized = String(m.name || '').trim().toLowerCase();
    const offers = (d.myOffers || []).filter((o) => String(o.material || '').trim().toLowerCase() === normalized);
    let quoteForm = '';
    if (perm.canQuote) {
      if (!offers.length) {
        quoteForm = `<div class="quote-form"><div class="notice notice-neutral" style="margin:0">本企业暂时没有已上线、且材料品类为「${esc(m.name)}」的货源，无法提交报价。<a class="text-accent" href="#/enterprise?tab=offers">去企业中心维护货源</a></div></div>`;
      } else {
        const usable = offers.filter((o) => !(p.risk_level === 'high' && o.source_type !== 'normal'));
        if (!usable.length) {
          quoteForm = `<div class="quote-form"><div class="notice notice-warn" style="margin:0">本企业现有的「${esc(m.name)}」货源均为急售或经济型；高安全项目不能使用该类货源报价。</div></div>`;
        } else {
          const selectedOffer = usable.find((o) => myQuote && myQuote.offer_id === o.id) || usable[0];
          const priceValue = myQuote ? myQuote.price : selectedOffer.price;
          const deliveryValue = myQuote ? myQuote.delivery_days : selectedOffer.lead_days;
          const qtyValue = myQuote ? myQuote.quantity : Math.max(m.remaining_quantity > 0 ? m.remaining_quantity : m.quantity, 0.0001);
          quoteForm = `
            <details class="quote-form" ${myQuote ? 'open' : ''}>
              <summary>${myQuote ? `修改本企业报价（当前 ¥${esc(fmtNum(myQuote.price))}/${esc(m.unit)}）` : '用本企业已核验货源提交报价'}</summary>
              <form class="quote-submit-form" data-material-id="${m.id}">
                <div class="form-grid">
                  <div class="field full">
                    <label>选择本企业货源<span class="req">*</span></label>
                    <select name="offer_id" class="quote-offer-select">
                      ${offers.map((o) => {
                        const disabled = p.risk_level === 'high' && o.source_type !== 'normal';
                        const selected = selectedOffer.id === o.id && !disabled;
                        return `<option value="${o.id}" data-price="${esc(o.price)}" data-lead="${esc(o.lead_days)}" ${disabled ? 'disabled' : ''} ${selected ? 'selected' : ''}>${esc(o.supplier_name)} · ${esc(o.spec)} · ¥${esc(fmtNum(o.price))}/${esc(o.unit)} · ${esc(sourceTypeLabel(o.source_type))} · ${esc(qualityLabel(o.quality_grade))}${disabled ? '（高安全项目禁用）' : ''}</option>`;
                      }).join('')}
                    </select>
                    <span class="field-hint">高安全项目自动屏蔽急售与经济型货源；提交后由平台管理员和项目方查看。</span>
                  </div>
                  <div class="field">
                    <label>报价单价（元/${esc(m.unit)}）<span class="req">*</span></label>
                    <input name="price" type="number" step="0.01" min="0.0001" value="${esc(priceValue)}" required>
                  </div>
                  <div class="field">
                    <label>报价数量（${esc(m.unit)}）<span class="req">*</span></label>
                    <input name="quantity" type="number" step="0.0001" min="0.0001" value="${esc(qtyValue)}" required>
                  </div>
                  <div class="field">
                    <label>交期（天）</label>
                    <input name="delivery_days" type="number" step="1" min="0" max="365" value="${esc(deliveryValue)}">
                  </div>
                  <div class="field">
                    <label>报价说明</label>
                    <textarea name="note" rows="2" maxlength="500" placeholder="可写含税、运费、批次、交付范围等">${esc(myQuote ? myQuote.note : '')}</textarea>
                  </div>
                </div>
                <div class="form-actions" style="justify-content:flex-start;margin-top:12px">
                  <button class="btn btn-primary btn-sm" type="submit">${myQuote ? '更新报价' : '提交报价'}</button>
                  <span class="small muted">同一供应商对同一材料只保留一条有效报价</span>
                </div>
              </form>
            </details>`;
        }
      }
    }
    return `
      <div class="material-item" id="material-${m.id}">
        <div class="material-item-head">
          <div>
            <div class="material-item-name">${esc(m.name)}</div>
            <div class="material-item-spec">${esc(m.spec || '规格待确认')}</div>
          </div>
          <div class="chips">${m.locked_quantity > 0 ? badge(`已锁定 ${fmtNum(m.locked_quantity)} ${m.unit}`, 'badge-green') : badge('尚未锁定', 'badge-outline')}</div>
        </div>
        <div class="material-stats">
          <div class="material-stat"><span>需求数量</span><strong>${esc(fmtNum(m.quantity))} ${esc(m.unit)}</strong></div>
          <div class="material-stat"><span>已锁定</span><strong>${esc(fmtNum(m.locked_quantity))} ${esc(m.unit)}</strong></div>
          <div class="material-stat"><span>剩余缺口</span><strong>${esc(fmtNum(m.remaining_quantity))} ${esc(m.unit)}</strong></div>
          <div class="material-stat"><span>目标单价</span><strong>${m.target_price ? `¥${esc(fmtNum(m.target_price))}/${esc(m.unit)}` : '未填写'}</strong></div>
        </div>
        <div class="progress-row"><span>已锁定进度</span><strong>${esc(m.progress)}%</strong></div>
        ${progressBar(m.progress, true)}
        ${quoteForm}
      </div>`;
  };

  const quoteCard = (q, material) => {
    const offerInactive = q.offer_status !== 'active';
    const canLockThis = perm.canLock && !offerInactive && material.remaining_quantity > 0;
    return `
      <div class="quote-card">
        <div class="quote-head">
          <div>
            <div class="quote-supplier">${esc(q.supplier_name)}</div>
            <div class="quote-enterprise">${esc(q.enterprise_name)} · 信用 ${esc(q.enterprise_credit.grade)}（${esc(q.enterprise_credit.score)}）</div>
          </div>
          <div class="quote-price">¥${esc(fmtNum(q.price))}<small>/${esc(material.unit)}</small></div>
        </div>
        <div class="quote-meta">
          <span>报价数量：${esc(fmtNum(q.quantity))} ${esc(material.unit)}</span>
          <span>交期：${esc(q.delivery_days)} 天</span>
          <span>货源规格：${esc(q.offer_spec || '—')}</span>
          <span>更新：${esc(fmtDate(q.updated_at || q.created_at))}</span>
        </div>
        <div class="chips" style="margin-top:8px">
          ${sourceTypeBadge(q.source_type)}
          ${qualityBadge(q.quality_grade)}
          ${offerInactive ? badge('货源已下线/重新核验', 'badge-red') : ''}
        </div>
        ${q.note ? `<div class="quote-note">${esc(q.note)}</div>` : ''}
        <div class="quote-actions">
          <span class="small muted">锁定仅为供货意向记录，不构成合同、付款或履约担保</span>
          ${canLockThis ? `<button class="btn btn-primary btn-sm" type="button" data-lock-quote="${q.id}" data-material-id="${material.id}" data-remaining="${esc(material.remaining_quantity)}">锁定供货意向</button>` : ''}
          ${perm.canLock && !offerInactive && material.remaining_quantity <= 0 ? badge('该材料已全部锁定', 'badge-green') : ''}
        </div>
      </div>`;
  };

  const quoteGroupsHtml = (() => {
    if (!perm.canViewQuotes) return '';
    const totalQuotes = (d.quotes || []).length;
    if (!totalQuotes) {
      return emptyState({ iconName: 'file', title: '还没有收到报价', text: '供应商使用本企业已核验货源对材料提交报价后，会出现在这里。' });
    }
    return d.materials.filter((m) => (quotesByMaterial.get(m.id) || []).length).map((m) => `
      <div class="material-item">
        <div class="material-item-head">
          <div>
            <div class="material-item-name">${esc(m.name)}</div>
            <div class="material-item-spec">${esc(m.spec || '规格待确认')} · 需求 ${esc(fmtNum(m.quantity))} ${esc(m.unit)} · 剩余 ${esc(fmtNum(m.remaining_quantity))} ${esc(m.unit)}</div>
          </div>
        </div>
        <div class="quote-group" style="margin-top:12px">
          ${(quotesByMaterial.get(m.id) || []).map((q) => quoteCard(q, m)).join('')}
        </div>
      </div>`).join('');
  })();

  const locksHtml = (() => {
    if (!perm.canViewQuotes) return '';
    if (!d.locks || !d.locks.length) {
      return `<div class="empty" style="padding:18px"><p style="margin:0">暂无生效中的锁定供货意向。</p></div>`;
    }
    return d.locks.map((l) => `
      <div class="lock-item">
        <div class="list-main">
          <div class="list-title">${esc(l.material_name)} · ${esc(fmtNum(l.quantity))} ${esc(l.material_unit)}</div>
          <div class="list-sub">${esc(l.supplier_name)}（${esc(l.enterprise_name)}） · 报价 ¥${esc(fmtNum(l.quote_price))} · ${esc(fmtDate(l.created_at))}${l.note ? ` · ${esc(l.note)}` : ''}</div>
        </div>
        ${perm.canLock ? `<button class="btn btn-outline btn-sm" type="button" data-release-lock="${l.id}">释放锁定</button>` : ''}
      </div>`).join('');
  })();

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/projects">项目大厅</a><span>/</span><span>项目详情</span></div>
      ${statusBanner(p)}
      <div class="hero-card">
        <div class="tags">
          ${statusBadge(p.status, 'project')}
          ${riskBadge(p.risk_level)}
          ${badge(p.stage || '阶段待定', 'badge-outline')}
          ${p.enterprise_name ? badge(p.enterprise_name, 'badge-outline') : badge('个人发布', 'badge-outline')}
        </div>
        <h1>${esc(p.title)}</h1>
        ${p.description ? `<p class="desc">${esc(p.description)}</p>` : ''}
        <div class="meta-grid">
          <div class="meta-box"><span>项目城市</span><strong>${esc(p.city || '—')}</strong></div>
          <div class="meta-box"><span>预算</span><strong>${esc(p.budget || '面议')}</strong></div>
          <div class="meta-box"><span>截止日期</span><strong>${esc(fmtDate(p.deadline))}</strong></div>
          <div class="meta-box"><span>发布方</span><strong>${esc(p.owner_name || '—')}</strong></div>
          <div class="meta-box"><span>整体锁定进度</span><strong>${esc(p.progress)}%</strong></div>
          <div class="meta-box"><span>资质要求</span><strong>${esc(p.qualification_required || '未填写')}</strong></div>
        </div>
        <div class="inline-actions" style="margin-top:18px">
          ${perm.canMatch ? `<a class="btn btn-outline btn-sm" href="#/matching?projectId=${p.id}">${icon('sparkles', 15)} 智能匹配</a>` : ''}
          ${perm.canEdit ? `<a class="btn btn-outline btn-sm" href="#/projects/${p.id}/edit">${icon('edit', 15)} 编辑项目</a>` : ''}
          ${perm.canClose ? `<button class="btn btn-outline btn-sm" type="button" id="close-project-btn">关闭项目</button>` : ''}
          <a class="btn btn-ghost btn-sm" href="#/projects">返回项目大厅</a>
        </div>
      </div>

      <div class="detail-grid" style="margin-top:18px">
        <div class="detail-main">
          <div class="panel">
            <div class="panel-head">
              <h3>${icon('file', 17)} 材料清单与进度</h3>
              <span class="small muted">已锁定 ${esc(p.progress)}% · 共 ${esc(d.materials.length)} 项</span>
            </div>
            <div class="panel-body">
              <div class="material-list">${d.materials.map(materialHtml).join('')}</div>
            </div>
          </div>

          ${perm.canViewQuotes ? `
          <div class="panel">
            <div class="panel-head">
              <h3>${icon('users', 17)} 收到的报价</h3>
              <span class="small muted">仅项目发布方与管理员可见</span>
            </div>
            <div class="panel-body">${quoteGroupsHtml}</div>
          </div>
          <div class="panel">
            <div class="panel-head">
              <h3>${icon('lock', 17)} 锁定供货意向</h3>
              <span class="small muted">仅意向记录，不构成成交或担保</span>
            </div>
            <div class="panel-body tight">${locksHtml}</div>
          </div>` : ''}

          ${!perm.canViewQuotes && perm.canQuote ? notice('info', '你当前以供应商企业身份查看项目。可在材料下用本企业已核验货源提交报价；收到的其他供应商报价仅项目发布方与管理员可见。') : ''}
        </div>

        <aside class="detail-side">
          <div class="panel">
            <div class="panel-head"><h3>项目发布方</h3></div>
            <div class="panel-body">
              <div class="kv-list">
                <div class="kv-row"><span class="kv-label">发布主体</span><span class="kv-value">${esc(p.owner_name || '—')}</span></div>
                <div class="kv-row"><span class="kv-label">主体类型</span><span class="kv-value">${p.owner_type === 'enterprise' ? '已审核企业' : '个人发布'}</span></div>
                <div class="kv-row"><span class="kv-label">创建人</span><span class="kv-value">${esc(p.creator_name || '—')}</span></div>
                <div class="kv-row"><span class="kv-label">创建时间</span><span class="kv-value">${esc(fmtDateTime(p.created_at))}</span></div>
                <div class="kv-row"><span class="kv-label">最近更新</span><span class="kv-value">${esc(fmtDateTime(p.updated_at || p.created_at))}</span></div>
              </div>
              ${p.enterprise_id ? `<a class="btn btn-outline btn-sm btn-block" style="margin-top:14px" href="#/credit/${p.enterprise_id}">查看企业信用档案</a>` : ''}
            </div>
          </div>

          ${d.bid_file || p.parsed_summary ? `
          <div class="panel">
            <div class="panel-head"><h3>${icon('file', 17)} 标书与识别信息</h3></div>
            <div class="panel-body">
              ${d.bid_file ? `<div class="bid-box"><div><div class="file-name">${esc(d.bid_file.name)}</div><div class="small muted">${esc(fmtNum(d.bid_file.size / 1024, 1))} KB · 需要登录后查看</div></div><a class="btn btn-outline btn-sm" href="${esc(d.bid_file.url)}" target="_blank" rel="noopener">打开标书</a></div>` : ''}
              ${p.parsed_summary ? `<div class="parsed-summary"><strong>识别摘要（需人工核对）：</strong><br>${esc(p.parsed_summary)}</div>` : ''}
            </div>
          </div>` : ''}

          <div class="panel">
            <div class="panel-head"><h3>平台提示</h3></div>
            <div class="panel-body">
              <div class="research-note">
                项目信息由发布方提交并经平台人工核验。报价、锁定供货意向与信用记录均为信息展示，平台不设支付、资金池、履约担保或供应链金融，也不替双方作出质量或交易承诺。
              </div>
              <div class="inline-actions" style="margin-top:12px">
                <a class="btn btn-outline btn-sm" href="#/offers">浏览货源大厅</a>
                <a class="btn btn-outline btn-sm" href="#/announcements">商会公告</a>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>`;

  // 关闭项目
  const closeBtn = $('#close-project-btn', el);
  if (closeBtn) {
    closeBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '关闭项目', message: '关闭后不再接受新的报价与锁定供货意向，历史记录保留。确定关闭吗？',
        confirmText: '关闭项目', danger: true
      });
      if (!ok) return;
      try {
        await apiFetch(`/projects/${p.id}/close`, { method: 'POST', body: {} });
        toast('项目已关闭', 'success');
        refreshView();
      } catch (err) { handleError(err); }
    });
  }

  // 释放锁定
  el.querySelectorAll('[data-release-lock]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.releaseLock;
      const ok = await confirmDialog({
        title: '释放锁定', message: '释放后对应数量会回到材料缺口，可重新接收报价或锁定。确定释放吗？',
        confirmText: '释放锁定', danger: true
      });
      if (!ok) return;
      try {
        await apiFetch(`/locks/${id}/release`, { method: 'POST', body: {} });
        toast('已释放锁定数量', 'success');
        refreshView();
      } catch (err) { handleError(err); }
    });
  });

  // 锁定供货意向
  el.querySelectorAll('[data-lock-quote]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const quoteId = btn.dataset.lockQuote;
      const materialId = btn.dataset.materialId;
      const remaining = Number(btn.dataset.remaining || 0);
      const material = d.materials.find((m) => String(m.id) === String(materialId));
      const quote = (d.quotes || []).find((q) => String(q.id) === String(quoteId));
      if (!material || !quote) return;
      const defaultQty = Math.min(Number(quote.quantity || 0) || remaining, remaining);
      openModal({
        title: '锁定供货意向',
        content: `
          <div class="notice notice-info" style="margin-bottom:14px">锁定只是记录供货意向，不代表成交、付款、合同或履约担保；交易仍由双方线下自主完成。</div>
          <div class="kv-list" style="margin-bottom:14px">
            <div class="kv-row"><span class="kv-label">材料</span><span class="kv-value">${esc(material.name)} ${esc(material.spec || '')}</span></div>
            <div class="kv-row"><span class="kv-label">供应商</span><span class="kv-value">${esc(quote.supplier_name)}（${esc(quote.enterprise_name)}）</span></div>
            <div class="kv-row"><span class="kv-label">报价</span><span class="kv-value">¥${esc(fmtNum(quote.price))}/${esc(material.unit)}</span></div>
            <div class="kv-row"><span class="kv-label">剩余可锁定</span><span class="kv-value">${esc(fmtNum(remaining))} ${esc(material.unit)}</span></div>
          </div>
          <form id="lock-form">
            <div class="form-grid">
              <div class="field">
                <label for="lock-qty">锁定数量（${esc(material.unit)}）<span class="req">*</span></label>
                <input id="lock-qty" name="quantity" type="number" step="0.0001" min="0.0001" max="${esc(remaining)}" value="${esc(Math.max(defaultQty, 0.0001))}" required>
              </div>
              <div class="field">
                <label for="lock-note">说明</label>
                <input id="lock-note" name="note" type="text" maxlength="300" placeholder="例如：首批、分两批交付">
              </div>
            </div>
            <div class="form-actions">
              <button type="button" class="btn btn-outline" data-modal-close>取消</button>
              <button type="submit" class="btn btn-primary" id="lock-submit">确认锁定意向</button>
            </div>
          </form>`,
        onMount({ layer, close }) {
          const form = $('#lock-form', layer);
          const submit = $('#lock-submit', layer);
          form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const quantity = Number($('#lock-qty', layer).value);
            const note = $('#lock-note', layer).value.trim();
            if (!Number.isFinite(quantity) || quantity <= 0) { toast('请输入正确的锁定数量', 'warn'); return; }
            if (quantity > remaining + 1e-9) { toast(`锁定数量不能超过剩余可锁定数量 ${fmtNum(remaining)} ${material.unit}`, 'warn'); return; }
            setButtonBusy(submit, true, '提交中…');
            try {
              await apiFetch(`/projects/${p.id}/locks`, { method: 'POST', body: { material_id: material.id, quote_id: quote.id, quantity, note } });
              toast('已记录锁定供货意向', 'success');
              close();
              refreshView();
            } catch (err) {
              handleError(err);
              setButtonBusy(submit, false);
            }
          });
        }
      });
    });
  });

  // 提交 / 更新报价
  el.querySelectorAll('.quote-submit-form').forEach((form) => {
    const select = form.querySelector('.quote-offer-select');
    if (select) {
      select.addEventListener('change', () => {
        const opt = select.selectedOptions[0];
        if (!opt) return;
        if (opt.dataset.price) form.querySelector('input[name="price"]').value = opt.dataset.price;
        if (opt.dataset.lead !== undefined) form.querySelector('input[name="delivery_days"]').value = opt.dataset.lead;
      });
    }
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const materialId = Number(form.dataset.materialId);
      const fd = new FormData(form);
      const body = {
        material_id: materialId,
        offer_id: Number(fd.get('offer_id')),
        price: Number(fd.get('price')),
        quantity: Number(fd.get('quantity')),
        delivery_days: Number(fd.get('delivery_days') || 0),
        note: String(fd.get('note') || '').trim()
      };
      if (!body.offer_id) { toast('请选择本企业已核验货源', 'warn'); return; }
      if (!Number.isFinite(body.price) || body.price <= 0) { toast('请输入正确的报价单价', 'warn'); return; }
      if (!Number.isFinite(body.quantity) || body.quantity <= 0) { toast('请输入正确的报价数量', 'warn'); return; }
      const btn = form.querySelector('button[type="submit"]');
      setButtonBusy(btn, true, '提交中…');
      try {
        await apiFetch(`/projects/${p.id}/quotes`, { method: 'POST', body });
        toast('报价已提交', 'success');
        refreshView();
      } catch (err) {
        handleError(err);
        setButtonBusy(btn, false);
      }
    });
  });

  const targetMaterial = query && query.get('material');
  if (targetMaterial) {
    setTimeout(() => {
      const target = el.querySelector(`#material-${String(targetMaterial).replace(/[^0-9]/g, '')}`);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }

  return { el, title: `${p.title} · 寻建` };
}
