import { apiFetch } from '../api.js';
import {
  esc, fmtNum, fmtDate, icon, $, $$, qsString, pager, emptyState, badge, statusBadge,
  sourceTypeLabel, notice, toast, handleError, refreshView, openModal, setButtonBusy, safeHttpUrl, clueKindLabel
} from '../ui.js';

function gradeClass(grade) {
  if (['AAA', 'AA', 'A'].includes(grade)) return 'badge-green';
  if (grade === 'B') return 'badge-blue';
  if (grade === 'C') return 'badge-amber';
  return 'badge-red';
}

function subnav(active) {
  return `
    <div class="subnav">
      <a href="#/credit" class="${active === 'credit' ? 'active' : ''}">企业信用</a>
      <a href="#/announcements" class="${active === 'announcements' ? 'active' : ''}">商会公告归档</a>
    </div>`;
}

export async function creditListView({ query }) {
  const q = query.get('q') || '';
  const page = query.get('page') || '1';
  const data = await apiFetch(`/enterprises${qsString({ q, page, pageSize: '12' })}`);
  const el = document.createElement('div');
  el.className = 'page';
  const hrefFor = (p) => `#/credit${qsString({ q, page: p > 1 ? p : '' })}`;

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/">首页</a><span>/</span><span>信用中心</span></div>
      <div class="page-head">
        <div>
          <h1 class="page-title">信用中心</h1>
          <p class="page-sub">归集企业资质、履约记录、商会荣誉、违规通报、举报与更新线索及黑名单，形成公开、可追溯的企业信用档案。信用分只作平台规则测算展示，不代表平台担保，也不替代司法信用。</p>
        </div>
        <div class="page-head-actions">
          <a class="btn btn-outline" href="#/offers">已核验货源</a>
          <a class="btn btn-outline" href="#/announcements">商会公告</a>
        </div>
      </div>
      ${subnav('credit')}
      <div class="filter-card">
        <form class="inline-form" id="credit-search-form">
          <div class="field">
            <label for="credit-q">搜索企业</label>
            <input id="credit-q" type="search" maxlength="60" value="${esc(q)}" placeholder="企业名称、统一社会信用代码或城市">
          </div>
          <div class="inline-actions">
            <button class="btn btn-dark" type="submit">搜索</button>
            <a class="btn btn-outline" href="#/credit">重置</a>
          </div>
        </form>
      </div>
      <div class="results-meta">
        <span>已通过审核企业 <strong>${esc(fmtNum(data.total, 0))}</strong> 家</span>
        <span>第 ${esc(data.page)} / ${esc(data.pages)} 页</span>
      </div>
      ${data.items.length ? `
      <div class="cards-grid">
        ${data.items.map((e) => `
          <article class="card card-pad hover-lift">
            <div class="list-row" style="border-bottom:0;padding:0;align-items:flex-start">
              <div class="list-main">
                <a class="project-title" href="#/credit/${e.id}">${esc(e.name)}</a>
                <div class="project-meta"><span>${icon('pin', 13)} ${esc(e.city || '城市未填')}</span><span>信用代码：${esc(e.credit_code)}</span></div>
              </div>
              <div class="score-ring" style="--score-deg:${esc(Math.round((e.credit.score / 100) * 360))}deg;width:82px;height:82px">
                <div class="score-ring-inner" style="width:62px;height:62px"><strong style="font-size:19px">${esc(e.credit.score)}</strong><span style="font-size:9px">信用分</span></div>
              </div>
            </div>
            <div class="chips" style="margin-top:12px">
              ${badge(`平台测算 ${e.credit.grade}`, gradeClass(e.credit.grade))}
              ${badge(`荣誉 ${e.credit.counts.honor}`, 'badge-outline')}
              ${badge(`违规 ${e.credit.counts.violation}`, e.credit.counts.violation ? 'badge-amber' : 'badge-outline')}
              ${e.credit.counts.blacklist ? badge(`风险名单 ${e.credit.counts.blacklist}`, 'badge-red') : ''}
            </div>
            <div class="kv-list" style="margin-top:14px">
              <div class="kv-row" style="padding-bottom:8px"><span class="kv-label">已核验供应商</span><span class="kv-value">${esc(e.verified.suppliers)} 家</span></div>
              <div class="kv-row"><span class="kv-label">已核验并上线货源</span><span class="kv-value">${esc(e.verified.offers)} 条</span></div>
            </div>
            <a class="btn btn-outline btn-sm btn-block" style="margin-top:14px" href="#/credit/${e.id}">查看信用档案</a>
          </article>`).join('')}
      </div>
      ${pager({ page: data.page, pages: data.pages, makeHref: hrefFor })}` : emptyState({
        iconName: 'shield', title: '没有找到已通过审核的企业',
        text: '企业提交资料并由平台管理员审核通过后，会进入信用中心。',
        action: '<a class="btn btn-outline" href="#/credit">清空搜索</a>'
      })}
      <p class="small muted" style="margin-top:16px">信用分计算：平台核验基准分 + 荣誉加分（每条 +2，上限 +10）− 违规扣分（每条 −6，上限 −30）− 风险名单扣分（列入 −25）。规则仅用于平台展示，不代表法律或商业信用结论。</p>
    </div>`;

  const form = $('#credit-search-form', el);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const qv = $('#credit-q', el).value.trim();
    location.hash = `#/credit${qsString({ q: qv })}`;
  });
  return { el, title: '信用中心 · 寻建' };
}

const RECORD_SECTIONS = [
  { kind: 'qualification', label: '资质核验' },
  { kind: 'performance', label: '履约记录' },
  { kind: 'honor', label: '商会荣誉' },
  { kind: 'violation', label: '违规通报' },
  { kind: 'blacklist', label: '风险名单' }
];

export async function creditDetailView({ params }) {
  const data = await apiFetch(`/enterprises/${params.id}`);
  const e = data.enterprise;
  const credit = data.credit;
  const el = document.createElement('div');
  el.className = 'page';
  const records = data.records || [];

  const recordHtml = (r) => {
    const url = safeHttpUrl(r.source_url);
    return `
      <div class="credit-record">
        <div class="credit-record-head">
          <div>
            <div class="credit-record-title">${esc(r.title)}</div>
            <div class="credit-record-meta">
              <span>${esc(r.source_name || '来源未填写')}</span>
              ${r.published_at ? `<span>发布日期：${esc(fmtDate(r.published_at))}</span>` : ''}
              ${r.valid_until ? `<span>有效期至：${esc(fmtDate(r.valid_until))}</span>` : ''}
            </div>
          </div>
          <span class="badge badge-outline">${esc(r.kind_label || '')}</span>
        </div>
        ${r.summary ? `<p>${esc(r.summary)}</p>` : ''}
        ${url ? `<p class="small" style="margin-top:8px">来源链接：<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a></p>` : (r.source_url ? `<p class="small muted" style="margin-top:8px">来源链接：${esc(r.source_url)}</p>` : '')}
      </div>`;
  };

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/credit">信用中心</a><span>/</span><span>企业信用档案</span></div>
      ${subnav('credit')}
      <div class="hero-card">
        <div class="tags">
          ${badge(e.status === 'active' ? '企业已通过平台审核' : '企业状态：待审核 / 未公开', e.status === 'active' ? 'badge-green' : 'badge-amber')}
          ${badge(e.city || '城市未填', 'badge-outline')}
          ${badge(`统一社会信用代码：${e.credit_code}`, 'badge-outline')}
        </div>
        <h1>${esc(e.name)}</h1>
        <div class="credit-score-box" style="margin-top:18px">
          <div class="score-ring" style="--score-deg:${esc(Math.round((credit.score / 100) * 360))}deg">
            <div class="score-ring-inner"><strong>${esc(credit.score)}</strong><span>平台测算分</span></div>
          </div>
          <div style="flex:1;min-width:240px">
            <div class="chips">${badge(`平台测算等级 ${credit.grade}`, `${gradeClass(credit.grade)} badge-lg`)}<span class="tag">已核验供应商 ${esc(data.verified.suppliers)} 家</span><span class="tag">已上线货源 ${esc(data.verified.offers)} 条</span><span class="tag">企业负责人 ${esc(data.members)} 人</span></div>
            <p class="small muted" style="margin-top:10px">信用分由平台核验基准分与已入档信用记录共同测算，仅作展示参考，不作为平台担保或交易决策的唯一依据。</p>
          </div>
        </div>
        <div class="credit-breakdown">
          <div class="breakdown-item"><span>平台核验基准分</span><strong>${esc(credit.base_score)}</strong></div>
          <div class="breakdown-item"><span>荣誉加分</span><strong class="text-green">+${esc(credit.breakdown.honor_add)}</strong></div>
          <div class="breakdown-item"><span>违规扣分</span><strong class="${credit.breakdown.violation_sub ? 'text-red' : ''}">-${esc(credit.breakdown.violation_sub)}</strong></div>
          <div class="breakdown-item"><span>风险名单扣分</span><strong class="${credit.breakdown.blacklist_sub ? 'text-red' : ''}">-${esc(credit.breakdown.blacklist_sub)}</strong></div>
        </div>
        <div class="inline-actions" style="margin-top:16px">
          <button class="btn btn-primary btn-sm" type="button" id="submit-clue-btn">${icon('alert', 15)} 提交举报 / 更新线索</button>
          <a class="btn btn-outline btn-sm" href="#/offers${qsString({ q: '' })}">查看平台货源</a>
        </div>
      </div>

      <div class="detail-grid" style="margin-top:18px">
        <div class="detail-main">
          <div class="panel">
            <div class="panel-head">
              <h3>${icon('shield', 17)} 信用档案</h3>
              <span class="small muted">仅展示已通过人工核验并归档的信息</span>
            </div>
            <div class="panel-body">
              ${RECORD_SECTIONS.map((sec) => {
                const list = records.filter((r) => r.kind === sec.kind);
                return `
                  <div class="credit-section-title">${esc(sec.label)} <span class="count">${list.length}</span></div>
                  ${list.length ? list.map(recordHtml).join('') : `<div class="credit-record"><span class="small muted">暂未归档${esc(sec.label)}信息</span></div>`}`;
              }).join('')}
            </div>
          </div>
          ${(data.acceptedClues || []).length ? `
          <div class="panel">
            <div class="panel-head"><h3>${icon('history', 17)} 举报与更新线索（已核验）</h3><span class="small muted">经平台管理员核验后归档</span></div>
            <div class="panel-body">
              ${data.acceptedClues.map((c) => {
                const url = safeHttpUrl(c.source_url);
                return `<div class="credit-record">
                  <div class="credit-record-head">
                    <div><div class="credit-record-title">${esc(c.title)}</div><div class="credit-record-meta"><span>${esc(clueKindLabel(c.kind))}</span><span>核验日期：${esc(fmtDate(c.reviewed_at || c.created_at))}</span></div></div>
                    <span class="badge badge-blue">已采纳</span>
                  </div>
                  <p>${esc(c.detail || '')}</p>
                  ${c.admin_note ? `<p class="small muted" style="margin-top:8px">处理说明：${esc(c.admin_note)}</p>` : ''}
                  ${url ? `<p class="small" style="margin-top:8px">来源链接：<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a></p>` : ''}
                </div>`;
              }).join('')}
            </div>
          </div>` : ''}
        </div>
        <aside class="detail-side">
          <div class="panel">
            <div class="panel-head"><h3>信用说明</h3></div>
            <div class="panel-body">
              <div class="research-note">
                信用档案中的商会荣誉、违规通报与公告来自公开信息归档，资质、履约、举报与更新线索经平台人工核验后入档。平台只做信息展示，不替代司法信用、行政监管结论或第三方检测结论。
              </div>
              <div class="divider"></div>
              <div class="kv-list">
                <div class="kv-row"><span class="kv-label">企业注册时间</span><span class="kv-value">${esc(fmtDate(e.created_at))}</span></div>
                <div class="kv-row"><span class="kv-label">平台核验基准分</span><span class="kv-value">${esc(credit.base_score)}</span></div>
                <div class="kv-row"><span class="kv-label">当前测算分</span><span class="kv-value"><strong>${esc(credit.score)}</strong>（${esc(credit.grade)}）</span></div>
              </div>
              <p class="small muted" style="margin-top:12px">如发现信息有误，可提交“更新线索”并附来源；管理员核验后处理。</p>
            </div>
          </div>
          <div class="panel">
            <div class="panel-head"><h3>相关入口</h3></div>
            <div class="panel-body">
              <div class="inline-actions">
                <a class="btn btn-outline btn-sm" href="#/announcements">商会公告归档</a>
                <a class="btn btn-outline btn-sm" href="#/credit">信用中心首页</a>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>`;

  const clueBtn = $('#submit-clue-btn', el);
  clueBtn.addEventListener('click', () => {
    openModal({
      title: '提交举报 / 更新线索',
      content: `
        <form id="clue-form">
          <div class="notice notice-info" style="margin-bottom:14px">线索提交后进入平台人工核验队列；核验通过后才会归档到信用档案。请勿提交虚假、侵权或与信用档案无关的信息。</div>
          <div class="form-grid">
            <div class="field">
              <label for="clue-kind">线索类型<span class="req">*</span></label>
              <select id="clue-kind" name="kind">
                <option value="report">举报线索</option>
                <option value="update">更新线索</option>
              </select>
            </div>
            <div class="field">
              <label for="clue-title">标题<span class="req">*</span></label>
              <input id="clue-title" name="title" type="text" maxlength="120" placeholder="4-120 个字符">
            </div>
            <div class="field full">
              <label for="clue-detail">线索内容<span class="req">*</span></label>
              <textarea id="clue-detail" name="detail" rows="4" maxlength="1000" placeholder="请写明事实、时间、涉及产品 / 批次与可核验的来源"></textarea>
            </div>
            <div class="field full">
              <label for="clue-source">来源链接</label>
              <input id="clue-source" name="source_url" type="url" maxlength="500" placeholder="可选，http / https 公开链接">
            </div>
          </div>
          <div class="form-actions">
            <button type="button" class="btn btn-outline" data-modal-close>取消</button>
            <button type="submit" class="btn btn-primary" id="clue-submit">提交线索</button>
          </div>
        </form>`,
      onMount({ layer, close }) {
        const form = $('#clue-form', layer);
        const submit = $('#clue-submit', layer);
        form.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const kind = $('#clue-kind', layer).value;
          const title = $('#clue-title', layer).value.trim();
          const detail = $('#clue-detail', layer).value.trim();
          const source_url = $('#clue-source', layer).value.trim();
          if (title.length < 4) { toast('线索标题至少 4 个字符', 'warn'); return; }
          if (detail.length < 10) { toast('线索内容至少 10 个字符', 'warn'); return; }
          setButtonBusy(submit, true, '提交中…');
          try {
            const res = await apiFetch('/clues', { method: 'POST', body: { enterprise_id: e.id, kind, title, detail, source_url } });
            toast(res.message || '线索已提交，等待平台管理员核验', 'success');
            close();
          } catch (err) {
            handleError(err);
            setButtonBusy(submit, false);
          }
        });
      }
    });
  });

  return { el, title: `${e.name} · 信用档案 · 寻建` };
}

export async function announcementListView({ query }) {
  const q = query.get('q') || '';
  const page = query.get('page') || '1';
  const data = await apiFetch(`/announcements${qsString({ q, page, pageSize: '10' })}`);
  const el = document.createElement('div');
  el.className = 'page';
  const hrefFor = (p) => `#/announcements${qsString({ q, page: p > 1 ? p : '' })}`;

  el.innerHTML = `
    <div class="container">
      <div class="breadcrumb"><a href="#/">首页</a><span>/</span><span>商会公告</span></div>
      <div class="page-head">
        <div>
          <h1 class="page-title">商会公告归档</h1>
          <p class="page-sub">归档属地商会 / 行业协会公开发布的公告、通报与公示。平台保留来源链接与归档时间，公告内容以原始公开信息为准，不构成平台对企业的法律结论。</p>
        </div>
        <div class="page-head-actions">
          <a class="btn btn-outline" href="#/credit">企业信用</a>
          <a class="btn btn-outline" href="#/matching">智能匹配</a>
        </div>
      </div>
      ${subnav('announcements')}
      <div class="filter-card">
        <form class="inline-form" id="ann-search-form">
          <div class="field">
            <label for="ann-q">搜索公告</label>
            <input id="ann-q" type="search" maxlength="60" value="${esc(q)}" placeholder="公告标题、来源或正文关键词">
          </div>
          <div class="inline-actions">
            <button class="btn btn-dark" type="submit">搜索</button>
            <a class="btn btn-outline" href="#/announcements">重置</a>
          </div>
        </form>
      </div>
      <div class="results-meta">
        <span>共归档 <strong>${esc(fmtNum(data.total, 0))}</strong> 条公告</span>
        <span>第 ${esc(data.page)} / ${esc(data.pages)} 页</span>
      </div>
      ${data.items.length ? `
      <div class="stack">
        ${data.items.map((a) => `
          <button type="button" class="announcement-card" style="text-align:left;width:100%;font:inherit;cursor:pointer" data-announcement="${a.id}">
            <div class="announcement-title">${esc(a.title)}</div>
            <div class="announcement-meta">
              <span>${esc(a.source_name || '来源未填写')}</span>
              <span>发布日期：${esc(fmtDate(a.published_at))}</span>
              <span>归档时间：${esc(fmtDate(a.created_at))}</span>
            </div>
            ${a.summary ? `<div class="announcement-summary">${esc(a.summary)}</div>` : ''}
            <div class="inline-actions" style="margin-top:12px"><span class="btn btn-outline btn-sm">查看公告正文 ${icon('arrowRight', 14)}</span></div>
          </button>`).join('')}
      </div>
      ${pager({ page: data.page, pages: data.pages, makeHref: hrefFor })}` : emptyState({
        iconName: 'file', title: '暂无归档公告',
        text: '平台管理员在工作台导入商会或行业协会的公开公告后，会在这里归档。'
      })}
    </div>`;

  const form = $('#ann-search-form', el);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const qv = $('#ann-q', el).value.trim();
    location.hash = `#/announcements${qsString({ q: qv })}`;
  });

  el.addEventListener('click', async (e) => {
    const card = e.target.closest('[data-announcement]');
    if (!card) return;
    const id = card.dataset.announcement;
    openModal({
      title: '商会公告',
      size: 'modal-lg',
      content: `<div class="empty" style="padding:26px"><span class="spinner"></span><p style="margin-top:10px">正在加载公告…</p></div>`
    });
    try {
      const a = await apiFetch(`/announcements/${id}`);
      const url = safeHttpUrl(a.source_url);
      openModal({
        title: '商会公告',
        size: 'modal-lg',
        content: `
          <h2 style="font-size:22px;line-height:1.45;color:var(--ink)">${esc(a.title)}</h2>
          <div class="announcement-meta" style="margin-top:8px">
            <span>${esc(a.source_name || '来源未填写')}</span>
            <span>发布日期：${esc(fmtDate(a.published_at))}</span>
            <span>归档时间：${esc(fmtDate(a.created_at))}</span>
          </div>
          <div class="divider"></div>
          <div class="announcement-content">${esc(a.content || a.summary || '（公告正文为空）')}</div>
          <div class="inline-actions" style="margin-top:18px">
            ${url ? `<a class="btn btn-primary btn-sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${icon('external', 14)} 查看原始来源</a>` : ''}
            <span class="small muted">公告内容以原始来源为准；平台只做公开信息归档。</span>
          </div>
        `
      });
    } catch (err) {
      handleError(err);
      openModal({
        title: '加载失败',
        size: 'modal-sm',
        content: `<p>${esc(err.message || '无法加载公告')}</p>`,
        foot: '<button type="button" class="btn btn-primary" data-modal-close>关闭</button>'
      });
    }
  });

  return { el, title: '商会公告归档 · 寻建' };
}
