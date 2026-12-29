import { state } from '../store.js';
import { apiFetch } from '../api.js';
import {
  esc, fmtNum, fmtDate, fmtDateTime, icon, $, $$, toast, handleError, refreshView, setButtonBusy,
  openModal, confirmDialog, promptDialog, notice, emptyState, badge
} from '../ui.js';

function creditBadge(credit) {
  if (!credit) return '';
  const cls = credit.grade === 'A' ? 'badge-green' : credit.grade === 'B' ? 'badge-blue' : credit.grade === 'C' ? 'badge-amber' : 'badge-red';
  return badge(`${credit.grade} · ${credit.score}`, cls);
}
function creditSummary(c) {
  if (!c) return '';
  return `
    <div class="chips" style="margin-top:8px">${creditBadge(c)}
      <span class="tag">违规 ${esc(c.indicators.violations_count)}</span>
      <span class="tag">被拦截 ${esc(c.indicators.blocked_count)}</span>
      <span class="tag">平均响应 ${c.indicators.response_hours === null ? '暂无' : `${esc(c.indicators.response_hours)} 小时`}</span>
      ${c.indicators.watchlist ? `<span class="badge badge-amber">观察中：${esc(c.indicators.watch_reasons.join('；'))}</span>` : ''}
    </div>`;
}
function statusText(s) {
  return { active: '在售', blocked: '被拦截', appealing: '申诉中', offline: '已下架', expired: '已过期' }[s] || s;
}

export async function operatorView({ query }) {
  const data = await apiFetch('/operator/overview');
  const tab = ['appeals', 'reports', 'listings', 'sellers', 'prices', 'vip'].includes(query.get('tab')) ? query.get('tab') : 'appeals';
  const c = data.counts;
  const tabs = [
    ['appeals', '拦截与申诉', (data.appeals || []).length],
    ['reports', '举报与存疑', (data.reports || []).length],
    ['listings', '货源巡查', c.active],
    ['sellers', '卖家信用', data.sellers.length],
    ['prices', '行情规则', data.priceRules.length],
    ['vip', 'VIP 申请', data.vipRequests.length]
  ];
  const el = document.createElement('div');
  el.className = 'page';

  const appealsHtml = data.appeals.length ? data.appeals.map((l) => `
    <div class="review-card">
      <div class="review-head">
        <div>
          <div class="review-title">${esc(l.category)} <span class="muted" style="font-size:13px;font-weight:500">${esc(l.spec)}</span></div>
          <div class="review-meta">
            <span>卖家：${esc(l.seller.name)}（${esc(l.seller_city || '城市未填')}）</span>
            <span>${esc(l.seller_phone || '')} / ${esc(l.seller_email || '')}</span>
            <span>报价 ¥${esc(fmtNum(l.price))}/${esc(l.unit)}</span>
            <span>数量 ${esc(fmtNum(l.quantity))} ${esc(l.unit)}</span>
            <span>${esc(fmtDate(l.created_at))} 发布</span>
          </div>
        </div>
        <div class="inline-actions">${badge(statusText(l.status), l.status === 'appealing' ? 'badge-amber' : 'badge-red')}${l.price_reference ? badge(l.price_reference.check === 'abnormal' ? '异常区间' : l.price_reference.check === 'low' ? '低于参考区间' : '参考区间内', l.price_reference.check === 'abnormal' ? 'badge-red' : l.price_reference.check === 'low' ? 'badge-amber' : 'badge-green') : ''}</div>
      </div>
      <div class="review-body">${esc(l.description || '')}</div>
      <div class="chips" style="margin-top:8px">${(l.scene_tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}<span class="tag">${l.storage_duration || '未填存放时长'}</span><span class="tag">${l.rust_level || '未填锈蚀外观'}</span><span class="tag">${l.has_warranty ? '有质保资料' : '无质保资料'}</span></div>
      ${l.price_reason ? `<div class="review-sub"><h4>卖家低价原因</h4><div class="small">${esc(l.price_reason)}</div></div>` : ''}
      ${l.blocked_reason ? `<div class="notice notice-danger" style="margin-top:10px"><div><strong>拦截原因：</strong>${esc(l.blocked_reason)}</div></div>` : ''}
      ${l.appeal_text ? `<div class="review-sub"><h4>卖家申诉说明</h4><div class="small">${esc(l.appeal_text)}</div></div>` : '<div class="small muted" style="margin-top:8px">卖家尚未提交申诉说明。</div>'}
      ${l.appeal_result ? `<div class="notice notice-${l.appeal_result === 'approved' ? 'success' : 'danger'}" style="margin-top:10px">上次申诉结果：${l.appeal_result === 'approved' ? '已通过' : '未通过'}${l.appeal_reviewed_at ? ` · ${esc(fmtDateTime(l.appeal_reviewed_at))}` : ''}</div>` : ''}
      <div class="review-sub"><h4>卖家信用</h4>${creditSummary(l.seller_credit_full)}</div>
      <div class="review-actions">
        ${l.status === 'appealing' ? `<button class="btn btn-primary btn-sm" type="button" data-appeal-approve="${l.id}">通过申诉并恢复上架</button><button class="btn btn-danger-ghost btn-sm" type="button" data-appeal-reject="${l.id}">驳回申诉并下架</button>` : '<span class="small muted">等待卖家补充申诉说明；拦截记录已进入卖家信用档案。</span>'}
      </div>
    </div>`).join('') : emptyState({ iconName: 'shield', title: '没有被拦截或申诉中的货源', text: '异常低价自动拦截与卖家申诉会出现在这里。' });

  const reportsHtml = data.reports.length ? data.reports.map((r) => `
    <div class="review-card">
      <div class="review-head">
        <div>
          <div class="review-title">${esc(r.listing_category)} ${esc(r.listing_spec)} <span class="muted" style="font-size:13px;font-weight:500">· 卖家 ${esc(r.seller_name)}</span></div>
          <div class="review-meta">
            <span>${r.kind === 'doubt' ? '信息存疑标记' : '举报'}</span>
            <span>提交人：${esc(r.reporter_name)}（${esc(r.reporter_city || '城市未填')}）</span>
            <span>${esc(fmtDateTime(r.created_at))}</span>
            <span>货源当前状态：${esc(statusText(r.listing_status))}</span>
          </div>
        </div>
        <div class="inline-actions">${badge(r.kind === 'doubt' ? '信息存疑' : '举报', r.kind === 'doubt' ? 'badge-amber' : 'badge-red')}<span class="badge badge-outline">待处理</span></div>
      </div>
      ${r.reason ? `<div class="review-body"><strong>原因：</strong>${esc(r.reason)}</div>` : ''}
      ${r.detail ? `<div class="review-body">${esc(r.detail)}</div>` : ''}
      <div class="review-actions">
        <button class="btn btn-primary btn-sm" type="button" data-report-confirm="${r.id}">核实成立并下架</button>
        <button class="btn btn-outline btn-sm" type="button" data-report-dismiss="${r.id}">驳回</button>
      </div>
    </div>`).join('') : emptyState({ iconName: 'file', title: '没有待处理的举报或存疑标记', text: '买家在货源详情页提交的举报与一键“信息存疑”会进入这里。' });

  const listingsHtml = data.listings.length ? data.listings.map((l) => `
    <div class="review-card">
      <div class="review-head">
        <div>
          <div class="review-title">${esc(l.category)} <span class="muted" style="font-size:13px;font-weight:500">${esc(l.spec)}</span></div>
          <div class="review-meta"><span>${esc(l.seller.name)} · ${esc(l.city || '')}</span><span>${l.zone === 'urgent' ? '急售区' : '常规货源'}</span><span>¥${esc(fmtNum(l.price))}/${esc(l.unit)}</span><span>浏览 ${esc(fmtNum(l.views, 0))}</span><span>${esc(fmtDate(l.published_at))} 发布</span></div>
        </div>
        <div class="inline-actions">${creditBadge(l.seller.credit)}</div>
      </div>
      <div class="review-actions">
        <a class="btn btn-ghost btn-sm" href="#/listings/${l.id}" target="_blank" rel="noopener">查看详情</a>
        <button class="btn btn-danger-ghost btn-sm" type="button" data-force-offline="${l.id}">强制下架</button>
      </div>
    </div>`).join('') : emptyState({ iconName: 'truck', title: '暂无在售货源', text: '新发布的货源会显示在这里供巡查。' });

  const sellersHtml = data.sellers.length ? data.sellers.map((s) => `
    <div class="review-card">
      <div class="review-head">
        <div>
          <div class="review-title">${esc(s.name)} <span class="muted" style="font-size:13px;font-weight:500">${esc(s.city || '城市未填')}</span></div>
          <div class="review-meta"><span>${esc(s.phone)}</span><span>${esc(s.email)}</span><span>${esc(fmtDate(s.created_at))} 注册</span>${s.vip_expires_at && s.vip_expires_at > new Date().toISOString() ? '<span>VIP</span>' : ''}</div>
        </div>
        <div class="inline-actions">${s.credit ? creditBadge(s.credit) : badge('暂无信用', 'badge-outline')}</div>
      </div>
      ${s.credit ? `
        <div class="breakdown-grid" style="margin-top:10px">
          <div class="breakdown-item"><span>信用分</span><strong>${esc(s.credit.score)}</strong></div>
          <div class="breakdown-item"><span>已核实违规</span><strong>${esc(s.credit.indicators.violations_count)} 次</strong></div>
          <div class="breakdown-item"><span>被拦截</span><strong>${esc(s.credit.indicators.blocked_count)} 次</strong></div>
          <div class="breakdown-item"><span>平均响应</span><strong>${s.credit.indicators.response_hours === null ? '暂无' : `${esc(s.credit.indicators.response_hours)} 小时`}</strong></div>
          <div class="breakdown-item"><span>观察名单</span><strong>${s.credit.indicators.watchlist ? '观察中' : '正常'}</strong></div>
          <div class="breakdown-item"><span>重复图片</span><strong>${esc(s.credit.indicators.duplicate_images)} 张</strong></div>
        </div>
        ${s.credit.indicators.watch_reasons.length ? `<div class="notice notice-warn" style="margin-top:10px">观察原因：${esc(s.credit.indicators.watch_reasons.join('；'))}</div>` : ''}
        <div class="review-sub"><h4>信用拆解</h4><div class="small">基础 ${esc(s.credit.breakdown.base)} + 资料完整度 ${esc(s.credit.breakdown.profile)} + 账号时长 ${esc(s.credit.breakdown.age)} + 响应 ${s.credit.breakdown.response_bonus > 0 ? '+' : ''}${esc(s.credit.breakdown.response_bonus)} - 违规 ${esc(s.credit.breakdown.violation_deduction)} - 观察 ${esc(s.credit.breakdown.watch_deduction)}</div></div>` : ''}
      <div class="review-actions">
        <button class="btn btn-danger-ghost btn-sm" type="button" data-manual-violation="${s.id}" data-seller-name="${esc(s.name)}">记录违规扣分</button>
      </div>
    </div>`).join('') : emptyState({ iconName: 'users', title: '暂无卖家', text: '用户发布货源后会作为卖家出现在这里。' });

  const pricesHtml = data.priceRules.map((r) => `
    <form class="price-rule-row" data-rule-id="${r.id}">
      <div class="price-rule-category">${esc(r.category)}</div>
      <label><span>参考下限</span><input type="number" name="market_low" step="1" min="1" value="${esc(r.market_low)}"></label>
      <label><span>参考上限</span><input type="number" name="market_high" step="1" min="1" value="${esc(r.market_high)}"></label>
      <label><span>可解释下限比例</span><input type="number" name="explainable_ratio" step="0.01" min="0.3" max="0.9" value="${esc(r.explainable_ratio)}"></label>
      <label class="price-rule-note"><span>说明</span><input type="text" name="note" maxlength="200" value="${esc(r.note || '')}"></label>
      <button type="submit" class="btn btn-outline btn-sm">保存并重新核对</button>
    </form>`).join('');

  const vipHtml = data.vipRequests.length ? data.vipRequests.map((v) => `
    <div class="review-card">
      <div class="review-head">
        <div><div class="review-title">${esc(v.seller_name)} <span class="muted" style="font-size:13px;font-weight:500">${esc(v.seller_city || '')} · ${esc(v.seller_phone || '')}</span></div><div class="review-meta"><span>${esc(fmtDateTime(v.created_at))} 申请</span>${v.vip_expires_at && v.vip_expires_at > new Date().toISOString() ? `<span>当前 VIP 至 ${esc(fmtDate(v.vip_expires_at))}</span>` : ''}</div></div>
        <span class="badge badge-amber">待处理</span>
      </div>
      <div class="review-body">${esc(v.note || '未填写申请说明')}</div>
      <div class="review-actions">
        <button class="btn btn-primary btn-sm" type="button" data-vip-approve="${v.id}">通过并开通 90 天</button>
        <button class="btn btn-outline btn-sm" type="button" data-vip-reject="${v.id}">驳回</button>
      </div>
    </div>`).join('') : emptyState({ iconName: 'award', title: '没有待处理的 VIP 申请', text: '卖家在卖家中心提交 VIP 信息服务申请后会出现在这里。' });

  let panel = '';
  if (tab === 'appeals') panel = appealsHtml;
  else if (tab === 'reports') panel = reportsHtml;
  else if (tab === 'listings') panel = listingsHtml;
  else if (tab === 'sellers') panel = sellersHtml;
  else if (tab === 'prices') panel = `<div class="panel"><div class="panel-head"><h3>${icon('history', 17)} 品类参考区间</h3><span class="small muted">仅作风险信号；异常低价自动拦截，不做强制价格区间</span></div><div class="panel-body"><div class="price-rules">${pricesHtml}</div><div class="notice notice-neutral" style="margin-top:12px">参考下限 = 正常行情区间下限；异常下限 = 参考下限 × 可解释下限比例（当前默认 0.65）。保存后会自动重新核对同品类在售货源：异常区间自动拦截；低于参考区间但未低于异常下限且缺少低价原因的，也进入拦截并等待说明。</div></div></div>`;
  else panel = vipHtml;

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/">首页</a><span>/</span><span>运营台</span></div>
      <div class="page-head">
        <div>
          <h1 class="page-title">平台运营台</h1>
          <p class="page-sub">平台运营方：内容审核、异常低价拦截复核、举报与存疑核验、卖家信用管理、行情规则维护与 VIP 信息服务审批。平台不裁判货物质量，只裁判发布规则；所有处置留痕并公开规则。</p>
        </div>
        <div class="page-head-actions"><button class="btn btn-outline" type="button" id="op-refresh">${icon('history', 15)} 刷新</button></div>
      </div>
      <div class="stat-grid">
        <div class="stat-card"><span>在售货源</span><strong>${esc(c.active)}</strong><small>急售 ${esc(c.active_urgent)} / 常规 ${esc(c.active_regular)}</small></div>
        <div class="stat-card"><span>被拦截 / 申诉中</span><strong>${esc(c.blocked)} / ${esc(c.appealing)}</strong><small>异常低价与复核队列</small></div>
        <div class="stat-card"><span>待处理举报 / 存疑</span><strong>${esc(c.reports)} / ${esc(c.doubts)}</strong><small>买家举报与一键存疑</small></div>
        <div class="stat-card"><span>卖家 / VIP 申请</span><strong>${esc(c.sellers)} / ${esc(c.vip_requests)}</strong><small>信用自检与会员服务</small></div>
      </div>
      <div class="tabs" style="margin-top:20px">
        ${tabs.map(([key, label, count]) => `<a class="tab ${tab === key ? 'active' : ''}" href="#/operator?tab=${key}">${esc(label)}<span class="tab-count ${count > 0 ? 'hot' : ''}">${esc(count)}</span></a>`).join('')}
      </div>
      <div class="operator-panel">${panel}</div>
    </div>`;

  const refreshBtn = $('#op-refresh', el);
  if (refreshBtn) refreshBtn.addEventListener('click', () => refreshView());

  // 申诉
  el.querySelectorAll('[data-appeal-approve]').forEach((btn) => btn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '通过申诉并恢复上架', message: '确认采纳卖家说明，恢复该货源的公开展示？拦截与申诉记录仍保留在信用档案中。', confirmText: '恢复上架' });
    if (!ok) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/operator/listings/${btn.dataset.appealApprove}/appeal/approve`, { method: 'POST', body: {} });
      toast(res.message || '已通过申诉', 'success'); refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  el.querySelectorAll('[data-appeal-reject]').forEach((btn) => btn.addEventListener('click', async () => {
    const note = await promptDialog({ title: '驳回申诉并下架', label: '复核说明', placeholder: '说明申诉说明为何不足以解释异常低价', confirmText: '驳回并下架', danger: true });
    if (note === null) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/operator/listings/${btn.dataset.appealReject}/appeal/reject`, { method: 'POST', body: { note } });
      toast(res.message || '已驳回申诉', 'success'); refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));

  // 举报
  el.querySelectorAll('[data-report-confirm]').forEach((btn) => btn.addEventListener('click', () => {
    openModal({
      title: '核实成立并下架',
      content: `
        <form id="report-confirm-form">
          <div class="notice notice-warn" style="margin-bottom:12px">确认后货源下架，扣分记录进入卖家信用档案；该记录可以被后续申诉 / 运营复核参照。</div>
          <div class="form-grid">
            <div class="field"><label for="rc-points">违规扣分（1-30）</label><input id="rc-points" type="number" min="1" max="30" step="1" value="12"></div>
            <div class="field full"><label for="rc-note">处理说明</label><textarea id="rc-note" rows="2" maxlength="300" placeholder="核验依据、与卖家沟通情况等"></textarea></div>
          </div>
          <div class="form-actions"><button type="button" class="btn btn-outline" data-modal-close>取消</button><button type="submit" class="btn btn-primary" id="rc-submit">确认核实成立</button></div>
        </form>`,
      onMount({ layer, close }) {
        $('#report-confirm-form', layer).addEventListener('submit', async (e) => {
          e.preventDefault();
          const points = Number($('#rc-points', layer).value);
          if (!Number.isInteger(points) || points < 1 || points > 30) { toast('扣分需为 1-30 的整数', 'warn'); return; }
          const submit = $('#rc-submit', layer);
          setButtonBusy(submit, true, '处理中…');
          try {
            const res = await apiFetch(`/operator/reports/${btn.dataset.reportConfirm}/resolve`, { method: 'POST', body: { action: 'confirm', note: $('#rc-note', layer).value.trim(), points } });
            toast(res.message || '已核实成立', 'success'); close(); refreshView();
          } catch (err) { handleError(err); setButtonBusy(submit, false); }
        });
      }
    });
  }));
  el.querySelectorAll('[data-report-dismiss]').forEach((btn) => btn.addEventListener('click', async () => {
    const note = await promptDialog({ title: '驳回举报 / 存疑', label: '处理说明', placeholder: '例如：经核对描述与沟通记录，未发现明显隐瞒', confirmText: '驳回', danger: true });
    if (note === null) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/operator/reports/${btn.dataset.reportDismiss}/resolve`, { method: 'POST', body: { action: 'dismiss', note } });
      toast(res.message || '已驳回', 'success'); refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));

  // 货源巡查
  el.querySelectorAll('[data-force-offline]').forEach((btn) => btn.addEventListener('click', async () => {
    const reason = await promptDialog({ title: '强制下架货源', label: '下架原因', placeholder: '写明违反的发布规则或巡查发现的问题', confirmText: '强制下架', danger: true });
    if (reason === null) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/operator/listings/${btn.dataset.forceOffline}/offline`, { method: 'POST', body: { reason } });
      toast(res.message || '已强制下架', 'success'); refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));

  // 卖家手动违规
  el.querySelectorAll('[data-manual-violation]').forEach((btn) => btn.addEventListener('click', () => {
    openModal({
      title: `记录卖家违规：${btn.dataset.sellerName || ''}`,
      content: `
        <form id="manual-violation-form">
          <div class="notice notice-warn" style="margin-bottom:12px">记录会显示在卖家信用面板，并影响信用分；请写明可解释的违规事实。</div>
          <div class="form-grid">
            <div class="field"><label for="mv-points">扣分（1-30）</label><input id="mv-points" type="number" min="1" max="30" step="1" value="10"></div>
            <div class="field full"><label for="mv-reason">违规原因<span class="req">*</span></label><textarea id="mv-reason" rows="3" maxlength="300"></textarea></div>
          </div>
          <div class="form-actions"><button type="button" class="btn btn-outline" data-modal-close>取消</button><button type="submit" class="btn btn-primary" id="mv-submit">记录违规</button></div>
        </form>`,
      onMount({ layer, close }) {
        $('#manual-violation-form', layer).addEventListener('submit', async (e) => {
          e.preventDefault();
          const reason = $('#mv-reason', layer).value.trim();
          const points = Number($('#mv-points', layer).value);
          if (reason.length < 2) { toast('请填写违规原因', 'warn'); return; }
          if (!Number.isInteger(points) || points < 1 || points > 30) { toast('扣分需为 1-30 的整数', 'warn'); return; }
          const submit = $('#mv-submit', layer);
          setButtonBusy(submit, true, '处理中…');
          try {
            const res = await apiFetch(`/operator/sellers/${btn.dataset.manualViolation}/violation`, { method: 'POST', body: { reason, points } });
            toast(res.message || '已记录违规', 'success'); close(); refreshView();
          } catch (err) { handleError(err); setButtonBusy(submit, false); }
        });
      }
    });
  }));

  // 行情规则
  el.querySelectorAll('.price-rule-row').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = form.dataset.ruleId;
      const fd = new FormData(form);
      const body = { market_low: Number(fd.get('market_low')), market_high: Number(fd.get('market_high')), explainable_ratio: Number(fd.get('explainable_ratio')), note: String(fd.get('note') || '') };
      const btn = form.querySelector('button[type="submit"]');
      setButtonBusy(btn, true, '保存中…');
      try {
        const res = await apiFetch(`/operator/price-rules/${id}`, { method: 'POST', body });
        toast(res.message || '行情规则已更新', 'success', 6000); refreshView();
      } catch (err) { handleError(err); setButtonBusy(btn, false); }
    });
  });

  // VIP 审批
  el.querySelectorAll('[data-vip-approve]').forEach((btn) => btn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '开通 VIP 信息服务', message: '确认已完成线下信息服务确认，并为该卖家开通 / 顺延 90 天 VIP？平台不涉及交易资金、佣金或托管。', confirmText: '开通 90 天' });
    if (!ok) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/operator/vip-requests/${btn.dataset.vipApprove}/approve`, { method: 'POST', body: {} });
      toast(res.message || '已开通', 'success'); refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  el.querySelectorAll('[data-vip-reject]').forEach((btn) => btn.addEventListener('click', async () => {
    const note = await promptDialog({ title: '驳回 VIP 申请', label: '驳回说明', value: '暂未通过', multiline: false, confirmText: '驳回', danger: true });
    if (note === null) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/operator/vip-requests/${btn.dataset.vipReject}/reject`, { method: 'POST', body: { note } });
      toast(res.message || '已驳回', 'success'); refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));

  return { el, title: '平台运营台 · 寻建' };
}
