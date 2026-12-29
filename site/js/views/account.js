import { apiFetch } from '../api.js';
import {
  esc, fmtDate, fmtNum, icon, $, $$, toast, handleError, refreshView, setButtonBusy,
  roleLabel, statusBadge, notice, emptyState, badge, clueKindLabel, initials
} from '../ui.js';

function enterpriseStatusBanner(ent, membership) {
  if (ent.status === 'pending_review') {
    return notice('warn', `<strong>企业正在等待平台审核：</strong>「${esc(ent.name)}」的企业功能将在管理员审核通过后开放。审核期间不能发布项目、维护货源、邀请成员或使用企业共享数据。`);
  }
  if (ent.status === 'rejected') {
    return notice('danger', `<strong>企业注册被驳回：</strong>${esc(ent.rejectReason || '请取消后重新提交')}。取消注册后账号将恢复为个人身份，可重新创建企业。`);
  }
  if (membership && membership.status === 'rejected') {
    return notice('danger', '<strong>企业负责人身份未通过：</strong>请联系平台管理员或取消企业注册后重新申请。');
  }
  return '';
}

export async function accountView() {
  const data = await apiFetch('/account/overview');
  const user = data.user;
  const membership = user.membership;
  const enterprise = user.enterprise;
  const isAdmin = user.isAdmin;
  const el = document.createElement('div');
  el.className = 'page';
  const app = data.latestAdminApplication;
  const canApplyAdmin = !isAdmin && !membership;
  const canApplyAgain = app && ['rejected', 'revoked'].includes(app.status);

  const invitationCard = data.invitations.length ? `
    <div class="panel">
      <div class="panel-head"><h3>${icon('users', 17)} 收到的企业邀请</h3><span class="small muted">${data.invitations.length} 条待处理</span></div>
      <div class="panel-body">
        ${data.invitations.map((inv) => `
          <div class="request-card">
            <div class="request-title">${esc(inv.enterprise_name)} <span class="badge badge-outline">${esc(inv.enterprise_city || '城市未填')}</span></div>
            <div class="request-text">${esc(inv.note || '企业邀请你加入并成为企业负责人。')}</div>
            <div class="request-text small">邀请人：${esc(inv.inviter_name)} · ${esc(fmtDate(inv.created_at))}</div>
            <div class="inline-actions" style="margin-top:10px">
              <button class="btn btn-primary btn-sm" type="button" data-invite-accept="${inv.id}">接受邀请</button>
              <button class="btn btn-outline btn-sm" type="button" data-invite-reject="${inv.id}">拒绝</button>
            </div>
          </div>`).join('')}
        <p class="small muted" style="margin-top:10px">接受邀请后你将成为该企业负责人，可共享企业项目、供应商、货源、报价、锁定与线索记录。管理员账号不能加入企业。</p>
      </div>
    </div>` : '';

  const joinRequestsCard = data.joinRequests.length ? `
    <div class="panel">
      <div class="panel-head"><h3>${icon('building', 17)} 我的加入申请</h3></div>
      <div class="panel-body">
        ${data.joinRequests.map((jr) => `
          <div class="request-card">
            <div class="request-title">${esc(jr.enterprise_name)} <span class="badge badge-amber">等待企业负责人审批</span></div>
            <div class="request-text">${esc(jr.message || '申请加入并成为企业负责人')}</div>
            <div class="request-text small">提交时间：${esc(fmtDate(jr.created_at))}</div>
            <div class="inline-actions" style="margin-top:10px"><button class="btn btn-outline btn-sm" type="button" data-cancel-join="${jr.id}">取消申请</button></div>
          </div>`).join('')}
      </div>
    </div>` : '';

  const enterpriseSection = (() => {
    if (isAdmin) {
      return `<div class="card card-pad">${notice('info', '<strong>管理员账号：</strong>管理员是叠加在个人账号上的平台审核权限，保留个人项目、信用线索等个人能力，但不能创建企业、加入企业或接受企业邀请。')}
        <div class="inline-actions" style="margin-top:14px"><a class="btn btn-primary btn-sm" href="#/admin">进入平台工作台</a><a class="btn btn-outline btn-sm" href="#/projects/new">以个人名义发布项目</a></div></div>`;
    }
    if (membership && enterprise) {
      const active = membership.active;
      return `
        <div class="panel">
          <div class="panel-head"><h3>${icon('building', 17)} 我的企业身份</h3>${statusBadge(enterprise.status, 'enterprise')}</div>
          <div class="panel-body">
            ${enterpriseStatusBanner(enterprise, membership)}
            <div class="kv-list">
              <div class="kv-row"><span class="kv-label">企业名称</span><span class="kv-value"><strong>${esc(enterprise.name)}</strong></span></div>
              <div class="kv-row"><span class="kv-label">所在城市</span><span class="kv-value">${esc(enterprise.city || '—')}</span></div>
              <div class="kv-row"><span class="kv-label">统一社会信用代码</span><span class="kv-value">${esc(enterprise.creditCode)}</span></div>
              <div class="kv-row"><span class="kv-label">我的身份</span><span class="kv-value">${membership.primary ? '<span class="badge badge-amber">第一负责人</span>' : '<span class="badge badge-green">企业负责人</span>'} · ${esc(enterprise.status === 'active' && membership.status === 'active' ? '已生效' : '未生效')}</span></div>
              <div class="kv-row"><span class="kv-label">加入时间</span><span class="kv-value">${esc(fmtDate(membership.joinedAt || ''))}</span></div>
            </div>
            <div class="inline-actions" style="margin-top:14px">
              <a class="btn btn-outline btn-sm" href="#/enterprise">进入企业中心</a>
              ${active && enterprise.status === 'active' ? `<a class="btn btn-outline btn-sm" href="#/projects/new">以企业名义发布项目</a>` : ''}
            </div>
            ${!active && membership.primary && enterprise.createdBy === user.id ? `
              <div class="inline-actions" style="margin-top:12px">
                <button class="btn btn-danger-ghost btn-sm" type="button" id="cancel-enterprise-btn">取消企业注册，恢复个人身份</button>
              </div>` : ''}
            ${active ? (membership.primary ? `<div class="notice notice-neutral" style="margin-top:14px">你是第一负责人。退出企业前，请先到企业中心将第一负责人转交给其他企业负责人。</div>` : `
              <div class="divider"></div>
              <h4 style="font-size:14px;color:var(--ink)">退出企业</h4>
              <p class="small muted" style="margin-top:4px">退出申请需由其他企业负责人审批；通过后恢复个人身份，原企业共享数据不随个人带走。</p>
              ${data.exitRequests.length ? data.exitRequests.map((er) => `
                <div class="request-card" style="margin-top:10px">
                  <div class="request-title">退出申请待审批 <span class="badge badge-amber">${esc(er.enterprise_name)}</span></div>
                  <div class="request-text">${esc(er.reason || '未填写退出说明')} · ${esc(fmtDate(er.created_at))}</div>
                  <div class="inline-actions" style="margin-top:8px"><button class="btn btn-outline btn-sm" type="button" data-cancel-exit="${er.id}">取消退出申请</button></div>
                </div>`).join('') : `
                <form id="exit-form" class="inline-form" style="margin-top:10px">
                  <div class="field">
                    <label for="exit-reason">退出说明</label>
                    <input id="exit-reason" type="text" maxlength="300" placeholder="例如：工作调整，不再负责该企业业务">
                  </div>
                  <div class="inline-actions"><button class="btn btn-outline btn-sm" type="submit" id="exit-submit">申请退出企业</button></div>
                </form>`}
              </div>`): ''}
          </div>
        </div>`;
    }
    return `
      <div class="stack">
        ${invitationCard}
        ${joinRequestsCard}
        <div class="form-card">
          <h3>${icon('building', 16)} 创建企业</h3>
          <p>创建后你成为第一负责人，企业需等待平台审核。通过后企业功能开放，企业负责人共享项目、供应商、货源、报价、锁定与线索记录。审核前请保持本页状态。</p>
          <form id="create-enterprise-form" class="form-grid">
            <div class="field">
              <label for="ce-name">企业名称<span class="req">*</span></label>
              <input id="ce-name" type="text" maxlength="60" placeholder="与营业执照一致">
            </div>
            <div class="field">
              <label for="ce-code">统一社会信用代码<span class="req">*</span></label>
              <input id="ce-code" type="text" maxlength="32" placeholder="6-32 位数字或字母">
            </div>
            <div class="field">
              <label for="ce-city">所在城市</label>
              <input id="ce-city" type="text" maxlength="30" placeholder="例如：杭州">
            </div>
            <div class="field">
              <label for="ce-contact">联系人</label>
              <input id="ce-contact" type="text" maxlength="30" value="${esc(user.name)}">
            </div>
            <div class="field">
              <label for="ce-phone">联系电话</label>
              <input id="ce-phone" type="tel" maxlength="20" value="${esc(user.phone || '')}">
            </div>
            <div class="field" style="justify-content:flex-end">
              <button class="btn btn-primary" type="submit" id="ce-submit">提交企业审核</button>
            </div>
          </form>
        </div>
        <div class="form-card">
          <h3>${icon('users', 16)} 申请加入企业</h3>
          <p>填写已通过审核企业的名称与统一社会信用代码，提交后由该企业任一已生效负责人审批。加入后成为企业负责人，原个人身份保留账号；必须先退出当前企业才能申请其他企业。</p>
          <form id="join-enterprise-form" class="form-grid">
            <div class="field">
              <label for="je-name">企业名称<span class="req">*</span></label>
              <input id="je-name" type="text" maxlength="60">
            </div>
            <div class="field">
              <label for="je-code">统一社会信用代码<span class="req">*</span></label>
              <input id="je-code" type="text" maxlength="32">
            </div>
            <div class="field full">
              <label for="je-message">申请说明</label>
              <textarea id="je-message" rows="2" maxlength="300" placeholder="例如：负责宁波区域防水材料供应维护"></textarea>
            </div>
            <div class="field full"><button class="btn btn-primary" type="submit" id="je-submit">提交加入申请</button></div>
          </form>
        </div>
      </div>`;
  })();

  const adminSection = isAdmin ? '' : `
    <div class="form-card">
      <h3>${icon('shield', 16)} 平台管理员申请</h3>
      ${membership ? `<p>你当前已关联企业。管理员不能创建或加入企业，请先退出企业（第一负责人需先转交）后再申请。</p>` : app && app.status === 'pending' ? `
        <div class="notice notice-warn" style="margin-top:8px"><strong>申请审批中：</strong>提交于 ${esc(fmtDate(app.created_at))}，请等待总管理审批。</div>
        <p class="small muted" style="margin-top:8px">${esc(app.reason || '')}</p>` : `
        ${app ? `<div class="notice notice-${app.status === 'approved' ? 'success' : 'neutral'}" style="margin-top:8px">上次申请：${esc(app.status === 'rejected' ? '已驳回' : app.status === 'revoked' ? '管理员权限已被撤销' : '已处理')}${app.review_note ? ` · ${esc(app.review_note)}` : ''}${app.reviewed_at ? ` · ${esc(fmtDate(app.reviewed_at))}` : ''}</div>` : ''}
        <p>个人账号可申请成为平台管理员，由总管理审批。管理员保留个人项目、信用线索等能力，但不能加入或创建企业。被驳回或撤销后可重新申请。</p>
        <form id="admin-apply-form" style="margin-top:10px">
          <div class="field">
            <label for="admin-apply-reason">申请说明</label>
            <textarea id="admin-apply-reason" rows="3" maxlength="500" placeholder="简单说明你希望参与的审核工作">${esc(canApplyAgain && app ? app.reason || '' : '')}</textarea>
          </div>
          <div class="inline-actions" style="margin-top:10px"><button class="btn btn-outline btn-sm" type="submit" id="admin-apply-submit">提交管理员申请</button></div>
        </form>`}
    </div>`;

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/">首页</a><span>/</span><span>个人中心</span></div>
      <div class="page-head">
        <div>
          <h1 class="page-title">个人中心</h1>
          <p class="page-sub">管理个人身份、企业协作、管理员申请与提交记录。企业共享工作区中的项目与货源由企业负责人共同维护，记录保留创建人。</p>
        </div>
        <div class="page-head-actions">
          ${isAdmin ? `<a class="btn btn-outline" href="#/admin">${icon('shield', 15)} 平台工作台</a>` : ''}
          ${membership ? `<a class="btn btn-outline" href="#/enterprise">${icon('building', 15)} 企业中心</a>` : ''}
          <button class="btn btn-outline" type="button" data-logout>退出登录</button>
        </div>
      </div>

      <div class="profile-card">
        <div class="profile-avatar">${esc(initials(user.name))}</div>
        <div class="profile-main">
          <div class="profile-name">${esc(user.name)} ${badge(roleLabel(user), isAdmin ? (user.isSuperAdmin ? 'badge-purple' : 'badge-blue') : membership && membership.active ? 'badge-green' : 'badge-outline')}</div>
          <div class="profile-meta">
            <span>${icon('pin', 13)} ${esc(user.city || '城市未填')}</span>
            <span>手机：${esc(user.phone)}</span>
            <span>邮箱：${esc(user.email)}</span>
            <span>注册于 ${esc(fmtDate(user.createdAt))}</span>
          </div>
        </div>
        <a class="btn btn-outline btn-sm" href="#/projects/new">${icon('plus', 14)} 发布项目</a>
      </div>

      <div class="two-col" style="margin-top:18px">
        <div class="stack">
          ${enterpriseSection}
        </div>
        <div class="stack">
          ${adminSection}
          <div class="panel">
            <div class="panel-head"><h3>${icon('file', 17)} 我的项目</h3><span class="small muted">${data.myProjects.length} 个</span></div>
            <div class="panel-body tight">
              ${data.myProjects.length ? data.myProjects.map((p) => `
                <div class="list-row">
                  <div class="list-main">
                    <a class="list-title" href="#/projects/${p.id}">${esc(p.title)}</a>
                    <div class="list-sub">${esc(p.city || '—')} · ${esc(p.stage || '—')} · ${esc(p.enterprise_name || '个人')} · 创建于 ${esc(fmtDate(p.created_at))}</div>
                  </div>
                  <div class="inline-actions">${statusBadge(p.status, 'project')}<a class="btn btn-ghost btn-sm" href="#/projects/${p.id}">查看</a></div>
                </div>`).join('') : emptyState({
                  iconName: 'building', title: '还没有项目',
                  text: '发布项目需求后，等待平台人工核验即可上线。',
                  action: '<a class="btn btn-primary btn-sm" href="#/projects/new">发布项目需求</a>'
                })}
            </div>
          </div>

          ${membership && membership.active ? `
          <div class="panel">
            <div class="panel-head"><h3>${icon('users', 17)} 本企业报价记录</h3><span class="small muted">${data.myQuotes.length} 条</span></div>
            <div class="panel-body tight">
              ${data.myQuotes.length ? data.myQuotes.map((q) => `
                <div class="list-row">
                  <div class="list-main">
                    <a class="list-title" href="#/projects/${q.project_id}">${esc(q.project_title)} · ${esc(q.material_name)}</a>
                    <div class="list-sub">报价 ¥${esc(fmtNum(q.price))}/${esc(q.material_unit)} · 数量 ${esc(fmtNum(q.quantity))} ${esc(q.material_unit)} · 更新于 ${esc(fmtDate(q.updated_at || q.created_at))}</div>
                  </div>
                  <div class="inline-actions">${statusBadge(q.project_status, 'project')}</div>
                </div>`).join('') : emptyState({ iconName: 'file', title: '还没有报价记录', text: '在已上线项目的材料下用本企业已核验货源提交报价。' })}
            </div>
          </div>` : ''}

          <div class="panel">
            <div class="panel-head"><h3>${icon('history', 17)} 我提交的线索</h3><span class="small muted">${data.myClues.length} 条</span></div>
            <div class="panel-body tight">
              ${data.myClues.length ? data.myClues.map((c) => `
                <div class="list-row">
                  <div class="list-main">
                    <div class="list-title">${esc(c.title)}</div>
                    <div class="list-sub">${esc(c.enterprise_name || '未关联企业')} · ${esc(clueKindLabel(c.kind))} · ${esc(fmtDate(c.created_at))}${c.admin_note ? ` · ${esc(c.admin_note)}` : ''}</div>
                  </div>
                  <div class="inline-actions">${statusBadge(c.status, 'clue')}</div>
                </div>`).join('') : emptyState({ iconName: 'shield', title: '还没有线索记录', text: '在企业信用档案页可以提交举报或更新线索，由平台管理员核验后入档。' })}
            </div>
          </div>
        </div>
      </div>
    </div>`;

  const bind = (selector, event, fn) => {
    const node = $(selector, el);
    if (node) node.addEventListener(event, fn);
  };

  // 邀请
  $$('[data-invite-accept]', el).forEach((btn) => btn.addEventListener('click', async () => {
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/account/invitations/${btn.dataset.inviteAccept}/accept`, { method: 'POST', body: {} });
      toast(res.message || '已接受企业邀请', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  $$('[data-invite-reject]', el).forEach((btn) => btn.addEventListener('click', async () => {
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/account/invitations/${btn.dataset.inviteReject}/reject`, { method: 'POST', body: {} });
      toast(res.message || '已拒绝企业邀请', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));

  // 取消加入 / 退出申请
  $$('[data-cancel-join]', el).forEach((btn) => btn.addEventListener('click', async () => {
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/account/join-requests/${btn.dataset.cancelJoin}/cancel`, { method: 'POST', body: {} });
      toast(res.message || '已取消加入申请', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  $$('[data-cancel-exit]', el).forEach((btn) => btn.addEventListener('click', async () => {
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/account/exit-requests/${btn.dataset.cancelExit}/cancel`, { method: 'POST', body: {} });
      toast(res.message || '已取消退出申请', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));

  // 取消企业注册
  bind('#cancel-enterprise-btn', 'click', async (e) => {
    const btn = e.currentTarget;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch('/account/enterprise/cancel', { method: 'POST', body: { enterpriseId: enterprise.id } });
      toast(res.message || '已取消企业注册', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  });

  // 创建企业
  bind('#create-enterprise-form', 'submit', async (e) => {
    e.preventDefault();
    const name = $('#ce-name', el).value.trim();
    const credit_code = $('#ce-code', el).value.trim();
    const city = $('#ce-city', el).value.trim();
    const contact_name = $('#ce-contact', el).value.trim();
    const contact_phone = $('#ce-phone', el).value.trim();
    if (name.length < 2) { toast('请填写正确的企业名称', 'warn'); return; }
    if (!/^[0-9A-Za-z]{6,32}$/.test(credit_code)) { toast('统一社会信用代码应为 6-32 位数字或字母', 'warn'); return; }
    if (contact_phone && !/^1[3-9]\d{9}$/.test(contact_phone)) { toast('请输入正确的联系电话', 'warn'); return; }
    const btn = $('#ce-submit', el);
    setButtonBusy(btn, true, '提交中…');
    try {
      const res = await apiFetch('/account/enterprise/create', { method: 'POST', body: { name, credit_code, city, contact_name, contact_phone } });
      toast(res.message || '企业已创建，等待平台审核', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  });

  // 申请加入企业
  bind('#join-enterprise-form', 'submit', async (e) => {
    e.preventDefault();
    const name = $('#je-name', el).value.trim();
    const credit_code = $('#je-code', el).value.trim();
    const message = $('#je-message', el).value.trim();
    if (!name || !credit_code) { toast('请填写企业名称和统一社会信用代码', 'warn'); return; }
    const btn = $('#je-submit', el);
    setButtonBusy(btn, true, '提交中…');
    try {
      const res = await apiFetch('/account/enterprise/join', { method: 'POST', body: { name, credit_code, message } });
      toast(res.message || '加入申请已提交', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  });

  // 退出企业
  bind('#exit-form', 'submit', async (e) => {
    e.preventDefault();
    const reason = $('#exit-reason', el).value.trim();
    const btn = $('#exit-submit', el);
    setButtonBusy(btn, true, '提交中…');
    try {
      const res = await apiFetch('/account/enterprise/exit', { method: 'POST', body: { reason } });
      toast(res.message || '退出申请已提交', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  });

  // 管理员申请
  bind('#admin-apply-form', 'submit', async (e) => {
    e.preventDefault();
    const reason = $('#admin-apply-reason', el).value.trim();
    const btn = $('#admin-apply-submit', el);
    setButtonBusy(btn, true, '提交中…');
    try {
      const res = await apiFetch('/account/admin-apply', { method: 'POST', body: { reason } });
      toast(res.message || '管理员申请已提交', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  });

  return { el, title: '个人中心 · 寻建' };
}
