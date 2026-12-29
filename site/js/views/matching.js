import { apiFetch } from '../api.js';
import {
  esc, fmtNum, icon, $, emptyState, badge, notice, sourceTypeBadge, qualityBadge, qualityLabel,
  sourceTypeLabel, progressBar
} from '../ui.js';

const WEIGHT_LABELS = {
  scale: '供应规模', region: '地区运距', price: '报价竞争力', quality: '质量等级', qualification: '资质达标'
};
const WEIGHT_MAX = { scale: 25, region: 15, price: 25, quality: 15, qualification: 20 };

export async function matchingView({ query }) {
  const el = document.createElement('div');
  el.className = 'page';

  const projectsData = await apiFetch('/projects?pageSize=36&sort=newest');
  let projectId = Number(query.get('projectId') || 0);
  if (!projectId && projectsData.items.length) projectId = projectsData.items[0].id;

  const headHtml = `
    <div class="breadcrumb"><a href="#/">首页</a><span>/</span><span>智能匹配</span></div>
    <div class="page-head">
      <div>
        <h1 class="page-title">智能匹配</h1>
        <p class="page-sub">按供应规模 25%、地区运距 15%、报价竞争力 25%、质量等级 15%、资质达标 20% 综合测算，为项目材料推荐已核验货源。匹配分仅供对接参考，不构成中标、成交或质量承诺。</p>
      </div>
      <div class="page-head-actions">
        <a class="btn btn-outline" href="#/offers">浏览货源大厅</a>
        <a class="btn btn-primary" href="#/projects">浏览项目大厅</a>
      </div>
    </div>`;

  if (!projectId) {
    el.innerHTML = `<div class="container">${headHtml}
      <div class="panel"><div class="panel-body">${emptyState({
        iconName: 'building', title: '还没有可匹配的已上线项目',
        text: '项目通过平台人工核验后，才能为材料计算匹配推荐。',
        action: '<a class="btn btn-primary" href="#/projects/new">发布项目需求</a>'
      })}</div></div></div>`;
    return { el, title: '智能匹配 · 寻建' };
  }

  const data = await apiFetch(`/matching?projectId=${projectId}`);
  const activeItems = projectsData.items.slice();
  if (!activeItems.some((p) => p.id === data.project.id)) {
    activeItems.unshift({ id: data.project.id, title: data.project.title, city: data.project.city, pending: true });
  }

  const candidateHtml = (c, materialId) => {
    const credit = c.enterprise_credit ? `<span class="tag">信用 ${esc(c.enterprise_credit.grade)} · ${esc(c.enterprise_credit.score)}</span>` : '';
    return `
      <div class="candidate">
        <div class="candidate-head">
          <div class="list-main">
            <div class="list-title">${esc(c.supplier_name)} <span class="muted" style="font-weight:500">· ${esc(c.enterprise_name)}</span> ${credit}</div>
            <div class="list-sub">${icon('pin', 13)} ${esc(c.supplier_city || '城市未填')} · 报价 <strong style="color:var(--accent)">¥${esc(fmtNum(c.price))}/${esc(c.unit)}</strong> · 月供 ${esc(fmtNum(c.monthly_qty))} ${esc(c.unit)} · 交期 ${esc(c.lead_days)} 天</div>
            <div class="chips" style="margin-top:7px">
              ${sourceTypeBadge(c.source_type)}
              ${qualityBadge(c.quality_grade)}
              <span class="tag">${esc(c.spec || '规格待确认')}</span>
              ${c.price_warning ? badge('价格提示', 'badge-amber') : ''}
            </div>
          </div>
          <div class="candidate-score">${esc(c.score)}<small>匹配分 / 100</small></div>
        </div>
        <div class="breakdown-bars">
          ${Object.entries(WEIGHT_LABELS).map(([key, label]) => {
            const value = Number(c.breakdown[key] || 0);
            const pct = Math.max(0, Math.min(100, (value / WEIGHT_MAX[key]) * 100));
            return `<div class="breakdown-bar">
              <div class="bar-label"><span>${esc(label)}</span><span>${esc(value)}/${WEIGHT_MAX[key]}</span></div>
              <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
            </div>`;
          }).join('')}
        </div>
        ${c.note ? `<p class="small muted" style="margin-top:10px">${esc(c.note)}</p>` : ''}
        <div class="inline-actions" style="margin-top:12px">
          <a class="btn btn-outline btn-sm" href="#/offers/${c.id}">查看货源</a>
          <a class="btn btn-primary btn-sm" href="#/projects/${projectId}?material=${materialId}">去项目页报价</a>
        </div>
      </div>`;
  };

  el.innerHTML = `
    <div class="container">
      ${headHtml}
      <div class="filter-card">
        <div class="inline-form">
          <div class="field">
            <label for="match-project">选择已上线项目</label>
            <select id="match-project">
              ${activeItems.map((p) => `<option value="${p.id}" ${p.id === data.project.id ? 'selected' : ''}>${esc(p.title)} · ${esc(p.city || '')}${p.pending ? '（待核验）' : ''}</option>`).join('')}
            </select>
          </div>
          <a class="btn btn-outline" href="#/projects/${projectId}">查看项目详情</a>
        </div>
        <div class="weights-row">
          ${Object.entries(WEIGHT_LABELS).map(([key, label]) => `<span class="badge badge-outline">${esc(label)} ${WEIGHT_MAX[key]}%</span>`).join('')}
        </div>
      </div>

      ${notice('info', `当前项目：<strong>${esc(data.project.title)}</strong>（${esc(data.project.city || '城市待定')}） · 智能匹配仅推荐已通过平台核验的货源，急售与经济型货源在高安全项目中会被自动屏蔽。`)}
      <div class="matching-grid" style="margin-top:16px">
        ${data.materials.length ? data.materials.map((m) => `
          <div class="matching-card">
            <div class="matching-head">
              <div>
                <div class="matching-title">${esc(m.material.name)} <span class="muted" style="font-size:13px;font-weight:500">${esc(m.material.spec || '')}</span></div>
                <div class="small muted" style="margin-top:4px">需求 ${esc(fmtNum(m.material.quantity))} ${esc(m.material.unit)} · 已锁定 ${esc(fmtNum(m.material.locked_quantity))} ${esc(m.material.unit)} · 目标单价 ${m.material.target_price ? `¥${esc(fmtNum(m.material.target_price))}` : '未填写'}</div>
                ${progressBar(m.material.quantity > 0 ? Math.min(100, (m.material.locked_quantity / m.material.quantity) * 100) : 0, true)}
              </div>
              <div class="chips">${m.candidates.length ? badge(`${m.candidates.length} 个推荐货源`, 'badge-green') : badge('暂无可推荐货源', 'badge-outline')}</div>
            </div>
            ${m.screened > 0 ? `<p class="small" style="color:#8a5a0d;margin-top:10px">${icon('alert', 13)} ${esc(m.note || '高安全项目已屏蔽不适用货源')}：已屏蔽 ${esc(m.screened)} 条急售 / 经济型货源。</p>` : (m.note ? `<p class="small muted" style="margin-top:10px">${esc(m.note)}</p>` : '')}
            ${m.candidates.length ? m.candidates.map((c) => candidateHtml(c, m.material.id)).join('') : `<div class="empty" style="padding:22px 0 4px"><h3>暂无匹配货源</h3><p style="margin-bottom:0">可在货源大厅搜索同材料品类，或等待供应商上架经核验的货源。</p></div>`}
          </div>`).join('') : emptyState({ iconName: 'file', title: '该项目没有材料明细', text: '请项目发布方补充材料清单后重新核验。' })}
      </div>
      <p class="small muted" style="margin-top:16px">${esc(data.disclaimer || '匹配分仅为规则测算结果，仅供对接参考。')}</p>
    </div>`;

  const select = $('#match-project', el);
  select.addEventListener('change', () => {
    location.hash = `#/matching?projectId=${select.value}`;
  });

  return { el, title: '智能匹配 · 寻建' };
}
