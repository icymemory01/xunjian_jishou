import { state } from '../store.js';
import { apiFetch } from '../api.js';
import {
  esc, fmtNum, fmtDate, fmtDateTime, icon, $, $$, toast, handleError, refreshView, setButtonBusy,
  openModal, confirmDialog, promptDialog, badge, statusBadge, notice, emptyState, riskBadge,
  sourceTypeLabel, sourceTypeBadge, qualityBadge, qualityLabel, safeHttpUrl, clueKindLabel
} from '../ui.js';

function fieldValue(layer, sel) {
  return (layer.querySelector(sel)?.value || '').trim();
}

async function rejectProject(url, title) {
  const reason = await promptDialog({
    title, label: '驳回原因', placeholder: '写明需要修改或补充的内容', confirmText: '确认驳回', danger: true
  });
  if (reason === null) return;
  try {
    const res = await apiFetch(url, { method: 'POST', body: { reason } });
    toast(res.message || '已驳回', 'success');
    refreshView();
  } catch (err) { handleError(err); }
}

export async function adminView({ query }) {
  const data = await apiFetch('/admin/overview');
  const isSuper = Boolean(data.isSuper);
  const tabs = [
    { key: 'projects', label: '项目审核', count: data.counts.projects },
    { key: 'enterprises', label: '企业审核', count: data.counts.enterprises },
    { key: 'suppliers', label: '供应商审核', count: data.counts.suppliers },
    { key: 'offers', label: '货源审核', count: data.counts.offers },
    { key: 'clues', label: '线索处理', count: data.counts.clues }
  ];
  if (isSuper) tabs.push({ key: 'admins', label: '管理员', count: data.counts.adminApplications });
  tabs.push({ key: 'credit', label: '公告与信用', count: undefined });

  let tab = query.get('tab') || 'projects';
  if (!tabs.some((t) => t.key === tab)) tab = 'projects';

  const el = document.createElement('div');
  el.className = 'page';

  const projectCards = data.pending.projects.length ? data.pending.projects.map((p) => `
    <div class="review-card">
      <div class="review-head">
        <div>
          <div class="review-title">${esc(p.title)}</div>
          <div class="review-meta">
            <span>提交人：${esc(p.creator_name)}</span>
            <span>发布主体：${esc(p.enterprise_name || '个人')}</span>
            <span>${esc(p.city || '城市未填')} · ${esc(p.stage || '阶段未填')}</span>
            <span>${esc(fmtDate(p.created_at))}</span>
          </div>
          <div class="chips" style="margin-top:8px">${riskBadge(p.risk_level)}${badge(p.budget || '预算面议', 'badge-outline')}${p.deadline ? badge(`截止 ${fmtDate(p.deadline)}`, 'badge-outline') : ''}</div>
        </div>
        <span class="badge badge-amber">待核验</span>
      </div>
      ${p.description ? `<div class="review-body">${esc(p.description)}</div>` : ''}
      <div class="review-sub">
        <h4>材料清单（${p.materials.length} 项）</h4>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>材料</th><th>规格</th><th>数量</th><th>目标单价</th></tr></thead>
            <tbody>${p.materials.map((m) => `<tr><td>${esc(m.name)}</td><td>${esc(m.spec || '—')}</td><td>${esc(fmtNum(m.quantity))} ${esc(m.unit)}</td><td>${m.target_price ? `¥${esc(fmtNum(m.target_price))}` : '—'}</td></tr>`).join('')}</tbody>
          </table>
        </div>
      </div>
      ${p.qualification_required ? `<div class="review-body"><strong>资质要求：</strong>${esc(p.qualification_required)}</div>` : ''}
      ${p.bid_file ? `<div class="bid-box" style="margin-top:12px"><div><div class="file-name">${esc(p.bid_file.name)}</div><div class="small muted">${esc(fmtNum(p.bid_file.size / 1024, 1))} KB</div></div><a class="btn btn-outline btn-sm" href="${esc(p.bid_file.url)}" target="_blank" rel="noopener">查看标书</a></div>` : ''}
      <div class="review-actions">
        <button class="btn btn-primary btn-sm" type="button" data-approve-project="${p.id}">通过并上线</button>
        <button class="btn btn-danger-ghost btn-sm" type="button" data-reject-project="${p.id}" data-title="${esc(p.title)}">驳回</button>
      </div>
    </div>`).join('') : emptyState({ iconName: 'building', title: '没有待核验项目', text: '发布方提交的新项目或修改后的项目会进入这里，需人工核验后才能上线。' });

  const enterpriseCards = data.pending.enterprises.length ? data.pending.enterprises.map((e) => `
    <div class="review-card">
      <div class="review-head">
        <div>
          <div class="review-title">${esc(e.name)}</div>
          <div class="review-meta"><span>${esc(e.city || '城市未填')}</span><span>信用代码：${esc(e.credit_code)}</span><span>创建人：${esc(e.creator_name)}（${esc(e.creator_phone)} / ${esc(e.creator_email)}）</span><span>${esc(fmtDate(e.created_at))}</span></div>
        </div>
        <span class="badge badge-amber">待审核</span>
      </div>
      <div class="kv-list" style="margin-top:12px">
        <div class="kv-row"><span class="kv-label">联系人</span><span class="kv-value">${esc(e.contact_name || '—')} · ${esc(e.contact_phone || '—')}</span></div>
        <div class="kv-row"><span class="kv-label">第一负责人</span><span class="kv-value">${esc(e.primary_name || '—')}</span></div>
        <div class="kv-row"><span class="kv-label">成员账号数</span><span class="kv-value">${esc(e.member_count)} 人（待审核企业功能关闭）</span></div>
      </div>
      <div class="review-actions">
        <button class="btn btn-primary btn-sm" type="button" data-approve-enterprise="${e.id}" data-enterprise-name="${esc(e.name)}">通过审核</button>
        <button class="btn btn-danger-ghost btn-sm" type="button" data-reject-enterprise="${e.id}">驳回</button>
      </div>
    </div>`).join('') : emptyState({ iconName: 'shield', title: '没有待审核企业', text: '个人创建企业后进入这里，审核通过后企业功能与信用档案开放。' });

  const supplierCards = data.pending.suppliers.length ? data.pending.suppliers.map((s) => `
    <div class="review-card">
      <div class="review-head">
        <div>
          <div class="review-title">${esc(s.name)}</div>
          <div class="review-meta"><span>${esc(s.enterprise_name)}</span><span>${esc(s.city || '城市未填')}</span><span>${esc(fmtDate(s.created_at))}</span></div>
        </div>
        <span class="badge badge-amber">待核验</span>
      </div>
      <div class="chips" style="margin-top:10px">${(s.categories || []).map((c) => `<span class="tag">${esc(c)}</span>`).join('')}</div>
      <div class="kv-list" style="margin-top:10px">
        <div class="kv-row"><span class="kv-label">供应能力</span><span class="kv-value">${esc(s.capacity || '—')}</span></div>
        <div class="kv-row"><span class="kv-label">资质认证</span><span class="kv-value">${(s.certifications || []).length ? esc(s.certifications.join('、')) : '—'}</span></div>
        <div class="kv-row"><span class="kv-label">联系人</span><span class="kv-value">${esc(s.contact_name || '—')} ${esc(s.contact_phone || '')}</span></div>
      </div>
      ${s.description ? `<div class="review-body">${esc(s.description)}</div>` : ''}
      <div class="review-actions">
        <button class="btn btn-primary btn-sm" type="button" data-approve-supplier="${s.id}">通过核验</button>
        <button class="btn btn-danger-ghost btn-sm" type="button" data-reject-supplier="${s.id}">驳回</button>
      </div>
    </div>`).join('') : emptyState({ iconName: 'truck', title: '没有待核验供应商', text: '企业负责人新增或修改供应商后进入这里。' });

  const offerCards = data.pending.offers.length ? data.pending.offers.map((o) => `
    <div class="review-card">
      <div class="review-head">
        <div>
          <div class="review-title">${esc(o.material)} <span class="muted" style="font-size:13px;font-weight:500">${esc(o.spec || '')}</span></div>
          <div class="review-meta">
            <span>${esc(o.enterprise_name)} · ${esc(o.supplier_name)}</span>
            <span>${esc(o.supplier_city || '城市未填')}</span>
            <span>¥${esc(fmtNum(o.price))}/${esc(o.unit)}</span>
            <span>月供 ${esc(fmtNum(o.monthly_qty))} ${esc(o.unit)}</span>
            <span>交期 ${esc(o.lead_days)} 天</span>
          </div>
        </div>
        <span class="badge badge-amber">待核验</span>
      </div>
      <div class="chips" style="margin-top:10px">${sourceTypeBadge(o.source_type)}${qualityBadge(o.quality_grade)}${o.cost !== null && o.cost !== undefined ? `<span class="tag">申报成本 ¥${esc(fmtNum(o.cost))}</span>` : ''}${(o.images || []).length ? `<span class="tag">图片 ${o.images.length} 张</span>` : ''}</div>
      ${o.note ? `<div class="review-body">${esc(o.note)}</div>` : ''}
      ${o.source_type === 'urgent' ? `
        <div class="review-sub">
          <h4>急售信息</h4>
          <div class="kv-list">
            <div class="kv-row"><span class="kv-label">急售原因</span><span class="kv-value">${esc(o.urgent_reason || '—')}</span></div>
            <div class="kv-row"><span class="kv-label">批次 / 仓库</span><span class="kv-value">${esc(o.batch || '—')} / ${esc(o.warehouse || '—')}</span></div>
            <div class="kv-row"><span class="kv-label">生产日期</span><span class="kv-value">${esc(o.production_date || '—')}</span></div>
            <div class="kv-row"><span class="kv-label">使用限制</span><span class="kv-value">${esc(o.usage_limit || '—')}</span></div>
            <div class="kv-row"><span class="kv-label">检测说明</span><span class="kv-value">${esc(o.inspection_note || '—')}</span></div>
          </div>
        </div>` : ''}
      ${o.price_warning ? notice('warn', `<strong>价格提示：</strong>${esc(o.price_warning)}`) : ''}
      ${(o.images || []).length ? `<div class="chips" style="margin-top:10px">${o.images.map((id) => `<a class="btn btn-outline btn-xs" href="/uploads/${esc(id)}" target="_blank" rel="noopener">查看图片 #${esc(id)}</a>`).join('')}</div>` : ''}
      <div class="review-actions">
        <button class="btn btn-primary btn-sm" type="button" data-approve-offer="${o.id}">通过并上线</button>
        <button class="btn btn-danger-ghost btn-sm" type="button" data-reject-offer="${o.id}">驳回</button>
      </div>
    </div>`).join('') : emptyState({ iconName: 'truck', title: '没有待核验货源', text: '企业新增或修改货源后进入这里，需人工核验后上线。' });

  const clueCards = data.pending.clues.length ? data.pending.clues.map((c) => `
    <div class="review-card">
      <div class="review-head">
        <div>
          <div class="review-title">${esc(c.title)}</div>
          <div class="review-meta"><span>${esc(c.enterprise_name || '未关联企业')}</span><span>${esc(clueKindLabel(c.kind))}</span><span>提交人：${esc(c.submitter_name)}</span><span>${esc(fmtDate(c.created_at))}</span></div>
        </div>
        <span class="badge badge-amber">待核验</span>
      </div>
      <div class="review-body">${esc(c.detail)}</div>
      ${c.source_url ? `<div class="small muted break-word" style="margin-top:6px">来源：${esc(c.source_url)}</div>` : ''}
      <div class="review-actions">
        <button class="btn btn-primary btn-sm" type="button" data-accept-clue="${c.id}">采纳并归档</button>
        <button class="btn btn-danger-ghost btn-sm" type="button" data-reject-clue="${c.id}">驳回</button>
      </div>
    </div>`).join('') : emptyState({ iconName: 'shield', title: '没有待核验线索', text: '企业信用档案页提交的举报与更新线索会进入这里。' });

  const adminAppCards = data.adminApplications.length ? data.adminApplications.map((a) => `
    <div class="review-card">
      <div class="review-head">
        <div>
          <div class="review-title">${esc(a.name)} <span class="muted" style="font-weight:500;font-size:13px">${esc(a.phone)} · ${esc(a.email)} · ${esc(a.city || '城市未填')}</span></div>
          <div class="review-meta"><span>申请时间：${esc(fmtDateTime(a.created_at))}</span></div>
        </div>
        <span class="badge badge-amber">待审批</span>
      </div>
      <div class="review-body">${esc(a.reason || '未填写申请说明')}</div>
      <div class="review-actions">
        <button class="btn btn-primary btn-sm" type="button" data-approve-admin-app="${a.id}" data-name="${esc(a.name)}">批准成为管理员</button>
        <button class="btn btn-danger-ghost btn-sm" type="button" data-reject-admin-app="${a.id}">驳回</button>
      </div>
    </div>`).join('') : emptyState({ iconName: 'shield', title: '没有待审批的管理员申请', text: '个人账号可在注册或个人中心提交管理员申请，由总管理审批。' });

  const adminsList = data.admins.length ? data.admins.map((a) => `
    <div class="member-row">
      <div class="member-info">
        <div class="member-name">${esc(a.name)}
          ${a.is_super_admin ? '<span class="badge badge-purple">总管理</span>' : '<span class="badge badge-blue">平台管理员</span>'}
          ${a.id === state.user.id ? '<span class="badge badge-outline">当前账号</span>' : ''}
        </div>
        <div class="member-contact">${esc(a.phone)} · ${esc(a.email)} · ${esc(a.city || '城市未填')}${a.admin_request_status === 'revoked' ? ' · 已撤销' : ''}</div>
      </div>
      <div class="inline-actions">
        ${!a.is_super_admin && a.is_admin ? `<button class="btn btn-danger-ghost btn-sm" type="button" data-revoke-admin="${a.id}" data-name="${esc(a.name)}">撤销管理员</button>` : ''}
      </div>
    </div>`).join('') : '<div class="small muted">暂无管理员账号。</div>';

  const kindOptions = Object.entries(data.kindLabels || {}).map(([value, label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('');

  const creditPanel = `
    <div class="stack">
      <div class="two-col">
        <div class="form-card">
          <h3>${icon('shield', 16)} 录入企业信用记录</h3>
          <p>人工核验后录入资质、履约、荣誉、违规通报或风险名单。记录会进入企业信用档案并参与展示分测算，请保留来源信息。</p>
          <form id="credit-record-form" class="form-grid">
            <div class="field">
              <label for="cr-enterprise">企业<span class="req">*</span></label>
              <select id="cr-enterprise"><option value="">请选择已通过审核企业</option>${data.activeEnterprises.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select>
            </div>
            <div class="field">
              <label for="cr-kind">记录类型<span class="req">*</span></label>
              <select id="cr-kind">${kindOptions}</select>
            </div>
            <div class="field full">
              <label for="cr-title">标题<span class="req">*</span></label>
              <input id="cr-title" type="text" maxlength="160" placeholder="例如：2026 年度诚信示范企业">
            </div>
            <div class="field full">
              <label for="cr-summary">摘要</label>
              <textarea id="cr-summary" rows="3" maxlength="2000" placeholder="事实摘要、处理结果与范围"></textarea>
            </div>
            <div class="field">
              <label for="cr-source-name">来源名称</label>
              <input id="cr-source-name" type="text" maxlength="120" placeholder="例如：XX 商会 / 平台人工核验">
            </div>
            <div class="field">
              <label for="cr-source-url">来源链接</label>
              <input id="cr-source-url" type="url" maxlength="500" placeholder="可选，http / https 公开链接">
            </div>
            <div class="field">
              <label for="cr-published">发布日期</label>
              <input id="cr-published" type="date">
            </div>
            <div class="field">
              <label for="cr-valid">有效期至</label>
              <input id="cr-valid" type="date">
            </div>
            <div class="field full"><button class="btn btn-primary" type="submit" id="cr-submit">录入信用记录</button></div>
          </form>
        </div>

        <div class="form-card">
          <h3>${icon('file', 16)} 商会公告归档</h3>
          <p>粘贴属地商会 / 行业协会的公开公告链接，解析标题、来源、日期与正文；人工核对后归档。仅归档公开信息，保留原始来源。</p>
          <form id="ann-fetch-form" class="inline-form">
            <div class="field">
              <label for="ann-url">公告原文链接</label>
              <input id="ann-url" type="url" maxlength="500" placeholder="https://…">
            </div>
            <div class="inline-actions" style="align-items:flex-end"><button class="btn btn-outline btn-sm" type="submit" id="ann-fetch-btn">解析原文</button></div>
          </form>
          <div id="ann-fetch-note" class="small muted" style="margin-top:8px">支持公开 http / https 页面；部分动态渲染页面只能解析标题，可手动补充或粘贴正文。</div>
          <form id="ann-form" class="form-grid" style="margin-top:14px">
            <div class="field full">
              <label for="ann-title">公告标题<span class="req">*</span></label>
              <input id="ann-title" type="text" maxlength="200">
            </div>
            <div class="field">
              <label for="ann-source-name">来源名称</label>
              <input id="ann-source-name" type="text" maxlength="120">
            </div>
            <div class="field">
              <label for="ann-published">发布日期</label>
              <input id="ann-published" type="date">
            </div>
            <div class="field full">
              <label for="ann-source-url">来源链接</label>
              <input id="ann-source-url" type="url" maxlength="500">
            </div>
            <div class="field full">
              <label for="ann-summary">摘要</label>
              <textarea id="ann-summary" rows="2" maxlength="500"></textarea>
            </div>
            <div class="field full">
              <label for="ann-content">公告正文</label>
              <textarea id="ann-content" rows="6" maxlength="20000"></textarea>
            </div>
            <div class="field full"><button class="btn btn-primary" type="submit" id="ann-submit">保存并归档</button></div>
          </form>
          <div class="divider"></div>
          <h4 style="font-size:13px;color:var(--ink)">最近归档公告</h4>
          ${data.announcements.length ? data.announcements.map((a) => `<div class="list-row"><div class="list-main"><div class="list-title">${esc(a.title)}</div><div class="list-sub">${esc(a.source_name || '来源未填')} · ${esc(fmtDate(a.published_at))}</div></div></div>`).join('') : '<div class="small muted" style="margin-top:8px">暂无归档公告。</div>'}
        </div>
      </div>
      <div class="panel">
        <div class="panel-head"><h3>${icon('history', 17)} 最近录入的信用记录</h3></div>
        <div class="panel-body tight">
          ${data.creditRecords.length ? data.creditRecords.map((r) => `
            <div class="list-row">
              <div class="list-main">
                <div class="list-title">${esc(r.title)}</div>
                <div class="list-sub">${esc(r.enterprise_name)} · ${esc(r.kind_label)} · ${esc(r.source_name || '来源未填')} · ${esc(fmtDate(r.published_at || r.created_at))}</div>
              </div>
              <span class="badge badge-outline">${esc(r.kind_label)}</span>
            </div>`).join('') : '<div class="small muted">暂无信用记录。</div>'}
        </div>
      </div>
    </div>`;

  let panelHtml = '';
  if (tab === 'projects') panelHtml = `<div class="stack">${projectCards}</div>`;
  else if (tab === 'enterprises') panelHtml = `<div class="stack">${enterpriseCards}</div>`;
  else if (tab === 'suppliers') panelHtml = `<div class="stack">${supplierCards}</div>`;
  else if (tab === 'offers') panelHtml = `<div class="stack">${offerCards}</div>`;
  else if (tab === 'clues') panelHtml = `<div class="stack">${clueCards}</div>`;
  else if (tab === 'admins') panelHtml = `<div class="stack">
    <div class="panel"><div class="panel-head"><h3>${icon('shield', 17)} 管理员申请</h3><span class="small muted">仅总管理可审批 / 撤销</span></div><div class="panel-body">${adminAppCards}</div></div>
    <div class="panel"><div class="panel-head"><h3>${icon('users', 17)} 当前与历史管理员</h3><span class="small muted">撤销后立即清除登录会话，可重新申请</span></div><div class="panel-body">${adminsList}</div></div>
  </div>`;
  else panelHtml = creditPanel;

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/">首页</a><span>/</span><span>平台工作台</span></div>
      <div class="page-head">
        <div>
          <h1 class="page-title">平台工作台</h1>
          <p class="page-sub">${state.user.isSuperAdmin ? '总管理' : '平台管理员'} · 人工审核企业、项目、供应商、货源、举报与更新线索，并归档商会公开公告。AI 与匹配规则只提供提示，所有审核结果由人工确认。管理员不能加入或创建企业。</p>
        </div>
        <div class="page-head-actions">
          <button class="btn btn-outline" type="button" id="admin-refresh-btn">${icon('history', 15)} 刷新队列</button>
        </div>
      </div>
      <div class="stat-grid">
        <div class="stat-card"><span>待核验项目</span><strong>${esc(data.counts.projects)}</strong><small>已上线 ${esc(data.counts.activeProjects)} 个</small></div>
        <div class="stat-card"><span>待审核企业</span><strong>${esc(data.counts.enterprises)}</strong><small>已通过 ${esc(data.counts.activeEnterprises)} 家</small></div>
        <div class="stat-card"><span>待核验供应商 / 货源</span><strong>${esc(data.counts.suppliers)} / ${esc(data.counts.offers)}</strong><small>已上线货源 ${esc(data.counts.activeOffers)} 条</small></div>
        <div class="stat-card"><span>待核验线索${isSuper ? ' / 管理员申请' : ''}</span><strong>${esc(data.counts.clues)}${isSuper ? ` / ${esc(data.counts.adminApplications)}` : ''}</strong><small>举报与更新线索</small></div>
      </div>
      <div class="tabs" style="margin-top:20px">
        ${tabs.map((t) => `<a class="tab ${tab === t.key ? 'active' : ''}" href="#/admin?tab=${t.key}">${esc(t.label)}${t.count !== undefined ? `<span class="tab-count ${t.count > 0 ? 'hot' : ''}">${esc(t.count)}</span>` : ''}</a>`).join('')}
      </div>
      ${panelHtml}
    </div>`;

  const refreshBtn = $('#admin-refresh-btn', el);
  if (refreshBtn) refreshBtn.addEventListener('click', () => refreshView());

  // 项目
  el.querySelectorAll('[data-approve-project]').forEach((btn) => btn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '通过项目核验', message: '确认该项目信息与材料清单已人工核验无误，并通过上线？上线后可被所有登录用户查看、报价与锁定。', confirmText: '通过并上线' });
    if (!ok) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/admin/projects/${btn.dataset.approveProject}/approve`, { method: 'POST', body: {} });
      toast(res.message || '项目已上线', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  el.querySelectorAll('[data-reject-project]').forEach((btn) => btn.addEventListener('click', () => {
    rejectProject(`/admin/projects/${btn.dataset.rejectProject}/reject`, `驳回项目：${btn.dataset.title || ''}`);
  }));

  // 企业
  el.querySelectorAll('[data-approve-enterprise]').forEach((btn) => btn.addEventListener('click', () => {
    openModal({
      title: `通过企业审核`,
      size: 'modal-sm',
      content: `
        <div class="notice notice-info" style="margin-bottom:12px">确认已核对「${esc(btn.dataset.enterpriseName || '')}」的营业执照与企业信息。通过后企业负责人可共享企业工作区，企业进入信用档案。</div>
        <form id="approve-enterprise-form">
          <div class="field">
            <label for="ent-score">信用核验基准分（0-100）</label>
            <input id="ent-score" type="number" min="0" max="100" step="1" value="60" required>
            <span class="field-hint">信用分 = 基准分 + 荣誉加分 − 违规扣分 − 风险名单扣分。基准分仅代表平台人工核验的初始评价，不是信用评级。</span>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-outline" data-modal-close>取消</button>
            <button type="submit" class="btn btn-primary" id="approve-enterprise-submit">确认通过</button>
          </div>
        </form>`,
      onMount({ layer, close }) {
        $('#approve-enterprise-form', layer).addEventListener('submit', async (e) => {
          e.preventDefault();
          const score = Number($('#ent-score', layer).value);
          if (!Number.isFinite(score) || score < 0 || score > 100 || !Number.isInteger(score)) { toast('请输入 0-100 的整数', 'warn'); return; }
          const submit = $('#approve-enterprise-submit', layer);
          setButtonBusy(submit, true, '处理中…');
          try {
            const res = await apiFetch(`/admin/enterprises/${btn.dataset.approveEnterprise}/approve`, { method: 'POST', body: { credit_score: score } });
            toast(res.message || '企业已通过审核', 'success');
            close();
            refreshView();
          } catch (err) { handleError(err); setButtonBusy(submit, false); }
        });
      }
    });
  }));
  el.querySelectorAll('[data-reject-enterprise]').forEach((btn) => btn.addEventListener('click', async () => {
    const reason = await promptDialog({ title: '驳回企业注册', label: '驳回原因', placeholder: '写明需要补充或更正的内容', confirmText: '确认驳回', danger: true });
    if (reason === null) return;
    try {
      const res = await apiFetch(`/admin/enterprises/${btn.dataset.rejectEnterprise}/reject`, { method: 'POST', body: { reason } });
      toast(res.message || '企业注册已驳回', 'success');
      refreshView();
    } catch (err) { handleError(err); }
  }));

  // 供应商
  el.querySelectorAll('[data-approve-supplier]').forEach((btn) => btn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '通过供应商核验', message: '确认已核对供应商资料与资质材料，并通过核验？通过后该供应商可新增货源。', confirmText: '通过核验' });
    if (!ok) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/admin/suppliers/${btn.dataset.approveSupplier}/approve`, { method: 'POST', body: {} });
      toast(res.message || '供应商已通过核验', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  el.querySelectorAll('[data-reject-supplier]').forEach((btn) => btn.addEventListener('click', async () => {
    const reason = await promptDialog({ title: '驳回供应商核验', label: '驳回原因', placeholder: '写明需要修改或补充的内容', confirmText: '确认驳回', danger: true });
    if (reason === null) return;
    try {
      const res = await apiFetch(`/admin/suppliers/${btn.dataset.rejectSupplier}/reject`, { method: 'POST', body: { reason } });
      toast(res.message || '供应商核验已驳回', 'success');
      refreshView();
    } catch (err) { handleError(err); }
  }));

  // 货源
  el.querySelectorAll('[data-approve-offer]').forEach((btn) => btn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '通过货源核验', message: '确认已核对货源信息、质量等级、急售说明与图片材料，并通过上线？上线后进入货源大厅与智能匹配。', confirmText: '通过并上线' });
    if (!ok) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/admin/offers/${btn.dataset.approveOffer}/approve`, { method: 'POST', body: {} });
      toast(res.message || '货源已上线', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  el.querySelectorAll('[data-reject-offer]').forEach((btn) => btn.addEventListener('click', async () => {
    const reason = await promptDialog({ title: '驳回货源核验', label: '驳回原因', placeholder: '写明需要修改或补充的内容', confirmText: '确认驳回', danger: true });
    if (reason === null) return;
    try {
      const res = await apiFetch(`/admin/offers/${btn.dataset.rejectOffer}/reject`, { method: 'POST', body: { reason } });
      toast(res.message || '货源核验已驳回', 'success');
      refreshView();
    } catch (err) { handleError(err); }
  }));

  // 线索
  el.querySelectorAll('[data-accept-clue]').forEach((btn) => btn.addEventListener('click', () => {
    const clue = data.pending.clues.find((c) => String(c.id) === String(btn.dataset.acceptClue));
    if (!clue) return;
    openModal({
      title: '采纳线索',
      size: 'modal-lg',
      content: `
        <div class="notice notice-info" style="margin-bottom:12px">采纳后该线索会归档到${clue.enterprise_id ? `「${esc(clue.enterprise_name || '')}」的信用档案` : '平台线索记录'}。可同时生成一条信用记录；是否生成由你人工决定。</div>
        <form id="clue-accept-form">
          <div class="form-grid">
            <div class="field">
              <label for="clue-accept-kind">同时生成的信用记录类型</label>
              <select id="clue-accept-kind" ${clue.enterprise_id ? '' : 'disabled'}>
                <option value="">不生成信用记录（仅采纳线索）</option>
                ${kindOptions}
              </select>
              <span class="field-hint">举报线索通常可生成违规通报 / 风险名单；更新线索可按核实内容生成资质、履约或荣誉等。</span>
            </div>
            <div class="field">
              <label for="clue-accept-note">处理说明（可选）</label>
              <input id="clue-accept-note" type="text" maxlength="500" placeholder="核验过程、结论或后续要求">
            </div>
            <div class="field full">
              <label for="clue-accept-title">信用记录标题</label>
              <input id="clue-accept-title" type="text" maxlength="160" value="${esc(clue.title)}">
            </div>
            <div class="field full">
              <label for="clue-accept-summary">信用记录摘要</label>
              <textarea id="clue-accept-summary" rows="3" maxlength="2000">${esc(clue.detail)}</textarea>
            </div>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-outline" data-modal-close>取消</button>
            <button type="submit" class="btn btn-primary" id="clue-accept-submit">确认采纳</button>
          </div>
        </form>`,
      onMount({ layer, close }) {
        $('#clue-accept-form', layer).addEventListener('submit', async (e) => {
          e.preventDefault();
          const body = {
            credit_kind: $('#clue-accept-kind', layer).value,
            admin_note: fieldValue(layer, '#clue-accept-note'),
            credit_title: fieldValue(layer, '#clue-accept-title'),
            credit_summary: fieldValue(layer, '#clue-accept-summary')
          };
          if (body.credit_kind && !body.credit_title) { toast('生成信用记录时标题不能为空', 'warn'); return; }
          const submit = $('#clue-accept-submit', layer);
          setButtonBusy(submit, true, '处理中…');
          try {
            const res = await apiFetch(`/admin/clues/${clue.id}/accept`, { method: 'POST', body });
            toast(res.message || '线索已采纳归档', 'success');
            close();
            refreshView();
          } catch (err) { handleError(err); setButtonBusy(submit, false); }
        });
      }
    });
  }));
  el.querySelectorAll('[data-reject-clue]').forEach((btn) => btn.addEventListener('click', async () => {
    const note = await promptDialog({ title: '驳回线索', label: '处理说明', value: '经核验暂不采纳', placeholder: '驳回理由', confirmText: '确认驳回', danger: true });
    if (note === null) return;
    try {
      const res = await apiFetch(`/admin/clues/${btn.dataset.rejectClue}/reject`, { method: 'POST', body: { admin_note: note } });
      toast(res.message || '线索已驳回', 'success');
      refreshView();
    } catch (err) { handleError(err); }
  }));

  // 管理员审批与撤销
  el.querySelectorAll('[data-approve-admin-app]').forEach((btn) => btn.addEventListener('click', async () => {
    const name = btn.dataset.name || '该申请人';
    const ok = await confirmDialog({ title: '批准管理员申请', message: `确认批准 ${name} 成为平台管理员？通过后该账号可在工作台审核企业、项目、供应商、货源与线索；管理员不能加入企业。`, confirmText: '批准' });
    if (!ok) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/admin/admin-applications/${btn.dataset.approveAdminApp}/approve`, { method: 'POST', body: {} });
      toast(res.message || '已批准管理员申请', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  el.querySelectorAll('[data-reject-admin-app]').forEach((btn) => btn.addEventListener('click', async () => {
    const note = await promptDialog({ title: '驳回管理员申请', label: '驳回说明', value: '暂不通过', multiline: false, confirmText: '确认驳回', danger: true });
    if (note === null) return;
    try {
      const res = await apiFetch(`/admin/admin-applications/${btn.dataset.rejectAdminApp}/reject`, { method: 'POST', body: { note } });
      toast(res.message || '管理员申请已驳回', 'success');
      refreshView();
    } catch (err) { handleError(err); }
  }));
  el.querySelectorAll('[data-revoke-admin]').forEach((btn) => btn.addEventListener('click', async () => {
    const name = btn.dataset.name || '该管理员';
    const ok = await confirmDialog({ title: '撤销管理员权限', message: `确认撤销 ${name} 的平台管理员权限？撤销后立即清除该账号登录会话，恢复普通个人身份并可重新申请。`, confirmText: '撤销管理员', danger: true });
    if (!ok) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/admin/admins/${btn.dataset.revokeAdmin}/revoke`, { method: 'POST', body: {} });
      toast(res.message || '已撤销管理员权限', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));

  // 信用记录
  const creditForm = $('#credit-record-form', el);
  if (creditForm) {
    creditForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = {
        enterprise_id: Number($('#cr-enterprise', el).value),
        kind: $('#cr-kind', el).value,
        title: $('#cr-title', el).value.trim(),
        summary: $('#cr-summary', el).value.trim(),
        source_name: $('#cr-source-name', el).value.trim(),
        source_url: $('#cr-source-url', el).value.trim(),
        published_at: $('#cr-published', el).value,
        valid_until: $('#cr-valid', el).value
      };
      if (!Number.isInteger(body.enterprise_id) || body.enterprise_id <= 0) { toast('请选择企业', 'warn'); return; }
      if (body.title.length < 2) { toast('请填写信用记录标题', 'warn'); return; }
      const btn = $('#cr-submit', el);
      setButtonBusy(btn, true, '录入中…');
      try {
        const res = await apiFetch('/admin/credit-records', { method: 'POST', body });
        toast(res.message || '信用记录已录入', 'success');
        refreshView();
      } catch (err) { handleError(err); setButtonBusy(btn, false); }
    });
  }

  // 公告抓取与归档
  const fetchForm = $('#ann-fetch-form', el);
  if (fetchForm) {
    fetchForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const url = $('#ann-url', el).value.trim();
      if (!/^https?:\/\//i.test(url)) { toast('请输入 http / https 公告链接', 'warn'); return; }
      const btn = $('#ann-fetch-btn', el);
      const note = $('#ann-fetch-note', el);
      setButtonBusy(btn, true, '解析中…');
      try {
        const draft = await apiFetch('/admin/announcements/fetch', { method: 'POST', body: { url } });
        $('#ann-title', el).value = draft.title || '';
        $('#ann-source-name', el).value = draft.source_name || '';
        $('#ann-published', el).value = draft.published_at || '';
        $('#ann-source-url', el).value = draft.source_url || url;
        $('#ann-summary', el).value = draft.summary || '';
        $('#ann-content', el).value = draft.content || '';
        note.textContent = draft.note || '已解析，请人工核对后归档。';
        note.className = 'notice notice-success';
        toast(draft.content ? '已解析公开内容，请核对后归档' : '只解析到标题，请手动补充正文', draft.content ? 'success' : 'warn');
      } catch (err) {
        note.className = 'notice notice-danger';
        note.textContent = (err && err.message) || '解析失败，请手动填写公告内容';
        handleError(err);
      } finally {
        setButtonBusy(btn, false);
      }
    });
  }
  const annForm = $('#ann-form', el);
  if (annForm) {
    annForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = {
        title: $('#ann-title', el).value.trim(),
        source_name: $('#ann-source-name', el).value.trim(),
        source_url: $('#ann-source-url', el).value.trim(),
        published_at: $('#ann-published', el).value,
        summary: $('#ann-summary', el).value.trim(),
        content: $('#ann-content', el).value.trim()
      };
      if (body.title.length < 4) { toast('公告标题至少 4 个字符', 'warn'); return; }
      const btn = $('#ann-submit', el);
      setButtonBusy(btn, true, '归档中…');
      try {
        const res = await apiFetch('/admin/announcements', { method: 'POST', body });
        toast(res.message || '公告已归档', 'success');
        refreshView();
      } catch (err) { handleError(err); setButtonBusy(btn, false); }
    });
  }

  return { el, title: '平台工作台 · 寻建' };
}
