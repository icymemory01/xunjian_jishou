import { state } from '../store.js';
import { apiFetch, uploadFile } from '../api.js';
import {
  esc, fmtNum, icon, $, $$, toast, handleError, setButtonBusy, notice
} from '../ui.js';

const STEP_LABELS = ['基本信息', '状态描述', '资料情况', '交易意向'];

function errorPage(message) {
  const el = document.createElement('div');
  el.className = 'page';
  el.innerHTML = `<div class="container page-narrow"><div class="page-error"><div class="empty-icon">!</div><h2>暂时不能发布 / 编辑货源</h2><p>${esc(message)}</p><a class="btn btn-primary" href="#/seller">返回卖家中心</a></div></div>`;
  return { el, title: '发布货源 · 寻建' };
}

function classifyClient(rule, price) {
  if (!rule || !Number.isFinite(price) || price <= 0) return null;
  const low = Number(rule.market_low);
  const high = Number(rule.market_high);
  const mid = (low + high) / 2;
  const cutoff = low * Number(rule.explainable_ratio);
  const check = price < cutoff ? 'abnormal' : price < low ? 'low' : 'normal';
  const deviation = Math.round(((mid - price) / mid) * 1000) / 10;
  return { low, high, mid, cutoff, check, deviation };
}

export async function publishView({ params, query }) {
  const user = state.user;
  if (!user) return errorPage('请先登录。');
  if (user.isOperator) return errorPage('平台运营账号不能发布货源，请使用普通账号。');
  const isEdit = Boolean(params.id);
  let detail = null;
  if (isEdit) {
    detail = await apiFetch(`/listings/${params.id}`);
    if (!detail.viewer.is_owner) return errorPage('只能编辑自己发布的货源。');
    if (!['active', 'offline', 'expired'].includes(detail.listing.status)) {
      return errorPage('被拦截或申诉中的货源不能直接修改；被拦截货源请在卖家中心提交申诉说明。');
    }
  }
  const src = detail ? detail.listing : null;
  const boot = state.bootstrap || {};
  const dict = boot.dictionaries || {};
  const rules = dict.price_rules || [];
  const categories = rules.map((r) => r.category);

  const formState = {
    zone: src ? src.zone : (query.get('zone') === 'urgent' ? 'urgent' : 'regular'),
    category: src ? src.category : '',
    spec: src ? src.spec : '',
    diameter: src ? src.diameter : '',
    length: src ? src.length : '',
    material_grade: src ? src.material_grade : '',
    quantity: src ? src.quantity : '',
    city: src ? src.city : (user.city || ''),
    location: src ? src.location : '',
    scene_tags: src ? [...(src.scene_tags || [])] : [],
    storage_duration: src ? src.storage_duration : '',
    rust_level: src ? src.rust_level : '',
    rust_description: src ? src.rust_description : '',
    shape_description: src ? src.shape_description : '',
    mixed_specs: src ? Boolean(src.mixed_specs) : false,
    is_new: src ? Boolean(src.is_new) : false,
    has_warranty: src ? Boolean(src.has_warranty) : false,
    has_id_mark: src ? Boolean(src.has_id_mark) : false,
    can_inspect: src ? Boolean(src.can_inspect) : false,
    can_small_trial: src ? Boolean(src.can_small_trial) : false,
    description: src ? src.description : '',
    price_reason: src ? src.price_reason : '',
    price: src ? src.price : '',
    negotiable: src ? Boolean(src.negotiable) : true,
    pickup_required: src ? Boolean(src.pickup_required) : false,
    contact_phone: src ? src.contact_phone : (user.phone || ''),
    contact_wechat: src ? (src.contact_wechat || '') : '',
    images: src ? (src.images || []).map((id) => ({ id, name: `已有图片 #${id}` })) : [],
    confirm_truth: false,
    confirm_noinspect: false,
    confirm_noforge: false
  };
  if (formState.zone === 'regular') {
    formState.is_new = true;
    formState.has_warranty = true;
  }
  let step = 1;

  const el = document.createElement('div');
  el.className = 'page';
  el.innerHTML = `
    <div class="container page-narrow">
      <div class="breadcrumb"><a href="#/seller">卖家中心</a><span>/</span><span>${isEdit ? '编辑货源' : '发布货源'}</span></div>
      <div class="page-head">
        <div>
          <h1 class="page-title">${isEdit ? '编辑货源' : '发布货源'}</h1>
          <p class="page-sub">分四步填写：基本信息、状态描述、资料情况、交易意向。每步只问一组问题；不要求提交质检资料，但影响判断的信息要讲清楚。提交前必须确认“平台不质检”。</p>
        </div>
        <div class="page-head-actions"><a class="btn btn-outline" href="#/seller">返回卖家中心</a></div>
      </div>
      ${isEdit && src.status !== 'active' ? `<div class="notice notice-warn" style="margin-bottom:14px">当前货源状态为「${src.status === 'offline' ? '已下架' : '已过期'}」。保存后会按当前行情规则检查并重新上架；如报价处于异常区间会被自动拦截。</div>` : ''}
      <div class="wizard-card card">
        <div class="step-progress" id="step-progress">
          ${STEP_LABELS.map((label, idx) => `<div class="step-item" data-step="${idx + 1}"><span class="step-dot">${idx + 1}</span><span class="step-label">${esc(label)}</span></div>`).join('')}
        </div>
        <div id="wizard-panel"></div>
      </div>
    </div>`;

  const panel = $('#wizard-panel', el);
  const setProgress = () => {
    $$('.step-item', el).forEach((node) => {
      const n = Number(node.dataset.step);
      node.classList.toggle('active', n === step);
      node.classList.toggle('done', n < step);
    });
  };

  const collectStep = () => {
    const layer = panel;
    if (step === 1) {
      const z = layer.querySelector('input[name="zone"]:checked');
      if (z) formState.zone = z.value;
      formState.category = (layer.querySelector('#w-category')?.value || '').trim();
      formState.spec = (layer.querySelector('#w-spec')?.value || '').trim();
      formState.diameter = (layer.querySelector('#w-diameter')?.value || '').trim();
      formState.length = (layer.querySelector('#w-length')?.value || '').trim();
      formState.material_grade = (layer.querySelector('#w-grade')?.value || '').trim();
      formState.quantity = (layer.querySelector('#w-quantity')?.value || '').trim();
      formState.city = (layer.querySelector('#w-city')?.value || '').trim();
      formState.location = (layer.querySelector('#w-location')?.value || '').trim();
      formState.scene_tags = $$('input[name="scene"]:checked', layer).map((n) => n.value);
    } else if (step === 2) {
      formState.storage_duration = layer.querySelector('#w-storage')?.value || '';
      formState.rust_level = layer.querySelector('#w-rust')?.value || '';
      formState.rust_description = (layer.querySelector('#w-rust-text')?.value || '').trim();
      formState.shape_description = (layer.querySelector('#w-shape')?.value || '').trim();
      formState.mixed_specs = Boolean(layer.querySelector('#w-mixed')?.checked);
      formState.description = (layer.querySelector('#w-description')?.value || '').trim();
    } else if (step === 3) {
      formState.is_new = Boolean(layer.querySelector('#w-is-new')?.checked);
      formState.has_warranty = Boolean(layer.querySelector('#w-warranty')?.checked);
      formState.has_id_mark = Boolean(layer.querySelector('#w-id-mark')?.checked);
      formState.can_inspect = Boolean(layer.querySelector('#w-inspect')?.checked);
      formState.can_small_trial = Boolean(layer.querySelector('#w-trial')?.checked);
      if (formState.zone === 'regular') { formState.is_new = true; formState.has_warranty = true; }
    } else if (step === 4) {
      formState.price = (layer.querySelector('#w-price')?.value || '').trim();
      formState.price_reason = (layer.querySelector('#w-price-reason')?.value || '').trim();
      formState.negotiable = Boolean(layer.querySelector('#w-negotiable')?.checked);
      formState.pickup_required = Boolean(layer.querySelector('#w-pickup')?.checked);
      formState.contact_phone = (layer.querySelector('#w-contact-phone')?.value || '').trim();
      formState.contact_wechat = (layer.querySelector('#w-contact-wechat')?.value || '').trim();
      formState.confirm_truth = Boolean(layer.querySelector('#w-confirm-truth')?.checked);
      formState.confirm_noinspect = Boolean(layer.querySelector('#w-confirm-noinspect')?.checked);
      formState.confirm_noforge = Boolean(layer.querySelector('#w-confirm-noforge')?.checked);
    }
  };

  const validateStep = () => {
    if (step === 1) {
      if (!formState.category) return '请选择品类';
      if (!formState.spec) return '请填写规格';
      if (!Number.isFinite(Number(formState.quantity)) || Number(formState.quantity) <= 0) return '数量 / 重量必须大于 0';
      if (!formState.city) return '请填写存放城市';
      if (formState.zone === 'urgent' && !formState.scene_tags.length) return '急售货源至少选择一个适用场景标签';
    } else if (step === 2) {
      if (formState.zone === 'urgent') {
        if (!formState.storage_duration) return '请选择存放时长';
        if (!formState.rust_level) return '请选择锈蚀外观';
      }
      if (formState.description.length < 10) return '补充说明至少 10 个字符，把影响判断的信息讲清楚';
    } else if (step === 3) {
      if (formState.zone === 'regular' && (!formState.is_new || !formState.has_warranty)) return '常规货源需确认该货源为新货并带质保资料；不满足请发布到急售区';
    } else if (step === 4) {
      const price = Number(formState.price);
      if (!Number.isFinite(price) || price <= 0) return '请填写正确的期望价格';
      const rule = rules.find((r) => r.category === formState.category);
      const ev = classifyClient(rule, price);
      if (ev && ev.check === 'low' && !formState.price_reason) return '当前报价低于同品类参考区间，需要填写低价原因';
      if (!/^1[3-9]\d{9}$/.test(formState.contact_phone)) return '请填写正确的 11 位联系电话';
      if (!formState.confirm_truth || !formState.confirm_noinspect || !formState.confirm_noforge) return '提交前请确认信息真实、来源合法、平台不质检以及未上传伪造担保素材';
    }
    return '';
  };

  const renderStep = () => {
    setProgress();
    const layer = panel;
    if (step === 1) {
      const isRegular = formState.zone === 'regular';
      layer.innerHTML = `
        <div class="step-pane">
          <h2 class="wizard-title">第一步 · 基本信息</h2>
          <p class="wizard-sub">决定能否被搜到。低价、状态不确定的尾货 / 余料请选择“急售区”；新货并带质保资料请选择“常规货源”。</p>
          <div class="zone-choice">
            <label class="zone-option ${formState.zone === 'regular' ? 'selected' : ''}"><input type="radio" name="zone" value="regular" ${formState.zone === 'regular' ? 'checked' : ''}><div><strong>常规货源</strong><span>新货、带完整质保资料的合规货源；适合常规与严格档项目</span></div></label>
            <label class="zone-option ${formState.zone === 'urgent' ? 'selected' : ''}"><input type="radio" name="zone" value="urgent" ${formState.zone === 'urgent' ? 'checked' : ''}><div><strong>急售区</strong><span>尾货、余料、旧库存等低价、状态不确定货源；平台不质检</span></div></label>
          </div>
          <div class="form-grid">
            <div class="field"><label for="w-category">品类<span class="req">*</span></label><select id="w-category">${['<option value="">请选择</option>', ...categories.map((c) => `<option value="${esc(c)}" ${formState.category === c ? 'selected' : ''}>${esc(c)}</option>`)].join('')}</select></div>
            <div class="field"><label for="w-spec">规格<span class="req">*</span></label><input id="w-spec" type="text" maxlength="80" value="${esc(formState.spec)}" placeholder="例如：HRB400 Φ16-Φ25 余料"></div>
            <div class="field"><label for="w-diameter">直径</label><input id="w-diameter" type="text" maxlength="30" value="${esc(formState.diameter)}" placeholder="例如：Φ12-Φ25"></div>
            <div class="field"><label for="w-length">长度</label><input id="w-length" type="text" maxlength="30" value="${esc(formState.length)}" placeholder="例如：1.5-4m / 12m / 卷板"></div>
            <div class="field"><label for="w-grade">材质 / 牌号</label><input id="w-grade" type="text" maxlength="40" value="${esc(formState.material_grade)}" placeholder="例如：HRB400 / Q235B / Q355B"></div>
            <div class="field"><label for="w-quantity">数量 / 重量（吨）<span class="req">*</span></label><input id="w-quantity" type="number" step="any" min="0.0001" value="${esc(formState.quantity)}" placeholder="例如：18.5"></div>
            <div class="field"><label for="w-city">存放城市<span class="req">*</span></label><input id="w-city" type="text" maxlength="30" value="${esc(formState.city)}" placeholder="例如：杭州"></div>
            <div class="field"><label for="w-location">存放地点</label><input id="w-location" type="text" maxlength="100" value="${esc(formState.location)}" placeholder="区县、仓库或堆场（不公开精确门牌）"></div>
          </div>
          <div class="field scene-field" id="w-scene-field" ${isRegular ? 'hidden' : ''}>
            <label>适用场景标签<span class="req">*</span>（宽松档用途）</label>
            <div class="scene-check-grid">${(dict.scene_tags || []).map((tag) => `<label class="chip-check"><input type="checkbox" name="scene" value="${esc(tag)}" ${formState.scene_tags.includes(tag) ? 'checked' : ''}><span>${esc(tag)}</span></label>`).join('')}</div>
            <span class="field-hint">不按“好货 / 坏货”分级，而是由你选择这货源会被用在哪些场景。严格档项目不展示急售货源。</span>
          </div>
        </div>`;
      $$('input[name="zone"]', layer).forEach((radio) => radio.addEventListener('change', () => {
        collectStep();
        if (radio.value === 'urgent') {
          formState.is_new = false;
          formState.has_warranty = false;
        }
        renderStep();
      }));
    } else if (step === 2) {
      const isUrgent = formState.zone === 'urgent';
      layer.innerHTML = `
        <div class="step-pane">
          <h2 class="wizard-title">第二步 · 状态描述</h2>
          <p class="wizard-sub">用文字把“看得见的状态”讲清楚，不要求你判断能不能用。客观事实陈述优先，避免“质量好”“几乎全新”等主观结论。${isUrgent ? '' : '常规货源请说明新货状态并补充必要信息。'}</p>
          <div class="form-grid">
            <div class="field"><label for="w-storage">存放时长${isUrgent ? '<span class="req">*</span>' : ''}</label><select id="w-storage"><option value="">请选择</option>${(dict.storage_durations || []).map((s) => `<option value="${esc(s)}" ${formState.storage_duration === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
            <div class="field"><label for="w-rust">锈蚀外观${isUrgent ? '<span class="req">*</span>' : ''}</label><select id="w-rust"><option value="">请选择</option>${(dict.rust_levels || []).map((s) => `<option value="${esc(s)}" ${formState.rust_level === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
            <div class="field full"><label for="w-rust-text">锈蚀 / 外观事实描述</label><textarea id="w-rust-text" rows="3" maxlength="500" placeholder="例如：表面有零星浮锈，直条为主，端头有少量弯折，未见明显截面损失。">${esc(formState.rust_description)}</textarea></div>
            <div class="field"><label for="w-shape">形态与捆扎</label><input id="w-shape" type="text" maxlength="200" value="${esc(formState.shape_description)}" placeholder="例如：直条为主，部分弯折，带捆；或卷板外层锈蚀"></div>
            <div class="field checkbox-field"><label class="check-row"><input type="checkbox" id="w-mixed" ${formState.mixed_specs ? 'checked' : ''}><span>混规格（多种长度 / 规格混放）</span></label></div>
            <div class="field full"><label for="w-description">补充说明<span class="req">*</span></label><textarea id="w-description" rows="4" maxlength="1000" placeholder="写清楚影响判断的信息：来源情况、堆放环境、使用限制、是否可看货 / 试提、急售原因等。">${esc(formState.description)}</textarea><span class="field-hint">至少 10 个字符；说明越完整，越有助于买家判断，也越不容易被举报为描述含糊。</span></div>
          </div>
        </div>`;
    } else if (step === 3) {
      const isRegular = formState.zone === 'regular';
      layer.innerHTML = `
        <div class="step-pane">
          <h2 class="wizard-title">第三步 · 资料情况</h2>
          <p class="wizard-sub">把“有没有资料”作为客观事实呈现，由买家自行权衡。平台不对质保资料、编号标识、图片和视频的真实性作担保，也不把这些作为信用加分项。</p>
          ${isRegular ? `<div class="notice notice-info" style="margin-bottom:14px">常规货源区承接新货并带质保资料的合规货源；以下两项已自动确认为“有”，请确保信息真实。</div>` : ''}
          <div class="doc-check-grid">
            <label class="check-card"><input type="checkbox" id="w-is-new" ${formState.is_new || isRegular ? 'checked' : ''} ${isRegular ? 'disabled' : ''}><div><strong>卖家声明为新货</strong><span>${isRegular ? '常规货源必须为新货' : '如为旧库存 / 拆旧料，请不要勾选'}</span></div></label>
            <label class="check-card"><input type="checkbox" id="w-warranty" ${formState.has_warranty || isRegular ? 'checked' : ''} ${isRegular ? 'disabled' : ''}><div><strong>有质保资料</strong><span>${isRegular ? '常规货源必须带质保资料' : '有无如实标注，平台不担保真实性'}</span></div></label>
            <label class="check-card"><input type="checkbox" id="w-id-mark" ${formState.has_id_mark ? 'checked' : ''}><div><strong>有编号标识</strong><span>仅标注有无，不因编号 / 照片 / 视频加分</span></div></label>
            <label class="check-card"><input type="checkbox" id="w-inspect" ${formState.can_inspect ? 'checked' : ''}><div><strong>可现场看货</strong><span>支持预约现场看货 / 自行验货</span></div></label>
            <label class="check-card"><input type="checkbox" id="w-trial" ${formState.can_small_trial ? 'checked' : ''}><div><strong>可小批量试提</strong><span>可与卖家协商小批量试提</span></div></label>
          </div>
          <div class="notice notice-warn">不允许上传伪造的质保资料、编号照片或“官方截图”作为担保素材；如出现，按违规信息处置。</div>
        </div>`;
    } else {
      const rule = rules.find((r) => r.category === formState.category);
      const ev = classifyClient(rule, Number(formState.price));
      const reasonRequired = ev && ev.check === 'low';
      layer.innerHTML = `
        <div class="step-pane">
          <h2 class="wizard-title">第四步 · 交易意向</h2>
          <p class="wizard-sub">平台不参与议价与成交，也不代收代付。这里只记录你的期望价格、是否可议、是否需自提及联系方式。</p>
          <div class="form-grid">
            <div class="field"><label for="w-price">期望价格（元/吨）<span class="req">*</span></label><input id="w-price" type="number" step="any" min="0.0001" value="${esc(formState.price)}" placeholder="例如：2850"></div>
            <div class="field"><label>同品类参考区间</label><div class="static-value">${rule ? `¥${esc(fmtNum(rule.market_low))} – ${esc(fmtNum(rule.market_high))} /吨（中位价 ¥${esc(fmtNum((rule.market_low + rule.market_high) / 2))}）` : '选择品类后显示'}</div></div>
            <div class="field full" id="price-preview-field">${ev ? pricePreviewHtml(ev) : '<span class="field-hint">填写价格后显示参考区间判断与低价说明提示。</span>'}</div>
            <div class="field full"><label for="w-price-reason">低价原因${reasonRequired ? '<span class="req">*</span>' : ''}</label><textarea id="w-price-reason" rows="2" maxlength="300" placeholder="当报价低于参考区间时必填：说明急售原因、批次、状态或使用限制。">${esc(formState.price_reason)}</textarea><span class="field-hint">报价低于参考区间下限时，系统会标记“低于参考区间”并要求说明；低于可解释下限会进入自动拦截与申诉复核流程。</span></div>
            <div class="field checkbox-field"><label class="check-row"><input type="checkbox" id="w-negotiable" ${formState.negotiable ? 'checked' : ''}><span>可议价</span></label></div>
            <div class="field checkbox-field"><label class="check-row"><input type="checkbox" id="w-pickup" ${formState.pickup_required ? 'checked' : ''}><span>需自提</span></label></div>
            <div class="field"><label for="w-contact-phone">联系电话<span class="req">*</span></label><input id="w-contact-phone" type="tel" maxlength="11" value="${esc(formState.contact_phone)}"></div>
            <div class="field"><label for="w-contact-wechat">微信（可选）</label><input id="w-contact-wechat" type="text" maxlength="60" value="${esc(formState.contact_wechat)}"></div>
            <div class="field full">
              <label>卖家自行展示图片（最多 6 张，单张不超过 5MB）</label>
              <input id="w-images-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple>
              <div class="small muted" id="w-image-hint">图片仅作为卖家自行展示，平台不对真实性作判断，也不作为信用加分项。</div>
              <div class="image-list" id="w-image-list"></div>
            </div>
          </div>
          <div class="confirm-box">
            <label class="check-row"><input type="checkbox" id="w-confirm-truth" ${formState.confirm_truth ? 'checked' : ''}><span>我确认以上信息真实、来源合法，并愿意对描述与实物不符承担相应责任。</span></label>
            <label class="check-row"><input type="checkbox" id="w-confirm-noinspect" ${formState.confirm_noinspect ? 'checked' : ''}><span>我已知悉：平台不质检、不出具质量结论、不担保交易；急售区货源状态以实物为准。</span></label>
            <label class="check-row"><input type="checkbox" id="w-confirm-noforge" ${formState.confirm_noforge ? 'checked' : ''}><span>我承诺不上传伪造的质保资料、编号照片或“官方截图”作为担保素材，不以视频 / 编号作为平台背书依据。</span></label>
          </div>
        </div>`;
      const priceInput = $('#w-price', layer);
      const updatePreview = () => {
        const ev2 = classifyClient(rule, Number(priceInput.value));
        const field = $('#price-preview-field', layer);
        if (field) field.innerHTML = ev2 ? pricePreviewHtml(ev2) : '<span class="field-hint">填写价格后显示参考区间判断与低价说明提示。</span>';
        const reasonLabel = layer.querySelector('label[for="w-price-reason"]');
        if (reasonLabel) reasonLabel.innerHTML = `低价原因${ev2 && ev2.check === 'low' ? '<span class="req">*</span>' : ''}`;
      };
      priceInput.addEventListener('input', updatePreview);
      renderImageList(layer);
      bindImageUpload(layer);
    }
    const actions = document.createElement('div');
    actions.className = 'wizard-actions';
    actions.innerHTML = `${step > 1 ? '<button type="button" class="btn btn-outline" id="wizard-prev">上一步</button>' : '<a class="btn btn-outline" href="#/seller">取消</a>'}<span class="wizard-step-text">第 ${step} / 4 步</span><button type="button" class="btn btn-primary" id="wizard-next">${step === 4 ? (isEdit ? '保存并重新上架' : '提交发布') : '下一步'}</button>`;
    layer.appendChild(actions);
    $('#wizard-prev', layer)?.addEventListener('click', () => { collectStep(); step -= 1; renderStep(); });
    $('#wizard-next', layer).addEventListener('click', async () => {
      collectStep();
      const err = validateStep();
      if (err) { toast(err, 'warn'); return; }
      if (step < 4) { step += 1; renderStep(); return; }
      const btn = $('#wizard-next', layer);
      setButtonBusy(btn, true, isEdit ? '保存中…' : '发布中…');
      const priceNum = Number(formState.price);
      const body = {
        zone: formState.zone, category: formState.category, spec: formState.spec, diameter: formState.diameter,
        length: formState.length, material_grade: formState.material_grade, quantity: Number(formState.quantity),
        price: priceNum, city: formState.city, location: formState.location, scene_tags: formState.scene_tags,
        storage_duration: formState.storage_duration, rust_level: formState.rust_level, rust_description: formState.rust_description,
        shape_description: formState.shape_description, mixed_specs: formState.mixed_specs,
        is_new: formState.zone === 'regular' ? true : formState.is_new, has_warranty: formState.zone === 'regular' ? true : formState.has_warranty,
        has_id_mark: formState.has_id_mark, can_inspect: formState.can_inspect, can_small_trial: formState.can_small_trial,
        description: formState.description, price_reason: formState.price_reason, negotiable: formState.negotiable,
        pickup_required: formState.pickup_required, contact_phone: formState.contact_phone, contact_wechat: formState.contact_wechat,
        images: formState.images.map((im) => im.id)
      };
      try {
        const res = isEdit
          ? await apiFetch(`/listings/${detail.listing.id}`, { method: 'PUT', body })
          : await apiFetch('/listings', { method: 'POST', body });
        toast(res.message || (isEdit ? '货源已保存' : '货源已发布'), res.status === 'blocked' ? 'warn' : 'success', 6000);
        if (res.status === 'blocked') location.hash = '#/seller?tab=listings';
        else location.hash = `#/listings/${res.id}`;
      } catch (e) {
        handleError(e);
        setButtonBusy(btn, false);
      }
    });
  };

  function pricePreviewHtml(ev) {
    if (ev.check === 'abnormal') {
      return notice('danger', `<strong>异常区间：</strong>该报价低于可解释下限 ¥${esc(fmtNum(ev.cutoff))}/吨（参考下限的 ${esc(Math.round((ev.cutoff / ev.low) * 100))}%）。提交后系统会自动拦截，不公开展示；你需要到卖家中心补充申诉说明，由平台运营复核。`);
    }
    if (ev.check === 'low') {
      return notice('warn', `<strong>低于参考区间：</strong>该报价较中位价低约 ${esc(Math.abs(ev.deviation))}%，处于可解释区间（未低于 ¥${esc(fmtNum(ev.cutoff))}/吨）。需要填写低价原因；系统会标记“低于参考区间”，不会直接拦截。`);
    }
    return notice('success', `<strong>处于参考区间内：</strong>该报价较参考中位价${ev.deviation >= 0 ? '低' : '高'}约 ${esc(Math.abs(ev.deviation))}%。参考区间只用于风险提示，不代表成交价。`);
  }

  function renderImageList(layer) {
    const list = $('#w-image-list', layer);
    if (!list) return;
    list.innerHTML = formState.images.length
      ? formState.images.map((im) => `<span class="image-chip">${esc(im.name)} <button type="button" data-remove-image="${im.id}" aria-label="移除图片">×</button></span>`).join('')
      : '<span class="small muted">暂无图片</span>';
    list.querySelectorAll('[data-remove-image]').forEach((btn) => btn.addEventListener('click', () => {
      formState.images = formState.images.filter((im) => Number(im.id) !== Number(btn.dataset.removeImage));
      renderImageList(layer);
    }));
  }

  function bindImageUpload(layer) {
    const input = $('#w-images-input', layer);
    if (!input) return;
    input.addEventListener('change', async () => {
      const files = Array.from(input.files || []);
      if (!files.length) return;
      if (formState.images.length + files.length > 6) { toast('最多上传 6 张图片', 'warn'); input.value = ''; return; }
      const hint = $('#w-image-hint', layer);
      for (const file of files) {
        if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) { toast(`不支持的文件类型：${file.name}`, 'warn'); continue; }
        if (file.size > 5 * 1024 * 1024) { toast(`${file.name} 超过 5MB`, 'warn'); continue; }
        hint.textContent = `正在上传 ${file.name}…`;
        try {
          const up = await uploadFile(file, 'image');
          formState.images.push({ id: up.id, name: up.name });
          renderImageList(layer);
        } catch (err) { handleError(err); }
      }
      hint.textContent = '图片仅作为卖家自行展示，平台不对真实性作判断，也不作为信用加分项。';
      input.value = '';
    });
  }

  renderStep();
  return { el, title: isEdit ? '编辑货源 · 寻建' : '发布货源 · 寻建' };
}
