import { state } from '../store.js';
import { apiFetch } from '../api.js';
import {
  esc, fmtNum, fmtDate, fmtDateTime, icon, $, $$, toast, handleError, refreshView, setButtonBusy,
  openModal, confirmDialog, notice, emptyState, badge, roleLabel
} from '../ui.js';

function statusText(status) {
  return { active: '在售', offline: '已下架', blocked: '被拦截', appealing: '申诉中', expired: '已过期' }[status] || status;
}
function statusCls(status) {
  return { active: 'badge-green', offline: 'badge-outline', blocked: 'badge-red', appealing: 'badge-amber', expired: 'badge-outline' }[status] || 'badge-outline';
}
function hoursText(h) {
  return h === null || h === undefined ? '暂无数据' : `${h} 小时`;
}

function listingManageCard(l) {
  const blockedVisible = ['blocked', 'appealing'].includes(l.status) || l.appeal_result;
  const actions = [];
  actions.push(`<a class="btn btn-ghost btn-sm" href="#/listings/${l.id}">查看</a>`);
  if (['active', 'offline', 'expired'].includes(l.status)) {
    actions.push(`<a class="btn btn-outline btn-sm" href="#/seller/publish/${l.id}">${icon('edit', 13)} ${l.status === 'active' ? '编辑' : '编辑并重新上架'}</a>`);
  }
  if (l.status === 'active') actions.push(`<button class="btn btn-outline btn-sm" type="button" data-offline-listing="${l.id}">下架</button>`);
  if (l.status === 'blocked') actions.push(`<button class="btn btn-primary btn-sm" type="button" data-appeal-listing="${l.id}">提交申诉说明</button>`);
  return `
    <div class="review-card seller-listing-card">
      <div class="review-head">
        <div>
          <div class="review-title">${esc(l.category)} <span class="muted" style="font-size:13px;font-weight:500">${esc(l.spec)}</span></div>
          <div class="review-meta">
            <span>${l.zone === 'urgent' ? '急售区' : '常规货源'}</span>
            <span>¥${esc(fmtNum(l.price))}/${esc(l.unit)}</span>
            <span>${esc(fmtNum(l.quantity))} ${esc(l.unit)}</span>
            <span>${esc(l.city || '城市未填')}</span>
            <span>${esc(fmtDate(l.published_at))} 发布</span>
            <span>有效期至 ${esc(fmtDate(l.expires_at))}</span>
            ${l.status === 'active' ? `<span>浏览 ${esc(fmtNum(l.views, 0))}</span>` : ''}
          </div>
        </div>
        <div class="inline-actions">${badge(statusText(l.status), statusCls(l.status))}${l.price_reference && l.price_reference.check === 'low' ? badge('低于参考区间', 'badge-amber') : ''}</div>
      </div>
      <div class="chips" style="margin-top:10px">
        ${l.zone === 'urgent' ? (l.scene_tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('') : '<span class="tag">新货 · 带质保资料</span>'}
        ${l.has_warranty ? '<span class="tag">有质保资料</span>' : '<span class="tag">无质保资料</span>'}
        ${l.has_id_mark ? '<span class="tag">有编号标识</span>' : ''}
        ${l.can_inspect ? '<span class="tag">可现场看货</span>' : ''}
      </div>
      ${blockedVisible ? `
        <div class="review-sub">
          ${l.blocked_reason ? `<div class="notice notice-danger" style="margin:0 0 8px"><div><strong>拦截原因：</strong>${esc(l.blocked_reason)}</div></div>` : ''}
          ${l.appeal_text ? `<div class="review-body" style="margin-top:0"><strong>申诉说明：</strong>${esc(l.appeal_text)}<span class="small muted"> · ${esc(fmtDate(l.appeal_at))}</span></div>` : ''}
          ${l.appeal_result ? `<div class="inline-actions" style="margin-top:8px">${badge(l.appeal_result === 'approved' ? '申诉通过，已恢复上架' : '申诉未通过', l.appeal_result === 'approved' ? 'badge-green' : 'badge-red')}</div>` : ''}
          ${l.status === 'appealing' ? '<div class="small muted" style="margin-top:8px">申诉已提交，等待平台运营复核；复核期间货源不公开展示。</div>' : ''}
        </div>` : ''}
      <div class="review-actions">${actions.join('')}</div>
    </div>`;
}

export async function sellerView({ query }) {
  const data = await apiFetch('/seller/overview');
  const user = data.user;
  const credit = data.credit;
  const quota = data.quota;
  const vip = data.vip;
  const tab = ['listings', 'messages', 'credit', 'vip'].includes(query.get('tab')) ? query.get('tab') : 'listings';
  const statusFilter = query.get('status') || 'all';
  const el = document.createElement('div');
  el.className = 'page';

  const listings = data.listings || [];
  const filtered = statusFilter === 'all' ? listings
    : statusFilter === 'offline' ? listings.filter((l) => ['offline', 'expired'].includes(l.status))
    : listings.filter((l) => l.status === statusFilter);

  const tabsHtml = [
    ['listings', '货源管理', listings.length],
    ['messages', '留言与意向', (data.inquiries_seller || []).length],
    ['credit', '信用面板', null],
    ['vip', '会员服务', null]
  ].map(([key, label, count]) => `<a class="tab ${tab === key ? 'active' : ''}" href="#/seller?tab=${key}">${esc(label)}${count !== null ? `<span class="tab-count">${esc(count)}</span>` : ''}</a>`).join('');

  const listingsTab = `
    <div class="seller-quota card">
      <div class="seller-quota-info">
        <div><span>在售额度</span><strong>${esc(quota.used)} / ${esc(quota.limit)}</strong></div>
        <div><span>当前展示周期</span><strong>${esc(quota.term_days)} 天 / 次</strong></div>
        <div><span>会员服务</span><strong>${quota.is_vip ? `VIP（至 ${esc(fmtDate(quota.vip_expires_at))}）` : '基础版'}</strong></div>
      </div>
      <div class="inline-actions">
        <div class="chips">${['all', 'active', 'offline', 'blocked', 'appealing'].map((s) => `<a class="tab ${statusFilter === s ? 'active' : ''}" href="#/seller?tab=listings&status=${s}">${s === 'all' ? '全部' : s === 'offline' ? '已下架/过期' : statusText(s)}</a>`).join('')}</div>
        <a class="btn btn-primary btn-sm" href="#/seller/publish">${icon('plus', 14)} 发布新货源</a>
      </div>
    </div>
    ${listings.length ? (filtered.length ? filtered.map(listingManageCard).join('') : emptyState({ iconName: 'file', title: '该状态下暂无货源', text: '切换上方状态查看其他货源。' })) : emptyState({
      iconName: 'truck', title: '还没有发布过货源',
      text: '基础发布免费。先按四步发布货源，系统会按当前行情区间检查异常低价；被拦截可补充说明申诉。',
      action: '<a class="btn btn-primary" href="#/seller/publish">发布第一条货源</a>'
    })}
    <div class="notice notice-neutral" style="margin-top:16px">货源到期后会自动变为“已过期”；编辑已下架/过期货源并保存会重新上架，并重新检查行情规则与额度。被拦截的货源不能直接改价绕过，请先提交申诉说明。</div>`;

  const messagesTab = `
    <div class="panel">
      <div class="panel-head"><h3>${icon('users', 17)} 买家发来的留言 / 意向</h3><span class="small muted">回复会显示在买家看到的货源详情页</span></div>
      <div class="panel-body">
        ${(data.inquiries_seller || []).length ? data.inquiries_seller.map((q) => `
          <div class="inquiry-item seller-inquiry">
            <div class="inquiry-head">
              <div><strong>${esc(q.buyer_name)}</strong> <span class="small muted">· ${esc(q.buyer_city || '城市未填')} · ${esc(fmtDate(q.created_at))}</span></div>
              <div class="chips"><span class="badge ${q.kind === 'intent' ? 'badge-accent' : 'badge-blue'}">${q.kind === 'intent' ? '意向' : '留言'}</span><span class="badge ${q.status === 'replied' ? 'badge-green' : 'badge-outline'}">${q.status === 'replied' ? '已回复' : '待回复'}</span></div>
            </div>
            <div class="small muted">来源：${esc(q.listing_category)} ${esc(q.listing_spec)} · ${esc(statusText(q.listing_status))}</div>
            <p class="inquiry-message">${esc(q.message)}${q.kind === 'intent' ? `（意向数量 ${q.intent_quantity ? `${esc(fmtNum(q.intent_quantity))} 吨` : '未填'}，意向价 ${q.intent_price ? `¥${esc(fmtNum(q.intent_price))}/吨` : '未填'}）` : ''}</p>
            <form class="inquiry-reply-form" data-inquiry-id="${q.id}">
              <div class="field"><label for="reply-${q.id}">回复买家</label><textarea id="reply-${q.id}" rows="2" maxlength="1000" placeholder="回复内容（至少 2 个字符）">${esc(q.seller_reply || '')}</textarea></div>
              <div class="inline-actions" style="margin-top:8px"><button type="submit" class="btn btn-primary btn-sm">${q.seller_reply ? '更新回复' : '发送回复'}</button>${q.replied_at ? `<span class="small muted">首次回复：${esc(fmtDateTime(q.replied_at))}</span>` : ''}</div>
            </form>
          </div>`).join('') : emptyState({ iconName: 'users', title: '还没有买家留言', text: '买家在货源详情页留言或表达意向后，会出现在这里。' })}
      </div>
    </div>
    <div class="panel" style="margin-top:16px">
      <div class="panel-head"><h3>${icon('history', 17)} 我发出的留言与意向</h3><span class="small muted">买家视角</span></div>
      <div class="panel-body">
        ${(data.inquiries_buyer || []).length ? data.inquiries_buyer.map((q) => `
          <div class="inquiry-item">
            <div class="inquiry-head"><div><strong>${esc(q.listing_category)} ${esc(q.listing_spec)}</strong> <span class="small muted">· 卖家 ${esc(q.seller_name)} · ${esc(fmtDate(q.created_at))}</span></div><span class="badge ${q.kind === 'intent' ? 'badge-accent' : 'badge-blue'}">${q.kind === 'intent' ? '意向' : '留言'}</span></div>
            <p class="inquiry-message">${esc(q.message)}</p>
            ${q.seller_reply ? `<div class="inquiry-reply"><strong>卖家回复：</strong>${esc(q.seller_reply)}<span class="small muted"> · ${esc(fmtDateTime(q.replied_at))}</span></div>` : '<div class="small muted">等待卖家回复</div>'}
            <div class="inline-actions" style="margin-top:8px"><a class="btn btn-ghost btn-sm" href="#/listings/${q.listing_id}">查看货源</a></div>
          </div>`).join('') : emptyState({ iconName: 'file', title: '还没有发出留言', text: '在货源详情页可以联系卖家、留言或表达意向。' })}
      </div>
    </div>`;

  const creditTab = `
    <div class="two-col">
      <div class="panel">
        <div class="panel-head"><h3>${icon('shield', 17)} 卖家信用自检</h3>${badge(`${credit.grade} 级 · ${credit.grade_label}`, credit.grade === 'A' ? 'badge-green' : credit.grade === 'B' ? 'badge-blue' : credit.grade === 'C' ? 'badge-amber' : 'badge-red')}</div>
        <div class="panel-body">
          <div class="credit-mini">
            <div class="score-ring" style="--score-deg:${esc(Math.round((credit.score / 100) * 360))}deg"><div class="score-ring-inner"><strong>${esc(credit.score)}</strong><span>信用分</span></div></div>
            <div>
              <div class="credit-grade">${esc(credit.grade)} 级 · ${esc(credit.grade_label)}</div>
              <div class="small muted">自检对象是“人与信息”，不是货。视频、编号、质保书照片不换算为信用加分。</div>
            </div>
          </div>
          <div class="breakdown-grid">
            <div class="breakdown-item"><span>基础分</span><strong>+${esc(credit.breakdown.base)}</strong></div>
            <div class="breakdown-item"><span>资料完整度</span><strong>+${esc(credit.breakdown.profile)}</strong></div>
            <div class="breakdown-item"><span>账号时长</span><strong>+${esc(credit.breakdown.age)}</strong></div>
            <div class="breakdown-item"><span>留言响应</span><strong>${credit.breakdown.response_bonus > 0 ? '+' : ''}${esc(credit.breakdown.response_bonus)}</strong></div>
            <div class="breakdown-item"><span>已核实违规</span><strong class="${credit.breakdown.violation_deduction ? 'text-red' : ''}">-${esc(credit.breakdown.violation_deduction)}</strong></div>
            <div class="breakdown-item"><span>观察名单扣分</span><strong class="${credit.breakdown.watch_deduction ? 'text-red' : ''}">-${esc(credit.breakdown.watch_deduction)}</strong></div>
          </div>
          <div class="indicator-grid" style="margin-top:14px">
            <div><span>已核实违规</span><strong>${esc(credit.indicators.violations_count)} 次</strong></div>
            <div><span>被拦截次数</span><strong>${esc(credit.indicators.blocked_count)} 次</strong></div>
            <div><span>平均响应时长</span><strong>${esc(hoursText(credit.indicators.response_hours))}</strong></div>
            <div><span>待回复留言</span><strong>${esc(credit.indicators.open_inquiries)} 条</strong></div>
            <div><span>观察名单</span><strong>${credit.indicators.watchlist ? '观察中' : '正常'}</strong></div>
            <div><span>重复图片</span><strong>${esc(credit.indicators.duplicate_images)} 张</strong></div>
            <div><span>近 30 天改价</span><strong>${esc(credit.indicators.price_changes_30d)} 次</strong></div>
            <div><span>资料完整度</span><strong>${esc(credit.breakdown.profile)} / 10</strong></div>
          </div>
          ${credit.indicators.watch_reasons.length ? `<div class="notice notice-warn" style="margin-top:14px"><div><strong>观察原因：</strong>${esc(credit.indicators.watch_reasons.join('；'))}</div></div>` : ''}
          <div class="notice notice-neutral" style="margin-top:12px">信用分与等级为平台规则测算展示，不构成平台担保或对货物质量的评价；信用只用于判断“人和信息”的可靠性。</div>
        </div>
      </div>
      <div class="stack">
        <div class="panel">
          <div class="panel-head"><h3>${icon('history', 17)} 违规与处置记录</h3><span class="small muted">被拦截、申诉与举报处理留痕</span></div>
          <div class="panel-body tight">
            ${(credit.events || []).length ? credit.events.map((e) => `
              <div class="list-row">
                <div class="list-main"><div class="list-title">${esc(e.detail || '违规记录')}</div><div class="list-sub">${e.listing_category ? `${esc(e.listing_category)} ${esc(e.listing_spec)} · ` : ''}${esc(fmtDateTime(e.created_at))}</div></div>
                <div class="inline-actions"><span class="badge badge-red">扣 ${esc(e.points)} 分</span></div>
              </div>`).join('') : '<div class="small muted">暂无已核实的违规记录。</div>'}
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><h3>${icon('sparkles', 17)} 信用改进提示</h3></div>
          <div class="panel-body">
            <ul class="tips-list">
              <li>资料完整度：保持注册资料、联系方式与货源描述完整；补充说明越具体，越不容易被举报“描述含糊”。</li>
              <li>行为一致性：避免短期重复发布高度相似货源、频繁改价或频繁改描述。</li>
              <li>价格合理性：按参考区间填写报价；低价务必写明原因；被拦截后如实补充说明，申诉记录也会留痕。</li>
              <li>履约反馈：及时回复买家留言与意向，减少失联；已核实违规会在信用档案中展示并扣分。</li>
              <li>素材可信度：图片自行拍摄、避免重复使用；平台不因视频、编号、质保书照片加分，伪造素材按违规处置。</li>
            </ul>
            <a class="btn btn-outline btn-sm" href="#/help" style="margin-top:10px">查看信用规则说明</a>
          </div>
        </div>
      </div>
    </div>`;

  const vipTab = `
    <div class="two-col">
      <div class="panel">
        <div class="panel-head"><h3>${icon('award', 17)} VIP 信息服务</h3>${vip.active ? badge('已开通', 'badge-green') : badge('未开通', 'badge-outline')}</div>
        <div class="panel-body">
          ${vip.active ? `<div class="notice notice-success" style="margin-bottom:12px">当前 VIP 有效期至 <strong>${esc(fmtDate(vip.expires_at))}</strong></div>` : '<div class="notice notice-neutral" style="margin-bottom:12px">当前为基础版：可同时发布 3 条货源，单次展示 30 天。</div>'}
          <div class="vip-benefits">
            <div class="vip-benefit"><strong>优先展示</strong><span>综合排序中获得小幅优先级，不绕过风险规则、不等于置顶。</span></div>
            <div class="vip-benefit"><strong>更多同时在售货源</strong><span>发布额度由 3 条提升至 20 条。</span></div>
            <div class="vip-benefit"><strong>更长展示周期</strong><span>单次上架有效期由 30 天延长至 90 天。</span></div>
            <div class="vip-benefit"><strong>数据统计</strong><span>查看自己货源的浏览、收藏、留言与联系方式查看次数。</span></div>
          </div>
          <div class="notice notice-neutral" style="margin-top:14px">VIP 是信息服务，不收取交易佣金，不收取保证金，不提供资金托管或担保。由平台运营线下确认后开通，平台不在线收款。</div>
          ${vip.pending_request ? `<div class="notice notice-warn" style="margin-top:12px">你有一条待审核的 VIP 申请（${esc(fmtDate(vip.pending_request.created_at))}）：${esc(vip.pending_request.note || '未填写说明')}。请等待平台运营线下确认后开通。</div>` : ''}
          ${vip.latest_request && !vip.pending_request ? `<div class="notice notice-neutral" style="margin-top:12px">最近一次申请：${esc(vip.latest_request.status === 'approved' ? '已通过' : vip.latest_request.status === 'rejected' ? '已驳回' : '待处理')}${vip.latest_request.review_note ? ` · ${esc(vip.latest_request.review_note)}` : ''}${vip.latest_request.reviewed_at ? ` · ${esc(fmtDate(vip.latest_request.reviewed_at))}` : ''}</div>` : ''}
          <button type="button" class="btn btn-primary" id="vip-apply-btn" style="margin-top:14px" ${vip.pending_request ? 'disabled' : ''}>${vip.active ? '申请续期 VIP' : '申请开通 VIP 信息服务'}</button>
        </div>
      </div>
      <div class="panel">
        <div class="panel-head"><h3>${icon('history', 17)} 货源数据统计</h3>${vip.active ? '' : '<span class="badge badge-outline">VIP 权益</span>'}</div>
        <div class="panel-body">
          ${vip.active && vip.stats ? `
            <div class="stat-grid" style="grid-template-columns:repeat(2,minmax(0,1fr))">
              <div class="stat-card"><span>累计浏览</span><strong>${esc(fmtNum(vip.stats.views, 0))}</strong></div>
              <div class="stat-card"><span>被收藏</span><strong>${esc(fmtNum(vip.stats.favorites, 0))}</strong></div>
              <div class="stat-card"><span>留言 / 意向</span><strong>${esc(fmtNum(vip.stats.inquiries, 0))}</strong></div>
              <div class="stat-card"><span>联系方式查看</span><strong>${esc(fmtNum(vip.stats.contacts, 0))}</strong></div>
              <div class="stat-card"><span>在售 / 总货源</span><strong>${esc(vip.stats.active_listings)} / ${esc(vip.stats.total_listings)}</strong></div>
            </div>` : `
            <div class="vip-locked">
              <div class="empty-icon">${icon('lock', 24)}</div>
              <h3>升级 VIP 查看数据统计</h3>
              <p>浏览、收藏、留言与联系方式查看次数属于 VIP 信息服务权益。基础版仍可正常发布货源、接收留言与查看信用面板。</p>
            </div>`}
        </div>
      </div>
    </div>`;

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/">首页</a><span>/</span><span>卖家中心</span></div>
      <div class="page-head">
        <div>
          <h1 class="page-title">卖家中心</h1>
          <p class="page-sub">发布与管理货源、查看买家留言、维护卖家信用与申请 VIP 信息服务。平台不参与交易、不代收代付、不担保交易。</p>
        </div>
        <div class="page-head-actions">
          <a class="btn btn-primary" href="#/seller/publish">${icon('plus', 15)} 发布新货源</a>
          ${state.user.isOperator ? '<a class="btn btn-outline" href="#/operator">运营台</a>' : ''}
        </div>
      </div>

      <div class="profile-card">
        <div class="profile-avatar">${esc(user.name.slice(0, 1))}</div>
        <div class="profile-main">
          <div class="profile-name">${esc(user.name)} ${badge(credit.grade === 'A' ? '信用 A 级' : `信用 ${credit.grade} 级`, credit.grade === 'A' ? 'badge-green' : credit.grade === 'B' ? 'badge-blue' : credit.grade === 'C' ? 'badge-amber' : 'badge-red')} ${vip.active ? badge('VIP', 'badge-accent') : ''}</div>
          <div class="profile-meta"><span>${icon('pin', 13)} ${esc(user.city || '城市未填')}</span><span>手机：${esc(user.phone)}</span><span>邮箱：${esc(user.email)}</span></div>
        </div>
        <div class="project-type-box">
          <label for="project-type-select">我的项目类型</label>
          <div class="inline-actions">
            <select id="project-type-select"><option value="relaxed" ${user.projectType === 'relaxed' ? 'selected' : ''}>宽松档（可看急售区）</option><option value="strict" ${user.projectType === 'strict' ? 'selected' : ''}>严格档（隐藏急售区）</option></select>
            <button type="button" class="btn btn-outline btn-sm" id="save-project-type">保存</button>
          </div>
          <span class="field-hint">严格档项目只展示常规合规货源；主动查看急售区需二次确认。</span>
        </div>
      </div>

      <div class="tabs" style="margin-top:20px">${tabsHtml}</div>
      ${tab === 'listings' ? listingsTab : tab === 'messages' ? messagesTab : tab === 'credit' ? creditTab : vipTab}
    </div>`;

  // 项目类型保存
  const saveTypeBtn = $('#save-project-type', el);
  if (saveTypeBtn) saveTypeBtn.addEventListener('click', async () => {
    const val = $('#project-type-select', el).value;
    setButtonBusy(saveTypeBtn, true, '保存中…');
    try {
      const res = await apiFetch('/account/project-type', { method: 'POST', body: { projectType: val } });
      if (val === 'strict') sessionStorage.removeItem('xj_urgent_risk_ack');
      toast(res.message || '项目类型已更新', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(saveTypeBtn, false); }
  });

  // 货源管理操作
  el.querySelectorAll('[data-offline-listing]').forEach((btn) => btn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '下架货源', message: '下架后货源不再公开展示，也不占用在售额度；之后可在“已下架/过期”中编辑并重新上架。确定下架吗？', confirmText: '下架', danger: true });
    if (!ok) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/listings/${btn.dataset.offlineListing}/offline`, { method: 'POST', body: {} });
      toast(res.message || '货源已下架', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  el.querySelectorAll('[data-appeal-listing]').forEach((btn) => btn.addEventListener('click', () => {
    openModal({
      title: '提交申诉说明',
      content: `
        <form id="appeal-form">
          <div class="notice notice-warn" style="margin-bottom:12px">说明会提交给平台运营复核。复核通过后恢复上架；未通过会维持下架并记入信用档案。请补充描述完整度、来源、低价原因等可核验信息。</div>
          <div class="field"><label for="appeal-text">申诉说明<span class="req">*</span></label><textarea id="appeal-text" rows="4" maxlength="500" placeholder="至少 10 个字符。例如：来源、入库记录、低价原因、状态说明、可看货方式等。"></textarea></div>
          <div class="form-actions"><button type="button" class="btn btn-outline" data-modal-close>取消</button><button type="submit" class="btn btn-primary" id="appeal-submit">提交申诉</button></div>
        </form>`,
      onMount({ layer, close }) {
        $('#appeal-form', layer).addEventListener('submit', async (e) => {
          e.preventDefault();
          const message = $('#appeal-text', layer).value.trim();
          if (message.length < 10) { toast('申诉说明至少 10 个字符', 'warn'); return; }
          const submit = $('#appeal-submit', layer);
          setButtonBusy(submit, true, '提交中…');
          try {
            const res = await apiFetch(`/listings/${btn.dataset.appealListing}/appeal`, { method: 'POST', body: { message } });
            toast(res.message || '申诉已提交', 'success');
            close();
            refreshView();
          } catch (err) { handleError(err); setButtonBusy(submit, false); }
        });
      }
    });
  }));

  // 回复留言
  el.querySelectorAll('.inquiry-reply-form').forEach((form) => form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = form.dataset.inquiryId;
    const textarea = form.querySelector('textarea');
    const reply = textarea.value.trim();
    if (reply.length < 2) { toast('回复内容至少 2 个字符', 'warn'); return; }
    const btn = form.querySelector('button[type="submit"]');
    setButtonBusy(btn, true, '发送中…');
    try {
      const res = await apiFetch(`/inquiries/${id}/reply`, { method: 'POST', body: { reply } });
      toast(res.message || '回复已发送', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));

  // VIP 申请
  const vipBtn = $('#vip-apply-btn', el);
  if (vipBtn) vipBtn.addEventListener('click', () => {
    openModal({
      title: '申请 VIP 信息服务',
      content: `
        <form id="vip-form">
          <div class="notice notice-neutral" style="margin-bottom:12px">VIP 是信息服务：优先展示、更多同时在售货源、更长展示周期和数据统计。不收取交易佣金、保证金，不提供资金托管或担保；由平台运营线下确认后开通。</div>
          <div class="field"><label for="vip-note">申请说明</label><textarea id="vip-note" rows="3" maxlength="300" placeholder="例如：计划增加发布数量，希望查看浏览与留言数据。"></textarea></div>
          <div class="form-actions"><button type="button" class="btn btn-outline" data-modal-close>取消</button><button type="submit" class="btn btn-primary" id="vip-submit">提交申请</button></div>
        </form>`,
      onMount({ layer, close }) {
        $('#vip-form', layer).addEventListener('submit', async (e) => {
          e.preventDefault();
          const submit = $('#vip-submit', layer);
          setButtonBusy(submit, true, '提交中…');
          try {
            const res = await apiFetch('/seller/vip-apply', { method: 'POST', body: { note: $('#vip-note', layer).value.trim() } });
            toast(res.message || 'VIP 申请已提交', 'success');
            close();
            refreshView();
          } catch (err) { handleError(err); setButtonBusy(submit, false); }
        });
      }
    });
  });

  return { el, title: '卖家中心 · 寻建' };
}
