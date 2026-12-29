import { state } from '../store.js';
import { apiFetch, uploadFile } from '../api.js';
import {
  esc, fmtNum, fmtDate, icon, $, $$, toast, handleError, refreshView, setButtonBusy,
  openModal, confirmDialog, badge, statusBadge, sourceTypeLabel, sourceTypeBadge, qualityBadge, qualityLabel,
  notice, emptyState, progressBar
} from '../ui.js';

function dictUnits() {
  return (state.bootstrap && state.bootstrap.dictionaries && state.bootstrap.dictionaries.units)
    || ['吨', '卷', '米', '平方米', '立方米', '套', '件', '根', '张', '个', '块', '只', '樘', '台'];
}

function resultPage(html, title) {
  const el = document.createElement('div');
  el.className = 'page';
  el.innerHTML = `<div class="container page-narrow">${html}</div>`;
  return { el, title };
}

function openSupplierModal({ supplier, onDone }) {
  const isEdit = Boolean(supplier);
  openModal({
    title: isEdit ? '编辑供应商资料' : '新增供应商',
    size: 'modal-lg',
    content: `
      <form id="supplier-modal-form">
        <div class="notice notice-info" style="margin-bottom:14px">供应商资料提交后进入平台人工核验。${isEdit ? '修改已核验供应商会重新进入待核验状态，核验期间其名下货源暂不对外展示与匹配。' : '通过核验后才能为该供应商新增货源。'}</div>
        <div class="form-grid">
          <div class="field">
            <label for="sup-name">供应商名称<span class="req">*</span></label>
            <input id="sup-name" type="text" maxlength="60" value="${esc(supplier ? supplier.name : '')}" placeholder="例如：筑诚钢材杭州仓">
          </div>
          <div class="field">
            <label for="sup-city">所在城市</label>
            <input id="sup-city" type="text" maxlength="30" value="${esc(supplier ? supplier.city : '')}" placeholder="例如：杭州">
          </div>
          <div class="field full">
            <label for="sup-categories">主营品类<span class="req">*</span></label>
            <input id="sup-categories" type="text" maxlength="300" value="${esc(supplier ? (supplier.categories || []).join('，') : '')}" placeholder="多个品类用逗号分隔，例如：螺纹钢，钢结构">
            <span class="field-hint">至少填写一个品类，最多 12 个。</span>
          </div>
          <div class="field">
            <label for="sup-capacity">供应能力</label>
            <input id="sup-capacity" type="text" maxlength="80" value="${esc(supplier ? supplier.capacity : '')}" placeholder="例如：月供 2000 吨，常备现货">
          </div>
          <div class="field">
            <label for="sup-certs">资质认证</label>
            <input id="sup-certs" type="text" maxlength="300" value="${esc(supplier ? (supplier.certifications || []).join('，') : '')}" placeholder="多个用逗号分隔，例如：营业执照，ISO9001 质量管理体系">
          </div>
          <div class="field">
            <label for="sup-contact">联系人</label>
            <input id="sup-contact" type="text" maxlength="30" value="${esc(supplier ? supplier.contact_name : state.user.name)}">
          </div>
          <div class="field">
            <label for="sup-phone">联系电话</label>
            <input id="sup-phone" type="tel" maxlength="20" value="${esc(supplier ? supplier.contact_phone : state.user.phone || '')}">
          </div>
          <div class="field full">
            <label for="sup-desc">供应说明</label>
            <textarea id="sup-desc" rows="3" maxlength="500" placeholder="仓库位置、加工能力、配送范围、检测材料等">${esc(supplier ? supplier.description : '')}</textarea>
          </div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn btn-outline" data-modal-close>取消</button>
          <button type="submit" class="btn btn-primary" id="sup-submit">${isEdit ? '保存并重新提交核验' : '提交供应商核验'}</button>
        </div>
      </form>`,
    onMount({ layer, close }) {
      $('#supplier-modal-form', layer).addEventListener('submit', async (e) => {
        e.preventDefault();
        const body = {
          name: $('#sup-name', layer).value.trim(),
          city: $('#sup-city', layer).value.trim(),
          categories: $('#sup-categories', layer).value.split(/[,，、]/).map((s) => s.trim()).filter(Boolean),
          capacity: $('#sup-capacity', layer).value.trim(),
          certifications: $('#sup-certs', layer).value.split(/[,，、]/).map((s) => s.trim()).filter(Boolean),
          contact_name: $('#sup-contact', layer).value.trim(),
          contact_phone: $('#sup-phone', layer).value.trim(),
          description: $('#sup-desc', layer).value.trim()
        };
        if (body.name.length < 2) { toast('请填写供应商名称（至少 2 个字符）', 'warn'); return; }
        if (!body.categories.length) { toast('请至少填写一个主营品类', 'warn'); return; }
        const btn = $('#sup-submit', layer);
        setButtonBusy(btn, true, '提交中…');
        try {
          const res = await apiFetch(isEdit ? `/suppliers/${supplier.id}` : '/suppliers', { method: isEdit ? 'PUT' : 'POST', body });
          toast(res.message || '供应商资料已提交核验', 'success');
          close();
          if (onDone) onDone();
        } catch (err) { handleError(err); setButtonBusy(btn, false); }
      });
    }
  });
}

function openOfferModal({ offer, suppliers, units, onDone, fromQueryEdit }) {
  const activeSuppliers = suppliers.filter((s) => s.status === 'active');
  if (!activeSuppliers.length) {
    toast('请先添加供应商并通过平台核验，再新增货源', 'warn');
    return;
  }
  const isEdit = Boolean(offer);
  let images = (offer && Array.isArray(offer.images)) ? offer.images.map((id) => ({ id, name: `已有图片 #${id}` })) : [];
  const unitList = units.includes(offer && offer.unit) ? units : [offer && offer.unit, ...units].filter(Boolean);

  const content = document.createElement('div');
  content.innerHTML = `
    <form id="offer-modal-form">
      <div class="notice notice-info" style="margin-bottom:14px">货源提交或修改后进入平台人工核验，通过后才在货源大厅与智能匹配展示。${isEdit ? '编辑已上线货源会重新进入待核验状态。' : ''}</div>
      <div class="form-grid">
        <div class="field">
          <label for="off-supplier">供应商<span class="req">*</span></label>
          <select id="off-supplier">
            ${activeSuppliers.map((s) => `<option value="${s.id}" ${offer && offer.supplier_id === s.id ? 'selected' : ''}>${esc(s.name)} · ${esc(s.city || '城市未填')}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="off-material">材料名称<span class="req">*</span></label>
          <input id="off-material" type="text" maxlength="60" value="${esc(offer ? offer.material : '')}" placeholder="例如：螺纹钢">
        </div>
        <div class="field">
          <label for="off-spec">规格型号<span class="req">*</span></label>
          <input id="off-spec" type="text" maxlength="80" value="${esc(offer ? offer.spec : '')}" placeholder="例如：HRB400 Φ12-Φ25">
        </div>
        <div class="field">
          <label for="off-source">货源类型<span class="req">*</span></label>
          <select id="off-source">
            <option value="normal" ${(!offer || offer.source_type === 'normal') ? 'selected' : ''}>常规货源</option>
            <option value="urgent" ${offer && offer.source_type === 'urgent' ? 'selected' : ''}>急售货</option>
            <option value="economy" ${offer && offer.source_type === 'economy' ? 'selected' : ''}>经济型</option>
          </select>
        </div>
        <div class="field">
          <label for="off-qty">月供数量<span class="req">*</span></label>
          <input id="off-qty" type="number" step="0.0001" min="0.0001" value="${esc(offer ? offer.monthly_qty : '')}">
        </div>
        <div class="field">
          <label for="off-unit">单位<span class="req">*</span></label>
          <select id="off-unit">${unitList.map((u) => `<option value="${esc(u)}" ${(offer ? offer.unit : '吨') === u ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select>
        </div>
        <div class="field">
          <label for="off-price">报价（元/${esc(offer ? offer.unit : '单位')}）<span class="req">*</span></label>
          <input id="off-price" type="number" step="0.01" min="0.0001" value="${esc(offer ? offer.price : '')}">
        </div>
        <div class="field">
          <label for="off-cost">申报成本（内部参考）</label>
          <input id="off-cost" type="number" step="0.01" min="0" value="${esc(offer && offer.cost !== null && offer.cost !== undefined ? offer.cost : '')}">
          <span class="field-hint">不对外展示；用于价格提示兜底参考。</span>
        </div>
        <div class="field">
          <label for="off-lead">交期（天）</label>
          <input id="off-lead" type="number" step="1" min="0" max="365" value="${esc(offer ? offer.lead_days : 0)}">
        </div>
        <div class="field">
          <label for="off-grade">质量等级<span class="req">*</span></label>
          <select id="off-grade">
            <option value="A" ${offer && offer.quality_grade === 'A' ? 'selected' : ''}>A 级</option>
            <option value="B" ${(!offer || offer.quality_grade === 'B') ? 'selected' : ''}>B 级</option>
            <option value="C" ${offer && offer.quality_grade === 'C' ? 'selected' : ''}>C 级</option>
          </select>
        </div>
        <div class="field full">
          <label for="off-note">货源备注</label>
          <textarea id="off-note" rows="3" maxlength="800" placeholder="批次、含税、运费、交付范围等">${esc(offer ? offer.note : '')}</textarea>
          <div class="inline-actions" style="margin-top:6px">
            <button type="button" class="btn btn-outline btn-xs" id="polish-note-btn">${icon('sparkles', 13)} AI 润色描述</button>
            <span class="field-hint">只润色表达，不修改数字、价格、规格或资质；润色后仍需人工确认。</span>
          </div>
        </div>
      </div>
      <div id="urgent-fields" class="form-grid" style="margin-top:14px">
        <div class="field full"><div class="notice notice-warn" style="margin:0">急售货源必须填写原因、批次、仓库、生产日期、使用限制与检测说明；高安全项目会自动屏蔽急售与经济型货源。</div></div>
        <div class="field"><label for="off-urgent-reason">急售原因<span class="req">*</span></label><input id="off-urgent-reason" type="text" maxlength="200" value="${esc(offer ? offer.urgent_reason : '')}"></div>
        <div class="field"><label for="off-batch">批次<span class="req">*</span></label><input id="off-batch" type="text" maxlength="80" value="${esc(offer ? offer.batch : '')}"></div>
        <div class="field"><label for="off-warehouse">仓库<span class="req">*</span></label><input id="off-warehouse" type="text" maxlength="80" value="${esc(offer ? offer.warehouse : '')}"></div>
        <div class="field"><label for="off-prod-date">生产日期<span class="req">*</span></label><input id="off-prod-date" type="text" maxlength="30" value="${esc(offer ? offer.production_date : '')}" placeholder="例如：2026-10-15"></div>
        <div class="field full"><label for="off-usage">使用限制<span class="req">*</span></label><input id="off-usage" type="text" maxlength="200" value="${esc(offer ? offer.usage_limit : '')}" placeholder="例如：仅限非承重结构"></div>
        <div class="field full"><label for="off-inspection">检测说明<span class="req">*</span></label><textarea id="off-inspection" rows="2" maxlength="300" placeholder="自检报告、检测批次或所附材料说明">${esc(offer ? offer.inspection_note : '')}</textarea></div>
      </div>
      <div class="field" style="margin-top:14px">
        <label>货源实物图片（最多 5 张，单张不超过 5MB）</label>
        <input id="off-images-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple>
        <div class="small muted" id="image-upload-hint"></div>
        <div class="image-list" id="offer-image-list"></div>
        <span class="field-hint">图片为人工图文核对材料，不代表平台质量担保。</span>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-outline" data-modal-close>取消</button>
        <button type="submit" class="btn btn-primary" id="off-submit">${isEdit ? '保存并重新提交核验' : '提交货源核验'}</button>
      </div>
    </form>`;

  const modal = openModal({
    title: isEdit ? '编辑货源' : '新增货源',
    size: 'modal-lg',
    content,
    onMount({ layer, close }) {
      const sourceSelect = $('#off-source', layer);
      const urgentBox = $('#urgent-fields', layer);
      const toggleUrgent = () => { urgentBox.style.display = sourceSelect.value === 'urgent' ? '' : 'none'; };
      toggleUrgent();
      sourceSelect.addEventListener('change', toggleUrgent);

      const listEl = $('#offer-image-list', layer);
      const renderImages = () => {
        listEl.innerHTML = images.length ? images.map((im) => `<span class="image-chip">${esc(im.name)} <button type="button" data-remove-image="${im.id}" aria-label="移除图片">×</button></span>`).join('') : '<span class="small muted">暂无图片</span>';
      };
      renderImages();
      listEl.addEventListener('click', (ev) => {
        const btn = ev.target.closest('[data-remove-image]');
        if (!btn) return;
        const id = Number(btn.dataset.removeImage);
        images = images.filter((im) => Number(im.id) !== id);
        renderImages();
      });

      const fileInput = $('#off-images-input', layer);
      fileInput.addEventListener('change', async () => {
        const files = Array.from(fileInput.files || []);
        if (!files.length) return;
        if (images.length + files.length > 5) { toast('货源图片最多 5 张', 'warn'); fileInput.value = ''; return; }
        const hint = $('#image-upload-hint', layer);
        for (const file of files) {
          if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) { toast(`不支持的文件类型：${file.name}`, 'warn'); continue; }
          if (file.size > 5 * 1024 * 1024) { toast(`${file.name} 超过 5MB`, 'warn'); continue; }
          hint.textContent = `正在上传 ${file.name}…`;
          try {
            const up = await uploadFile(file, 'image');
            images.push({ id: up.id, name: up.name });
          } catch (err) { handleError(err); }
        }
        hint.textContent = '';
        fileInput.value = '';
        renderImages();
      });

      const polishBtn = $('#polish-note-btn', layer);
      polishBtn.addEventListener('click', async () => {
        const note = $('#off-note', layer);
        const text = note.value.trim();
        if (!text) { toast('请先填写货源备注再润色', 'warn'); return; }
        setButtonBusy(polishBtn, true, '润色中…');
        try {
          const res = await apiFetch('/ai/polish', { method: 'POST', body: { text } });
          note.value = res.text;
          toast(res.source === 'ai' ? 'AI 已润色描述，请人工确认' : (res.degraded ? 'AI 调用失败，已使用本地规则润色' : '已使用本地规则润色'), res.degraded ? 'warn' : 'success');
        } catch (err) { handleError(err); }
        finally { setButtonBusy(polishBtn, false); }
      });

      const form = $('#offer-modal-form', layer);
      const submit = $('#off-submit', layer);
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const source_type = sourceSelect.value;
        const body = {
          supplier_id: Number($('#off-supplier', layer).value),
          material: $('#off-material', layer).value.trim(),
          spec: $('#off-spec', layer).value.trim(),
          source_type,
          monthly_qty: Number($('#off-qty', layer).value),
          unit: $('#off-unit', layer).value,
          price: Number($('#off-price', layer).value),
          cost: $('#off-cost', layer).value === '' ? null : Number($('#off-cost', layer).value),
          lead_days: Number($('#off-lead', layer).value || 0),
          quality_grade: $('#off-grade', layer).value,
          note: $('#off-note', layer).value.trim(),
          images: images.map((im) => im.id)
        };
        if (source_type === 'urgent') {
          body.urgent_reason = $('#off-urgent-reason', layer).value.trim();
          body.batch = $('#off-batch', layer).value.trim();
          body.warehouse = $('#off-warehouse', layer).value.trim();
          body.production_date = $('#off-prod-date', layer).value.trim();
          body.usage_limit = $('#off-usage', layer).value.trim();
          body.inspection_note = $('#off-inspection', layer).value.trim();
        }
        if (!body.material) { toast('请填写材料名称', 'warn'); return; }
        if (!body.spec) { toast('请填写规格型号', 'warn'); return; }
        if (!Number.isFinite(body.monthly_qty) || body.monthly_qty <= 0) { toast('月供数量必须大于 0', 'warn'); return; }
        if (!Number.isFinite(body.price) || body.price <= 0) { toast('报价必须大于 0', 'warn'); return; }
        if (body.cost !== null && (!Number.isFinite(body.cost) || body.cost < 0)) { toast('申报成本不合法', 'warn'); return; }
        if (source_type === 'urgent') {
          const missing = [['urgent_reason', '急售原因'], ['batch', '批次'], ['warehouse', '仓库'], ['production_date', '生产日期'], ['usage_limit', '使用限制'], ['inspection_note', '检测说明']]
            .filter(([key]) => !body[key]).map(([, label]) => label);
          if (missing.length) { toast(`急售货源缺少：${missing.join('、')}`, 'warn'); return; }
        }
        setButtonBusy(submit, true, '提交中…');
        try {
          const res = await apiFetch(isEdit ? `/offers/${offer.id}` : '/offers', { method: isEdit ? 'PUT' : 'POST', body });
          toast(res.message || '货源已提交核验', 'success');
          close();
          if (fromQueryEdit) {
            location.hash = '#/enterprise?tab=offers';
          } else if (onDone) onDone();
        } catch (err) { handleError(err); setButtonBusy(submit, false); }
      });
    }
  });
  return modal;
}

export async function enterpriseView({ query }) {
  const user = state.user;
  if (user.isAdmin) {
    return resultPage(`
      <div class="card card-pad" style="text-align:center">
        <div class="empty-icon" style="margin:0 auto 12px">${icon('shield', 24)}</div>
        <h1 class="page-title" style="font-size:24px">管理员账号不能使用企业功能</h1>
        <p class="page-sub" style="margin:8px auto 18px">管理员是个人账号上的审核权限，不能创建企业、加入企业或接受企业邀请。可以继续使用个人项目、信用线索与平台工作台。</p>
        <div class="inline-actions" style="justify-content:center">
          <a class="btn btn-primary" href="#/admin">进入平台工作台</a>
          <a class="btn btn-outline" href="#/account">返回个人中心</a>
        </div>
      </div>`, '企业中心 · 寻建');
  }

  const data = await apiFetch('/enterprise/overview');

  const bindCancelEnterprise = (root) => {
    const btn = $('#cancel-enterprise-btn', root);
    if (!btn) return;
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: '取消企业注册', message: '取消后企业注册记录将被清除，账号恢复个人身份，可以重新创建或申请加入其他企业。确定取消吗？',
        confirmText: '取消企业注册', danger: true
      });
      if (!ok) return;
      setButtonBusy(btn, true, '处理中…');
      try {
        const res = await apiFetch('/account/enterprise/cancel', { method: 'POST', body: { enterpriseId: data.enterprise.id } });
        toast(res.message || '已取消企业注册', 'success');
        refreshView();
      } catch (err) { handleError(err); setButtonBusy(btn, false); }
    });
  };

  if (!data.active) {
    const ent = data.enterprise;
    const isCreator = data.membership.primary && ent.createdBy === user.id;
    const el = document.createElement('div');
    el.className = 'page';
    el.innerHTML = `
      <div class="container page-narrow">
        <div class="breadcrumb"><a href="#/account">个人中心</a><span>/</span><span>企业中心</span></div>
        <div class="card card-pad">
          <div class="tags" style="margin-bottom:10px">${statusBadge(ent.status, 'enterprise')}${badge(ent.city || '城市未填', 'badge-outline')}</div>
          <h1 class="page-title" style="font-size:26px">${esc(ent.name)}</h1>
          <div class="notice notice-${ent.status === 'rejected' ? 'danger' : 'warn'}" style="margin-top:16px">
            ${ent.status === 'rejected'
              ? `<strong>企业注册未通过：</strong>${esc(ent.rejectReason || '请取消后重新提交')}`
              : '<strong>企业正在等待平台人工审核。</strong>审核通过后，企业负责人可使用项目、供应商、货源、报价、锁定与信用线索共享工作区。'}
          </div>
          <div class="kv-list" style="margin-top:16px">
            <div class="kv-row"><span class="kv-label">统一社会信用代码</span><span class="kv-value">${esc(ent.creditCode)}</span></div>
            <div class="kv-row"><span class="kv-label">所在城市</span><span class="kv-value">${esc(ent.city || '—')}</span></div>
            <div class="kv-row"><span class="kv-label">我的身份</span><span class="kv-value">${data.membership.primary ? '第一负责人（创建人）' : '企业负责人'} · ${ent.status === 'pending_review' ? '待审核' : '未生效'}</span></div>
            <div class="kv-row"><span class="kv-label">创建时间</span><span class="kv-value">${esc(fmtDate(ent.createdAt))}</span></div>
          </div>
          <div class="inline-actions" style="margin-top:18px">
            <a class="btn btn-outline" href="#/account">返回个人中心</a>
            <button class="btn btn-outline" type="button" id="refresh-enterprise-btn">刷新状态</button>
            ${isCreator ? '<button class="btn btn-danger-ghost" type="button" id="cancel-enterprise-btn">取消企业注册</button>' : ''}
          </div>
          <p class="small muted" style="margin-top:14px">第一负责人需先转交第一负责人后才能退出企业；待审核或被驳回企业的创建人可以取消注册并恢复个人身份。</p>
        </div>
      </div>`;
    const refreshBtn = $('#refresh-enterprise-btn', el);
    if (refreshBtn) refreshBtn.addEventListener('click', () => refreshView());
    bindCancelEnterprise(el);
    return { el, title: '企业中心 · 寻建' };
  }

  const tab = ['members', 'suppliers', 'offers'].includes(query.get('tab')) ? query.get('tab') : 'members';
  const el = document.createElement('div');
  el.className = 'page';
  const ent = data.enterprise;
  const membership = data.membership;
  const counts = data.counts || {};
  const editOfferId = Number(query.get('edit') || 0);
  const units = dictUnits();

  const tabLink = (key, label, count) => `<a class="tab ${tab === key ? 'active' : ''}" href="#/enterprise?tab=${key}">${esc(label)}${count !== undefined ? `<span class="tab-count">${esc(count)}</span>` : ''}</a>`;

  const membersPanel = `
    <div class="stack">
      <div class="panel">
        <div class="panel-head"><h3>${icon('users', 17)} 企业负责人</h3><span class="small muted">${data.members.length} 人 · 共享企业工作区</span></div>
        <div class="panel-body">
          ${data.members.map((m) => `
            <div class="member-row">
              <div class="member-info">
                <div class="member-name">${esc(m.name)}
                  ${m.primary ? '<span class="badge badge-amber">第一负责人</span>' : '<span class="badge badge-green">企业负责人</span>'}
                  ${m.status !== 'active' ? `<span class="badge badge-outline">${esc(m.status === 'pending_review' ? '待生效' : '未通过')}</span>` : ''}
                </div>
                <div class="member-contact">${esc(m.phone)} · ${esc(m.email)} · ${esc(m.city || '城市未填')}${m.joined_at ? ` · 加入于 ${esc(fmtDate(m.joined_at))}` : ''}</div>
              </div>
              <div class="inline-actions">
                ${membership.primary && !m.primary && m.status === 'active' ? `<button class="btn btn-outline btn-sm" type="button" data-transfer-primary="${m.id}" data-member-name="${esc(m.name)}">设为第一负责人</button>` : ''}
              </div>
            </div>`).join('')}
          <div class="notice notice-neutral" style="margin-top:14px">所有已生效的企业负责人共享项目、供应商、货源、报价、锁定供货与信用线索记录；任一负责人可邀请成员、审批加入或退出申请。第一负责人退出前需先转交第一负责人。</div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>${icon('users', 17)} 待审批加入申请</h3><span class="small muted">${data.joinRequests.length} 条</span></div>
        <div class="panel-body">
          ${data.joinRequests.length ? data.joinRequests.map((jr) => `
            <div class="request-card">
              <div class="request-title">${esc(jr.name)} <span class="badge badge-outline">${esc(jr.city || '城市未填')}</span></div>
              <div class="request-text">${esc(jr.phone)} · ${esc(jr.email)} · 提交于 ${esc(fmtDate(jr.created_at))}</div>
              <div class="request-text">${esc(jr.message || '未填写申请说明')}</div>
              <div class="inline-actions" style="margin-top:10px">
                <button class="btn btn-primary btn-sm" type="button" data-join-approve="${jr.id}">同意加入</button>
                <button class="btn btn-outline btn-sm" type="button" data-join-reject="${jr.id}">拒绝</button>
              </div>
            </div>`).join('') : '<div class="small muted">暂无待审批的加入申请。</div>'}
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>${icon('users', 17)} 待审批退出申请</h3><span class="small muted">${data.exitRequests.length} 条</span></div>
        <div class="panel-body">
          ${data.exitRequests.length ? data.exitRequests.map((er) => `
            <div class="request-card">
              <div class="request-title">${esc(er.name)}</div>
              <div class="request-text">${esc(er.phone)} · ${esc(er.email)} · ${esc(fmtDate(er.created_at))}</div>
              <div class="request-text">${esc(er.reason || '未填写退出说明')}</div>
              <div class="inline-actions" style="margin-top:10px">
                ${er.user_id === user.id ? '<span class="small muted">等待其他企业负责人审批</span>' : `<button class="btn btn-primary btn-sm" type="button" data-exit-approve="${er.id}">同意退出</button><button class="btn btn-outline btn-sm" type="button" data-exit-reject="${er.id}">拒绝</button>`}
              </div>
            </div>`).join('') : '<div class="small muted">暂无待审批的退出申请。</div>'}
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>${icon('users', 17)} 邀请成员</h3></div>
        <div class="panel-body">
          <form id="invite-form" class="inline-form">
            <div class="field">
              <label for="invite-identifier">手机号或邮箱<span class="req">*</span></label>
              <input id="invite-identifier" type="text" maxlength="120" placeholder="对方需先注册个人账号">
            </div>
            <div class="field">
              <label for="invite-note">邀请说明</label>
              <input id="invite-note" type="text" maxlength="200" placeholder="例如：负责宁波区域货源维护">
            </div>
            <div class="inline-actions"><button class="btn btn-primary btn-sm" type="submit" id="invite-submit">发送邀请</button></div>
          </form>
          <div class="divider"></div>
          <div class="small muted">已发出、等待对方处理的邀请：</div>
          ${data.invitations.length ? data.invitations.map((inv) => `
            <div class="request-card" style="margin-top:10px">
              <div class="request-title">${esc(inv.name)} <span class="badge badge-amber">待对方处理</span></div>
              <div class="request-text">${esc(inv.phone)} · ${esc(inv.email)} · 邀请人 ${esc(inv.inviter_name)} · ${esc(fmtDate(inv.created_at))}</div>
              <div class="request-text">${esc(inv.note || '未填写邀请说明')}</div>
              <div class="inline-actions" style="margin-top:8px"><button class="btn btn-outline btn-sm" type="button" data-cancel-invite="${inv.id}">撤回邀请</button></div>
            </div>`).join('') : '<div class="small muted" style="margin-top:8px">暂无待处理的邀请。</div>'}
        </div>
      </div>
    </div>`;

  const suppliersPanel = `
    <div class="panel">
      <div class="panel-head">
        <h3>${icon('truck', 17)} 供应商与核验状态</h3>
        <button type="button" class="btn btn-primary btn-sm" id="add-supplier-btn">${icon('plus', 14)} 新增供应商</button>
      </div>
      <div class="panel-body">
        ${data.suppliers.length ? data.suppliers.map((s) => `
          <div class="review-card" style="box-shadow:none">
            <div class="review-head">
              <div>
                <div class="review-title">${esc(s.name)}</div>
                <div class="review-meta"><span>${esc(s.city || '城市未填')}</span><span>${esc(s.capacity || '供应能力未填')}</span><span>待核验/已上线货源 ${esc(s.live_offer_count)} 条</span></div>
              </div>
              <div class="inline-actions">${statusBadge(s.status, 'supplier')}<button class="btn btn-outline btn-sm" type="button" data-edit-supplier="${s.id}">${icon('edit', 13)} 编辑</button></div>
            </div>
            <div class="chips" style="margin-top:10px">${(s.categories || []).map((c) => `<span class="tag">${esc(c)}</span>`).join('')}</div>
            ${(s.certifications || []).length ? `<div class="small muted" style="margin-top:8px">资质：${esc((s.certifications || []).join('、'))}</div>` : ''}
            ${s.description ? `<div class="review-body">${esc(s.description)}</div>` : ''}
            <div class="review-meta" style="margin-top:8px"><span>联系人：${esc(s.contact_name || '—')} ${esc(s.contact_phone || '')}</span></div>
            ${s.reject_reason ? `<div class="notice notice-danger" style="margin-top:10px">驳回原因：${esc(s.reject_reason)}；修改后重新提交核验。</div>` : ''}
            ${s.status === 'active' ? '<div class="notice notice-neutral" style="margin-top:10px">编辑已核验供应商会重新进入待核验状态，其货源在核验期间不对外展示。</div>' : ''}
          </div>`).join('') : emptyState({
            iconName: 'truck', title: '还没有供应商资料',
            text: '先添加本企业的供应商，提交平台人工核验；通过后即可为其新增货源。',
            action: '<button type="button" class="btn btn-primary" id="empty-add-supplier-btn">新增供应商</button>'
          })}
      </div>
    </div>`;

  const offersPanel = `
    <div class="panel">
      <div class="panel-head">
        <h3>${icon('truck', 17)} 本企业货源</h3>
        <button type="button" class="btn btn-primary btn-sm" id="add-offer-btn" ${data.suppliers.some((s) => s.status === 'active') ? '' : 'disabled'}>${icon('plus', 14)} 新增货源</button>
      </div>
      <div class="panel-body">
        ${!data.suppliers.some((s) => s.status === 'active') ? notice('warn', '还不能新增货源：需要至少一家已通过平台核验的供应商。请先在“供应商”页添加并等待核验。') : ''}
        ${data.offers.length ? data.offers.map((o) => `
          <div class="review-card" style="box-shadow:none">
            <div class="review-head">
              <div>
                <div class="review-title">${esc(o.material)} <span class="muted" style="font-size:13px;font-weight:500">${esc(o.spec || '')}</span></div>
                <div class="review-meta">
                  <span>${esc(o.supplier_name)} ${o.supplier_status !== 'active' ? '（供应商待核验）' : ''}</span>
                  <span>¥${esc(fmtNum(o.price))}/${esc(o.unit)}</span>
                  <span>月供 ${esc(fmtNum(o.monthly_qty))} ${esc(o.unit)}</span>
                  <span>交期 ${esc(o.lead_days)} 天</span>
                  ${o.cost !== null && o.cost !== undefined ? `<span>申报成本 ¥${esc(fmtNum(o.cost))}</span>` : ''}
                </div>
              </div>
              <div class="inline-actions">${statusBadge(o.status, 'offer')}</div>
            </div>
            <div class="chips" style="margin-top:10px">${sourceTypeBadge(o.source_type)}${qualityBadge(o.quality_grade)}<span class="tag">更新于 ${esc(fmtDate(o.updated_at || o.created_at))}</span></div>
            ${o.note ? `<div class="review-body">${esc(o.note)}</div>` : ''}
            ${o.price_warning ? `<div class="notice notice-warn" style="margin-top:10px">${esc(o.price_warning)}</div>` : ''}
            ${o.reject_reason ? `<div class="notice notice-danger" style="margin-top:10px">驳回原因：${esc(o.reject_reason)}；编辑后重新提交核验。</div>` : ''}
            <div class="review-actions">
              <a class="btn btn-ghost btn-sm" href="#/offers/${o.id}">查看详情</a>
              ${['pending_review', 'active', 'rejected', 'offline'].includes(o.status) ? `<button class="btn btn-outline btn-sm" type="button" data-edit-offer="${o.id}">${icon('edit', 13)} 编辑</button>` : ''}
              ${['active', 'pending_review'].includes(o.status) ? `<button class="btn btn-outline btn-sm" type="button" data-offline-offer="${o.id}">下线</button>` : ''}
              ${['offline', 'rejected'].includes(o.status) ? `<button class="btn btn-primary btn-sm" type="button" data-resubmit-offer="${o.id}">重新提交核验</button>` : ''}
            </div>
          </div>`).join('') : emptyState({
            iconName: 'truck', title: '还没有货源记录',
            text: '为已核验供应商新增货源，提交后由平台人工核验，通过后进入货源大厅与智能匹配。'
          })}
      </div>
    </div>`;

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/account">个人中心</a><span>/</span><span>企业中心</span></div>
      <div class="page-head">
        <div>
          <h1 class="page-title">${esc(ent.name)}</h1>
          <p class="page-sub">
            ${esc(ent.city || '城市未填')} · 统一社会信用代码 ${esc(ent.creditCode)} ·
            <span class="badge badge-green">企业已通过审核</span>
            ${membership.primary ? '<span class="badge badge-amber">你是第一负责人</span>' : '<span class="badge badge-green">你是企业负责人</span>'}
          </p>
        </div>
        <div class="page-head-actions">
          <a class="btn btn-outline" href="#/credit/${ent.id}">${icon('shield', 15)} 查看信用档案</a>
          <a class="btn btn-outline" href="#/projects/new">${icon('plus', 15)} 发布项目</a>
        </div>
      </div>

      <div class="stat-grid">
        <div class="stat-card"><span>企业项目</span><strong>${esc(counts.projects || 0)}</strong><small>共享项目空间</small></div>
        <div class="stat-card"><span>已核验供应商</span><strong>${esc(counts.suppliers || 0)}</strong><small>共 ${esc(data.suppliers.length)} 家登记</small></div>
        <div class="stat-card"><span>已上线货源</span><strong>${esc(counts.offers || 0)}</strong><small>共 ${esc(data.offers.length)} 条记录</small></div>
        <div class="stat-card"><span>本企业报价 / 锁定</span><strong>${esc(counts.quotes || 0)} / ${esc(counts.locks || 0)}</strong><small>报价与锁定意向</small></div>
      </div>

      <div class="tabs" style="margin-top:20px">
        ${tabLink('members', '成员与审批', data.members.length)}
        ${tabLink('suppliers', '供应商', data.suppliers.length)}
        ${tabLink('offers', '货源', data.offers.length)}
      </div>

      ${tab === 'members' ? membersPanel : tab === 'suppliers' ? suppliersPanel : offersPanel}
    </div>`;

  const openSupplier = (supplier) => openSupplierModal({ supplier, onDone: () => refreshView() });
  const openOffer = (offer, fromQueryEdit = false) => openOfferModal({ offer, suppliers: data.suppliers, units, onDone: () => refreshView(), fromQueryEdit });

  // 成员
  el.querySelectorAll('[data-transfer-primary]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const userId = Number(btn.dataset.transferPrimary);
      const name = btn.dataset.memberName || '该负责人';
      const ok = await confirmDialog({
        title: '转交第一负责人',
        message: `转交后 ${name} 成为第一负责人，你将变为普通企业负责人，随后可以申请退出企业。确定转交吗？`,
        confirmText: '确认转交'
      });
      if (!ok) return;
      setButtonBusy(btn, true, '转交中…');
      try {
        const res = await apiFetch('/enterprise/transfer-primary', { method: 'POST', body: { userId } });
        toast(res.message || '第一负责人已转交', 'success');
        refreshView();
      } catch (err) { handleError(err); setButtonBusy(btn, false); }
    });
  });

  el.querySelectorAll('[data-join-approve]').forEach((btn) => btn.addEventListener('click', async () => {
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/enterprise/join-requests/${btn.dataset.joinApprove}/approve`, { method: 'POST', body: {} });
      toast(res.message || '已同意加入', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  el.querySelectorAll('[data-join-reject]').forEach((btn) => btn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '拒绝加入申请', message: '确定拒绝该成员加入企业吗？', confirmText: '拒绝', danger: true });
    if (!ok) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/enterprise/join-requests/${btn.dataset.joinReject}/reject`, { method: 'POST', body: {} });
      toast(res.message || '已拒绝加入申请', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  el.querySelectorAll('[data-exit-approve]').forEach((btn) => btn.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: '同意退出企业', message: '同意后该负责人恢复个人身份，不再访问本企业共享工作区。确定同意吗？',
      confirmText: '同意退出'
    });
    if (!ok) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/enterprise/exit-requests/${btn.dataset.exitApprove}/approve`, { method: 'POST', body: {} });
      toast(res.message || '已同意退出', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  el.querySelectorAll('[data-exit-reject]').forEach((btn) => btn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '拒绝退出申请', message: '确定拒绝该负责人的退出申请吗？', confirmText: '拒绝', danger: true });
    if (!ok) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/enterprise/exit-requests/${btn.dataset.exitReject}/reject`, { method: 'POST', body: {} });
      toast(res.message || '已拒绝退出申请', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));

  const inviteForm = $('#invite-form', el);
  if (inviteForm) {
    inviteForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const identifier = $('#invite-identifier', el).value.trim();
      const note = $('#invite-note', el).value.trim();
      if (!identifier) { toast('请输入对方的手机号或邮箱', 'warn'); return; }
      const btn = $('#invite-submit', el);
      setButtonBusy(btn, true, '发送中…');
      try {
        const res = await apiFetch('/enterprise/invitations', { method: 'POST', body: { identifier, note } });
        toast(res.message || '邀请已发送', 'success');
        refreshView();
      } catch (err) { handleError(err); setButtonBusy(btn, false); }
    });
  }
  el.querySelectorAll('[data-cancel-invite]').forEach((btn) => btn.addEventListener('click', async () => {
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/enterprise/invitations/${btn.dataset.cancelInvite}/cancel`, { method: 'POST', body: {} });
      toast(res.message || '已撤回邀请', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));

  // 供应商
  const addSupBtns = [$('#add-supplier-btn', el), $('#empty-add-supplier-btn', el)].filter(Boolean);
  addSupBtns.forEach((btn) => btn.addEventListener('click', () => openSupplier(null)));
  el.querySelectorAll('[data-edit-supplier]').forEach((btn) => btn.addEventListener('click', () => {
    const s = data.suppliers.find((x) => String(x.id) === String(btn.dataset.editSupplier));
    if (s) openSupplier(s);
  }));

  // 货源
  const addOfferBtn = $('#add-offer-btn', el);
  if (addOfferBtn && !addOfferBtn.disabled) addOfferBtn.addEventListener('click', () => openOffer(null));
  el.querySelectorAll('[data-edit-offer]').forEach((btn) => btn.addEventListener('click', () => {
    const o = data.offers.find((x) => String(x.id) === String(btn.dataset.editOffer));
    if (o) openOffer(o);
  }));
  el.querySelectorAll('[data-offline-offer]').forEach((btn) => btn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '下线货源', message: '下线后不再展示与参与匹配，对应报价也会失效，无法继续锁定。确定下线吗？', confirmText: '下线', danger: true });
    if (!ok) return;
    setButtonBusy(btn, true, '处理中…');
    try {
      const res = await apiFetch(`/offers/${btn.dataset.offlineOffer}/offline`, { method: 'POST', body: {} });
      toast(res.message || '货源已下线', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));
  el.querySelectorAll('[data-resubmit-offer]').forEach((btn) => btn.addEventListener('click', async () => {
    setButtonBusy(btn, true, '提交中…');
    try {
      const res = await apiFetch(`/offers/${btn.dataset.resubmitOffer}/resubmit`, { method: 'POST', body: {} });
      toast(res.message || '货源已重新提交核验', 'success');
      refreshView();
    } catch (err) { handleError(err); setButtonBusy(btn, false); }
  }));

  if (tab === 'offers' && editOfferId) {
    const target = data.offers.find((o) => o.id === editOfferId);
    if (target) {
      setTimeout(() => openOffer(target, true), 60);
    }
  }

  return { el, title: `${ent.name} · 企业中心 · 寻建` };
}
