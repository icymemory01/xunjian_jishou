import { state } from '../store.js';
import { apiFetch, uploadFile } from '../api.js';
import {
  $, esc, toast, handleError, setButtonBusy, openModal, icon, fmtNum
} from '../ui.js';

function dictStages() {
  return (state.bootstrap && state.bootstrap.dictionaries && state.bootstrap.dictionaries.stages)
    || ['前期规划', '设计阶段', '基础施工', '主体施工', '装饰装修', '设备安装', '竣工交付'];
}

function dictRisks() {
  return (state.bootstrap && state.bootstrap.dictionaries && state.bootstrap.dictionaries.risk_levels)
    || [
      { value: 'small', label: '自建 / 小型工程', desc: '自建房、小型装修等低安全风险场景' },
      { value: 'general', label: '一般房建 / 市政工程', desc: '常规房建、市政、厂房等项目' },
      { value: 'high', label: '桥梁 / 隧道 / 主体结构', desc: '高安全要求，自动屏蔽急售与经济型货源' }
    ];
}

function dictUnits() {
  return (state.bootstrap && state.bootstrap.dictionaries && state.bootstrap.dictionaries.units)
    || ['吨', '卷', '米', '平方米', '立方米', '套', '件', '根', '张', '个', '块', '只', '樘', '台'];
}

function makeError(message) {
  const el = document.createElement('div');
  el.className = 'page';
  el.innerHTML = `<div class="container page-narrow"><div class="page-error"><div class="empty-icon">!</div><h2>无法编辑该项目</h2><p>${esc(message)}</p><a class="btn btn-primary" href="#/projects">返回项目大厅</a></div></div>`;
  return { el, title: '无法编辑项目' };
}

export async function publishView({ params }) {
  const isEdit = Boolean(params.id);
  let detail = null;
  if (isEdit) {
    detail = await apiFetch(`/projects/${params.id}`);
    if (!detail.permissions || !detail.permissions.owner) {
      return makeError('只有项目发布方（个人创建人或所属企业的已生效负责人）可以编辑项目。');
    }
    if (detail.project.status === 'closed') return makeError('已关闭的项目不能修改。');
  }
  const p = detail ? detail.project : null;
  const stages = dictStages();
  const risks = dictRisks();
  const units = dictUnits();
  const stageList = p && p.stage && !stages.includes(p.stage) ? [p.stage, ...stages] : stages;

  let bidFileId = p && p.bid_file_id ? p.bid_file_id : null;
  let bidFileName = detail && detail.bid_file ? detail.bid_file.name : '';
  let parsedSummary = p && p.parsed_summary ? p.parsed_summary : '';
  let materialsState = detail
    ? detail.materials.map((m) => ({
      id: m.id, name: m.name || '', spec: m.spec || '', quantity: m.quantity, unit: m.unit || '吨', target_price: m.target_price ?? ''
    }))
    : [{ name: '', spec: '', quantity: '', unit: '吨', target_price: '' }];
  if (!materialsState.length) materialsState.push({ name: '', spec: '', quantity: '', unit: '吨', target_price: '' });

  const el = document.createElement('div');
  el.className = 'page';
  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb">
        <a href="#/projects">项目大厅</a><span>/</span>
        ${isEdit ? `<a href="#/projects/${p.id}">项目详情</a><span>/</span><span>编辑项目</span>` : '<span>发布项目需求</span>'}
      </div>
      <div class="page-head">
        <div>
          <h1 class="page-title">${isEdit ? '编辑项目需求' : '发布项目需求'}</h1>
          <p class="page-sub">项目提交后由平台管理员人工核验，通过后上线。材料清单会拆成逐项进度条；报价和锁定供货意向只是对接记录，平台不做交易与资金托管。${isEdit ? '原项目已有报价或锁定记录的材料请谨慎调整。' : ''}</p>
        </div>
        ${state.user && !state.user.isAdmin && state.user.membership && state.user.membership.active
          ? `<div class="notice notice-info" style="margin:0">将以企业名义发布：<strong>${esc(state.user.enterprise.name)}</strong></div>`
          : (state.user && state.user.isAdmin ? '<div class="notice notice-neutral" style="margin:0">管理员账号以个人名义发布；不能加入企业。</div>' : '')}
      </div>
      ${isEdit && p.status === 'active' ? '<div class="notice notice-warn" style="margin-bottom:16px">当前项目已上线。保存修改后会重新进入平台人工核验，核验期间不在项目大厅展示。</div>' : ''}
      ${isEdit && p.status === 'rejected' && p.reject_reason ? `<div class="notice notice-danger" style="margin-bottom:16px"><strong>上次被驳回：</strong>${esc(p.reject_reason)}</div>` : ''}
      ${isEdit && p.status === 'pending_review' ? '<div class="notice notice-warn" style="margin-bottom:16px">当前项目正在等待平台核验，可继续修改后重新提交。</div>' : ''}

      <form id="project-form" novalidate>
        <div class="panel">
          <div class="panel-head"><h3>${icon('building', 17)} 项目基本信息</h3></div>
          <div class="panel-body">
            <div class="form-grid">
              <div class="field full">
                <label for="pr-title">项目名称<span class="req">*</span></label>
                <input id="pr-title" name="title" type="text" maxlength="120" required value="${esc(p ? p.title : '')}" placeholder="例如：杭州滨江科创园二期钢结构工程">
              </div>
              <div class="field">
                <label for="pr-city">项目城市<span class="req">*</span></label>
                <input id="pr-city" name="city" type="text" maxlength="30" required value="${esc(p ? p.city : '')}" placeholder="例如：杭州">
              </div>
              <div class="field">
                <label for="pr-stage">项目阶段<span class="req">*</span></label>
                <select id="pr-stage" name="stage" required>
                  ${stageList.map((s) => `<option value="${esc(s)}" ${p && p.stage === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="pr-risk">工程风险等级<span class="req">*</span></label>
                <select id="pr-risk" name="risk_level">
                  ${risks.map((r) => `<option value="${esc(r.value)}" ${(p ? p.risk_level : 'general') === r.value ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}
                </select>
                <span class="field-hint">高安全项目在智能匹配与报价中自动屏蔽急售与经济型货源。</span>
              </div>
              <div class="field">
                <label for="pr-budget">预算</label>
                <input id="pr-budget" name="budget" type="text" maxlength="60" value="${esc(p ? p.budget : '')}" placeholder="例如：约 2,400 万元">
              </div>
              <div class="field">
                <label for="pr-deadline">截止日期</label>
                <input id="pr-deadline" name="deadline" type="date" value="${esc(p && p.deadline ? p.deadline : '')}">
              </div>
              <div class="field">
                <label for="pr-qualification">资质要求</label>
                <input id="pr-qualification" name="qualification_required" type="text" maxlength="200" value="${esc(p ? p.qualification_required : '')}" placeholder="例如：ISO9001,钢结构工程专业承包资质">
                <span class="field-hint">多个要求用逗号分隔，匹配评分会按企业供应商的资质认证核对。</span>
              </div>
              <div class="field full">
                <label for="pr-description">项目说明</label>
                <textarea id="pr-description" name="description" maxlength="2000" rows="4" placeholder="项目概况、供货范围、交付节点与特殊要求等">${esc(p ? p.description : '')}</textarea>
              </div>
            </div>
          </div>
        </div>

        <div class="panel" style="margin-top:16px">
          <div class="panel-head">
            <h3>${icon('file', 17)} 标书上传与 AI 识别</h3>
            <span class="small muted">可选 · 识别结果仅用于填表参考，请人工核对</span>
          </div>
          <div class="panel-body">
            <div class="bid-uploader">
              <h4>${icon('upload', 17)} 上传标书文件 <span class="badge badge-outline">支持 PDF / Word(.docx) / TXT / Markdown / CSV，≤10MB</span></h4>
              <p>上传后点“上传并识别”，系统会尝试提取文字并识别项目名称、预算、工期与材料清单。服务器缺少解析组件时，也可以把文本直接粘贴到下方。</p>
              <div class="upload-row">
                <input id="bid-file" type="file" accept=".pdf,.docx,.txt,.md,.csv">
                <button type="button" class="btn btn-dark btn-sm" id="parse-file-btn">上传并识别</button>
              </div>
              <div id="bid-file-info" style="margin-top:10px"></div>
              <details style="margin-top:12px">
                <summary class="small muted" style="cursor:pointer">没有文件，或文件解析失败？粘贴标书文本</summary>
                <div class="field" style="margin-top:8px">
                  <label for="bid-text">标书文本</label>
                  <textarea id="bid-text" rows="5" maxlength="30000" placeholder="粘贴招标文件中的项目名称、预算、工期与材料清单文字"></textarea>
                </div>
                <div class="inline-actions" style="margin-top:8px">
                  <button type="button" class="btn btn-outline btn-sm" id="parse-text-btn">识别粘贴的文字</button>
                </div>
              </details>
              <div id="parse-result" class="parse-result"></div>
              ${p && p.parsed_summary ? `<p class="small muted" style="margin-top:10px">已有识别摘要：${esc(p.parsed_summary)}</p>` : ''}
            </div>
          </div>
        </div>

        <div class="panel" style="margin-top:16px">
          <div class="panel-head">
            <h3>${icon('file', 17)} 材料清单</h3>
            <button type="button" class="btn btn-outline btn-sm" id="add-material-btn">${icon('plus', 14)} 添加材料</button>
          </div>
          <div class="panel-body">
            <div class="field-hint" style="margin-bottom:10px">至少添加一项材料。名称、数量、单位必填；规格与目标单价可留空。修改已有材料时，数量不能低于已锁定数量。</div>
            <div class="material-editor" id="material-editor"></div>
          </div>
        </div>

        <div class="form-actions" style="margin-top:20px">
          <a class="btn btn-outline" href="${isEdit ? `#/projects/${p.id}` : '#/projects'}">取消</a>
          <button class="btn btn-primary" type="submit" id="project-submit">${isEdit ? '保存并重新提交核验' : '提交平台核验'}</button>
        </div>
      </form>
    </div>`;

  const editor = $('#material-editor', el);
  const bidInfo = $('#bid-file-info', el);
  const parseResult = $('#parse-result', el);

  const renderBidInfo = () => {
    if (!bidFileId) {
      bidInfo.innerHTML = '';
      return;
    }
    bidInfo.innerHTML = `
      <div class="bid-box">
        <div class="file-name">${esc(bidFileName || `标书文件 #${bidFileId}`)}</div>
        <div class="inline-actions">
          <span class="badge badge-green">已上传</span>
          <button type="button" class="btn btn-ghost btn-sm" id="remove-bid-btn">移除标书</button>
        </div>
      </div>`;
    const removeBtn = $('#remove-bid-btn', bidInfo);
    if (removeBtn) {
      removeBtn.addEventListener('click', () => {
        bidFileId = null;
        bidFileName = '';
        renderBidInfo();
      });
    }
  };
  renderBidInfo();

  const unitOptions = (current) => {
    const list = units.includes(current) || !current ? units : [current, ...units];
    return list.map((u) => `<option value="${esc(u)}" ${u === (current || '吨') ? 'selected' : ''}>${esc(u)}</option>`).join('');
  };

  const renderMaterials = () => {
    editor.innerHTML = materialsState.map((m) => `
      <div class="material-row" data-material-id="${m.id ? esc(m.id) : ''}">
        <div class="field full-mobile">
          <label>材料名称<span class="req">*</span></label>
          <input class="mat-name" type="text" maxlength="60" value="${esc(m.name)}" placeholder="例如：螺纹钢">
        </div>
        <div class="field">
          <label>规格型号</label>
          <input class="mat-spec" type="text" maxlength="80" value="${esc(m.spec)}" placeholder="例如：HRB400 Φ12-Φ25">
        </div>
        <div class="field">
          <label>数量<span class="req">*</span></label>
          <input class="mat-qty" type="number" step="0.0001" min="0.0001" value="${esc(m.quantity)}" placeholder="0">
        </div>
        <div class="field">
          <label>单位<span class="req">*</span></label>
          <select class="mat-unit">${unitOptions(m.unit)}</select>
        </div>
        <div class="field">
          <label>目标单价（元）</label>
          <input class="mat-price" type="number" step="0.01" min="0.0001" value="${esc(m.target_price)}" placeholder="可选">
        </div>
        <button type="button" class="icon-btn remove-row" title="移除该材料" aria-label="移除该材料">${icon('close', 16)}</button>
      </div>`).join('');
  };

  const collectMaterials = () => {
    const rows = Array.from(editor.querySelectorAll('.material-row'));
    return rows.map((row) => {
      const get = (sel) => row.querySelector(sel)?.value ?? '';
      return {
        id: row.dataset.materialId ? Number(row.dataset.materialId) : undefined,
        name: String(get('.mat-name')).trim(),
        spec: String(get('.mat-spec')).trim(),
        quantityRaw: String(get('.mat-qty')).trim(),
        unit: String(get('.mat-unit')).trim() || '吨',
        targetPriceRaw: String(get('.mat-price')).trim()
      };
    });
  };

  const syncStateFromDom = () => {
    materialsState = collectMaterials().map((m) => ({
      id: m.id, name: m.name, spec: m.spec, quantity: m.quantityRaw, unit: m.unit, target_price: m.targetPriceRaw
    }));
  };

  renderMaterials();

  editor.addEventListener('click', (e) => {
    const btn = e.target.closest('.remove-row');
    if (!btn) return;
    const row = btn.closest('.material-row');
    const idx = Array.from(editor.querySelectorAll('.material-row')).indexOf(row);
    syncStateFromDom();
    materialsState.splice(idx, 1);
    if (!materialsState.length) materialsState.push({ name: '', spec: '', quantity: '', unit: '吨', target_price: '' });
    renderMaterials();
  });

  $('#add-material-btn', el).addEventListener('click', () => {
    syncStateFromDom();
    materialsState.push({ name: '', spec: '', quantity: '', unit: '吨', target_price: '' });
    renderMaterials();
    const rows = editor.querySelectorAll('.material-row');
    const last = rows[rows.length - 1];
    if (last) last.querySelector('.mat-name')?.focus();
  });

  const showParseResult = (parsed, message) => {
    const sourceLabel = parsed.source === 'ai' ? 'AI 识别' : '规则识别';
    const degraded = parsed.degraded ? '（AI 调用失败，已自动回退到规则识别）' : '';
    const mats = (parsed.materials || []).map((m) => `<span class="material-chip"><b>${esc(m.name)}</b> ${esc(m.spec || '')} ${m.quantity ? `${esc(fmtNum(m.quantity))}${esc(m.unit || '')}` : '数量待补'}</span>`).join('');
    parseResult.innerHTML = `
      <div class="notice notice-${parsed.source === 'ai' ? 'success' : 'info'}" style="margin-top:0">
        <div>
          <strong>${esc(sourceLabel)}结果</strong>${esc(degraded)}：${esc(message || parsed.note || '请核对后提交')}<br>
          ${parsed.title ? `项目名称：${esc(parsed.title)}<br>` : ''}
          ${parsed.budget ? `预算：${esc(parsed.budget)}<br>` : ''}
          ${parsed.duration ? `工期：${esc(parsed.duration)}<br>` : ''}
          ${parsed.summary ? `摘要：${esc(parsed.summary)}<br>` : ''}
          ${mats ? `识别材料：${mats}` : '未识别出材料明细'}
          ${parsed.note ? `<br><span class="small">${esc(parsed.note)}</span>` : ''}
        </div>
      </div>`;
  };

  const applyParsed = (parsed) => {
    const titleInput = $('#pr-title', el);
    const budgetInput = $('#pr-budget', el);
    if (parsed.title && !titleInput.value.trim()) titleInput.value = parsed.title;
    if (parsed.budget && !budgetInput.value.trim()) budgetInput.value = parsed.budget;
    if (parsed.summary) {
      parsedSummary = [parsed.summary, parsed.duration ? `工期：${parsed.duration}` : ''].filter(Boolean).join('\n').slice(0, 3000);
    }
    const parsedMats = (parsed.materials || []).filter((m) => m && m.name);
    if (parsedMats.length) {
      syncStateFromDom();
      const existing = materialsState.filter((m) => m.name || m.spec || m.quantity || m.target_price);
      for (const m of parsedMats) {
        const dup = existing.some((x) => String(x.name).trim().toLowerCase() === String(m.name).trim().toLowerCase()
          && String(x.spec || '').trim().toLowerCase() === String(m.spec || '').trim().toLowerCase());
        if (dup) continue;
        existing.push({
          name: m.name,
          spec: m.spec || '',
          quantity: m.quantity > 0 ? m.quantity : '',
          unit: m.unit || '吨',
          target_price: m.target_price ?? ''
        });
      }
      materialsState = existing.length ? existing : [{ name: '', spec: '', quantity: '', unit: '吨', target_price: '' }];
      renderMaterials();
      toast('识别结果已填入表单，请人工核对材料、数量与单位', 'info', 5000);
    } else {
      toast('未识别出材料明细，请手动补充材料清单', 'warn');
    }
  };

  const parseBid = async (payload, btn, busyText) => {
    setButtonBusy(btn, true, busyText);
    try {
      const parsed = await apiFetch('/ai/parse-bid', { method: 'POST', body: payload });
      showParseResult(parsed, '识别内容已尝试填入下方材料清单，请核对。');
      applyParsed(parsed);
      if (parsed.source !== 'ai') toast(parsed.degraded ? 'AI 调用失败，已使用规则识别，请核对' : '已使用规则识别，请核对', 'warn', 5000);
    } catch (err) {
      handleError(err);
    } finally {
      setButtonBusy(btn, false);
    }
  };

  $('#parse-file-btn', el).addEventListener('click', async () => {
    const fileInput = $('#bid-file', el);
    const file = fileInput.files && fileInput.files[0];
    if (!file) { toast('请先选择标书文件', 'warn'); return; }
    const btn = $('#parse-file-btn', el);
    setButtonBusy(btn, true, '上传中…');
    try {
      const uploaded = await uploadFile(file, 'bid');
      bidFileId = uploaded.id;
      bidFileName = uploaded.name;
      renderBidInfo();
      setButtonBusy(btn, false);
      await parseBid({ fileId: uploaded.id }, btn, '识别中…');
    } catch (err) {
      handleError(err);
      setButtonBusy(btn, false);
    }
  });

  $('#parse-text-btn', el).addEventListener('click', async () => {
    const text = $('#bid-text', el).value.trim();
    if (text.length < 10) { toast('请粘贴至少 10 个字符的标书文本', 'warn'); return; }
    await parseBid({ text }, $('#parse-text-btn', el), '识别中…');
  });

  $('#project-form', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('#pr-title', el).value.trim();
    const city = $('#pr-city', el).value.trim();
    const stage = $('#pr-stage', el).value;
    const risk_level = $('#pr-risk', el).value;
    const budget = $('#pr-budget', el).value.trim();
    const deadline = $('#pr-deadline', el).value;
    const qualification_required = $('#pr-qualification', el).value.trim();
    const description = $('#pr-description', el).value.trim();
    if (title.length < 4) { toast('项目名称至少 4 个字符', 'warn'); return; }
    if (!city) { toast('请填写项目城市', 'warn'); return; }
    if (!stage) { toast('请选择项目阶段', 'warn'); return; }

    const rows = collectMaterials();
    const materials = [];
    for (const [i, row] of rows.entries()) {
      if (!row.name && !row.spec && !row.quantityRaw && !row.targetPriceRaw) continue;
      if (!row.name) { toast(`第 ${i + 1} 项材料缺少名称`, 'warn'); return; }
      const qty = Number(row.quantityRaw);
      if (!Number.isFinite(qty) || qty <= 0) { toast(`第 ${i + 1} 项材料数量必须大于 0`, 'warn'); return; }
      const targetPrice = row.targetPriceRaw === '' ? null : Number(row.targetPriceRaw);
      if (row.targetPriceRaw !== '' && (!Number.isFinite(targetPrice) || targetPrice <= 0)) { toast(`第 ${i + 1} 项目标单价不合法`, 'warn'); return; }
      materials.push({
        ...(row.id ? { id: row.id } : {}),
        name: row.name, spec: row.spec, quantity: qty, unit: row.unit || '吨',
        target_price: targetPrice
      });
    }
    if (!materials.length) { toast('请至少填写一项材料需求', 'warn'); return; }

    const body = {
      title, city, stage, risk_level, budget, deadline, qualification_required, description,
      materials, bid_file_id: bidFileId, parsed_summary: parsedSummary
    };
    const submit = $('#project-submit', el);
    setButtonBusy(submit, true, isEdit ? '保存中…' : '提交中…');
    try {
      if (isEdit) {
        const res = await apiFetch(`/projects/${p.id}`, { method: 'PUT', body });
        toast(res.message || '项目已更新并重新提交核验', 'success');
        location.hash = `#/projects/${p.id}`;
      } else {
        const res = await apiFetch('/projects', { method: 'POST', body });
        toast(res.message || '项目需求已提交，等待平台人工核验', 'success');
        location.hash = `#/projects/${res.id}`;
      }
    } catch (err) {
      handleError(err);
      setButtonBusy(submit, false);
    }
  });

  return { el, title: isEdit ? '编辑项目需求 · 寻建' : '发布项目需求 · 寻建' };
}
