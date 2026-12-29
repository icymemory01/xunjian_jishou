import { state } from '../store.js';
import { esc, fmtNum, icon, $, refreshView, emptyState } from '../ui.js';
import { listingCard } from './cards.js';

function urgentFeaturedBlock(boot) {
  const strict = state.user && state.user.projectType === 'strict' && !sessionStorage.getItem('xj_urgent_risk_ack');
  if (strict) {
    return `<div class="strict-gate">
      <div class="strict-gate-icon">${icon('shield', 28)}</div>
      <div>
        <h3>严格档项目已隐藏急售精选</h3>
        <p>你设置的项目类型为严格档。急售区货源状态不确定，平台未做实物质检，严格档项目（桥梁、隧道、市政主干、公共建筑、大型重点工程等）不展示急售区货源。如你确实要查看急售精选，需先确认已知悉风险。</p>
        <button type="button" class="btn btn-primary btn-sm" id="home-urgent-ack">我已知悉风险，仍要查看急售精选</button>
      </div>
    </div>`;
  }
  const items = boot.urgentFeatured || [];
  if (!items.length) {
    return emptyState({ iconName: 'truck', title: '暂无在售急售货源', text: '卖家发布急售货源并通过异常低价校验后，会出现在这里。', action: '<a class="btn btn-primary" href="#/seller/publish">发布急售货源</a>' });
  }
  return `<div class="cards-grid">${items.map(listingCard).join('')}</div>`;
}

export async function homeView() {
  const boot = state.bootstrap || {};
  const dict = boot.dictionaries || {};
  const rules = dict.price_rules || [];
  const stats = boot.stats || {};
  const el = document.createElement('div');
  el.className = 'home-page';
  el.innerHTML = `
    <section class="hero">
      <div class="container hero-inner">
        <div class="hero-copy">
          <span class="eyebrow">建材积压物资撮合平台 · 急售区</span>
          <h1>尾货余料，<br>把<span>信息</span>讲清楚。</h1>
          <p>面向钢材尾货、余料、旧库存的信息撮合与用途分级展示专区。平台不做质检、不背书锈蚀状态、不碰资金与贸易；只提供信息公开、检索筛选、异常低价拦截与联系通道。</p>
          <div class="hero-actions">
            <a class="btn btn-primary btn-lg" href="#/urgent">进入急售区</a>
            <a class="btn btn-outline-light btn-lg" href="#/offers">浏览货源大厅</a>
            <a class="btn btn-outline-light btn-lg" href="#/seller/publish">发布货源</a>
          </div>
          <div class="hero-stats">
            <div class="hero-stat"><strong>${esc(fmtNum(stats.urgent_active || 0, 0))}</strong><span>急售区在售</span></div>
            <div class="hero-stat"><strong>${esc(fmtNum(stats.regular_active || 0, 0))}</strong><span>常规货源在售</span></div>
            <div class="hero-stat"><strong>${esc(fmtNum(stats.sellers || 0, 0))}</strong><span>已发布卖家</span></div>
            <div class="hero-stat"><strong>${esc(fmtNum(rules.length, 0))}</strong><span>参考行情品类</span></div>
          </div>
        </div>
        <div class="hero-search-card">
          <h3>先看看有没有你要的货</h3>
          <p>品类 + 规格 + 地域，三种信息就能开始找</p>
          <form id="home-search-form" class="hero-search-form" autocomplete="off">
            <div class="hero-search-row">
              <select id="home-category" aria-label="品类">
                <option value="">全部品类</option>
                ${rules.map((r) => `<option value="${esc(r.category)}">${esc(r.category)}</option>`).join('')}
              </select>
              <input id="home-spec" type="search" maxlength="60" placeholder="规格 / 直径 / 材质，如 Φ16、Q235B">
            </div>
            <div class="hero-search-row">
              <input id="home-city" type="search" maxlength="30" placeholder="存放城市，如 杭州">
              <button type="button" class="btn btn-primary" data-search-zone="regular">搜货源大厅</button>
              <button type="button" class="btn btn-outline" data-search-zone="urgent">搜急售区</button>
            </div>
          </form>
          <div class="hero-search-note">${icon('alert', 15)} 平台不质检、不承诺可用性，请务必现场验货；急售区货源对严格档项目不展示、不推荐。</div>
          <div class="hero-boundary">
            <span><strong>不碰资金</strong></span><span>不设资金池</span><span>不做担保交易</span><span>不代收代付</span>
          </div>
        </div>
      </div>
    </section>

    <section class="section section-alt">
      <div class="container">
        <div class="section-head">
          <div class="eyebrow">两个大入口</div>
          <h2>常规货源区与急售区，<br>分开看，互不淹没。</h2>
          <p>急售区不是货源大厅里的一个筛选项，而是独立一级入口：心理预期隔离、行情隔离、规则隔离。</p>
        </div>
        <div class="entry-grid">
          <a class="entry-card entry-regular" href="#/offers">
            <div class="entry-top"><span class="entry-label">REGULAR · 常规货源区</span><span class="entry-icon">${icon('check', 22)}</span></div>
            <h3>新货、带质保资料的合规货源</h3>
            <p>面向常规项目与严格档项目。货源大厅展示卖家声明为新货并带质保资料的合规货源；平台仍不对资料真实性作担保。</p>
            <span class="entry-link">进入货源大厅 ${icon('arrowRight', 15)}</span>
          </a>
          <a class="entry-card entry-urgent" href="#/urgent">
            <div class="entry-top"><span class="entry-label">URGENT · 急售区</span><span class="entry-icon">${icon('alert', 22)}</span></div>
            <h3>急售、低价、状态不确定的尾货余料</h3>
            <p>专门承接钢材尾货、余料、拆旧料与长期积压库存。平台未做实物质检，状态以实物为准；严格档项目不推荐使用急售货。</p>
            <span class="entry-link">进入急售区（先读风险提示） ${icon('arrowRight', 15)}</span>
          </a>
        </div>
        <div class="persistent-rule">${icon('alert', 16)} <strong>常驻规则：</strong>平台不质检、不背书锈蚀状态、不出具质量结论；请现场看货、自行验货。平台只裁判发布规则，不裁判质量。</div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-head">
          <div class="eyebrow">行情提示</div>
          <h2>参考区间，只用来识别“明显离谱”。</h2>
          <p>以公开、可长期维护的品类价格区间作为参照，不追求每日精确单点。低于参考区间需说明低价原因；处于异常区间会被自动拦截并进入说明 / 复核流程。</p>
        </div>
        <div class="market-grid">
          ${rules.map((r) => `
            <div class="market-card">
              <span class="market-category">${esc(r.category)}</span>
              <strong>¥${esc(fmtNum(r.market_low))} – ${esc(fmtNum(r.market_high))}<small> /吨</small></strong>
              <span class="market-note">异常下限约 ¥${esc(fmtNum(Math.round(r.market_low * r.explainable_ratio * 100) / 100))}/吨（参考下限的 ${esc(Math.round(r.explainable_ratio * 100))}%）</span>
            </div>`).join('')}
        </div>
        <p class="small muted" style="margin-top:12px">以上为演示用参考区间，由平台运营维护；仅用于风险提示，不是成交价，也不构成价格承诺。参考区间会根据公开信息与平台数据调整。</p>
      </div>
    </section>

    <section class="section section-alt">
      <div class="container">
        <div class="section-head">
          <div class="eyebrow">急售精选</div>
          <h2>今天有哪些急售货</h2>
          <p>默认综合排序，不把“价格最低”作为第一优先；价格异常、信用偏低、描述含糊的组合会被降权。</p>
        </div>
        <div id="home-urgent-block">${urgentFeaturedBlock(boot)}</div>
        <div class="inline-actions" style="margin-top:18px">
          <a class="btn btn-outline" href="#/urgent">查看全部急售货源</a>
          <a class="btn btn-ghost" href="#/help">急售区规则与风险提示 ${icon('arrowRight', 14)}</a>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="boundary-banner">
          <div>
            <div class="eyebrow" style="margin-bottom:8px">平台边界</div>
            <h2>只做信息撮合，<br>不替任何人做质量判断。</h2>
            <p>平台不提供质检报告、不出具质量结论、不对锈蚀程度作“可用 / 不可用”判定；不承诺实地勘察、定期抽查或现场复核；不以钢厂编号、质保书编号、视频画面作为平台背书依据。</p>
            <div class="inline-actions" style="margin-top:16px">
              <a class="btn btn-primary" href="#/help">查看完整规则</a>
              <a class="btn btn-outline" href="#/seller/publish">发布我的货源</a>
            </div>
          </div>
          <div class="boundary-points">
            <div class="boundary-point">不做自营<span>不囤货、不代采代销</span></div>
            <div class="boundary-point">不碰资金<span>不代收代付、不参与结算</span></div>
            <div class="boundary-point">不做质检<span>不背锈蚀状态与质量结论</span></div>
            <div class="boundary-point">只裁判规则<span>不裁判货好不好</span></div>
          </div>
        </div>
      </div>
    </section>`;

  // 快捷搜索
  const submitSearch = (zone) => {
    const category = $('#home-category', el).value;
    const spec = $('#home-spec', el).value.trim();
    const city = $('#home-city', el).value.trim();
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (spec) params.set('spec', spec);
    if (city) params.set('city', city);
    const qs = params.toString();
    location.hash = `#/${zone === 'urgent' ? 'urgent' : 'offers'}${qs ? `?${qs}` : ''}`;
  };
  el.querySelectorAll('[data-search-zone]').forEach((btn) => btn.addEventListener('click', () => submitSearch(btn.dataset.searchZone)));
  $('#home-search-form', el).addEventListener('submit', (e) => { e.preventDefault(); submitSearch('regular'); });

  const ackBtn = $('#home-urgent-ack', el);
  if (ackBtn) {
    ackBtn.addEventListener('click', () => {
      sessionStorage.setItem('xj_urgent_risk_ack', '1');
      refreshView();
    });
  }

  return { el, title: '寻建 · 建材积压物资撮合平台（急售区）' };
}
