import { state } from '../store.js';
import { esc, fmtNum, fmtDate, icon, $, $$, riskBadge, sourceTypeLabel, qualityBadge, safeHttpUrl } from '../ui.js';

function guestSlides() {
  const labels = ['火热项目', '精选供应商', '热卖建材'];
  const descs = [
    '登录后查看已上线项目、材料缺口与进度',
    '登录后查看已核验供应商与信用等级',
    '登录后查看已上线货源、价格与质量等级'
  ];
  return labels.map((label, i) => `
    <article class="carousel-slide ${i === 0 ? 'active' : ''}">
      <div class="slide-card slide-locked">
        <div class="slide-content">
          <div class="slide-lock-icon">${icon('lock', 36)}</div>
          <div class="slide-lock-title">${esc(label)}</div>
          <p class="slide-lock-text">${esc(descs[i])}</p>
        </div>
        <div class="slide-foot">
          <span class="small" style="color:#a9bfbb">寻建精选 · 登录可见</span>
          <a class="btn btn-primary btn-sm" href="#/login?next=%2F">登录查看</a>
        </div>
      </div>
    </article>`).join('');
}

function projectSlide(item, index) {
  if (!item) {
    return `<article class="carousel-slide ${index === 0 ? 'active' : ''}"><div class="slide-card slide-project"><div class="slide-content"><div class="slide-label">01 · 火热项目</div><h3 class="slide-title">暂无已上线项目</h3><p class="slide-desc">项目需求通过平台人工核验后，会作为精选项目在这里展示。</p></div><div class="slide-foot"><a class="btn btn-outline-light btn-sm" href="#/projects">浏览项目大厅</a></div></div></article>`;
  }
  return `
    <article class="carousel-slide ${index === 0 ? 'active' : ''}">
      <div class="slide-card slide-project">
        <div class="slide-content">
          <div class="slide-label">01 · 火热项目</div>
          <h3 class="slide-title">${esc(item.title)}</h3>
          <div class="slide-meta">
            <span>${icon('pin', 14)} ${esc(item.city)}</span>
            <span>${esc(item.stage)}</span>
            ${riskBadge(item.risk_level)}
            <span>${esc(item.materials_count || 0)} 项材料</span>
          </div>
          <p class="slide-desc">${item.budget ? `预算 ${esc(item.budget)}` : '预算待发布方确认'}${item.deadline ? ` · 截止 ${esc(fmtDate(item.deadline))}` : ''}</p>
        </div>
        <div class="slide-foot">
          <span class="small" style="color:#c7d6d2">发布方：${esc(item.owner_name || '')}</span>
          <a class="btn btn-outline-light btn-sm" href="#/projects/${item.id}">查看项目 ${icon('arrowRight', 14)}</a>
        </div>
      </div>
    </article>`;
}

function supplierSlide(item, index) {
  if (!item) {
    return `<article class="carousel-slide ${index === 0 ? 'active' : ''}"><div class="slide-card slide-supplier"><div class="slide-content"><div class="slide-label">02 · 精选供应商</div><h3 class="slide-title">暂无已核验供应商</h3><p class="slide-desc">供应商提交资料并通过平台人工核验后，会出现在这里。</p></div><div class="slide-foot"><a class="btn btn-outline-light btn-sm" href="#/credit">浏览信用中心</a></div></div></article>`;
  }
  const cats = (item.categories || []).slice(0, 5);
  return `
    <article class="carousel-slide ${index === 0 ? 'active' : ''}">
      <div class="slide-card slide-supplier">
        <div class="slide-content">
          <div class="slide-label">02 · 精选供应商</div>
          <h3 class="slide-title">${esc(item.name)}</h3>
          <div class="slide-meta">
            <span>${icon('building', 14)} ${esc(item.enterprise_name || '')}</span>
            <span>${icon('pin', 14)} ${esc(item.city || item.enterprise_city || '')}</span>
            ${item.credit ? `<span class="tag">信用 ${esc(item.credit.grade)} · ${esc(item.credit.score)}</span>` : ''}
            <span>${esc(item.offer_count || 0)} 个已核验货源</span>
          </div>
          <div class="slide-meta">${cats.map((c) => `<span class="tag">${esc(c)}</span>`).join('')}</div>
        </div>
        <div class="slide-foot">
          <span class="small" style="color:#c7d6d2">人工核验 · 信用可追溯</span>
          <a class="btn btn-outline-light btn-sm" href="#/credit/${item.enterprise_id}">查看信用档案 ${icon('arrowRight', 14)}</a>
        </div>
      </div>
    </article>`;
}

function offerSlide(item, index) {
  if (!item) {
    return `<article class="carousel-slide ${index === 0 ? 'active' : ''}"><div class="slide-card slide-offer"><div class="slide-content"><div class="slide-label">03 · 热卖建材</div><h3 class="slide-title">暂无已上线货源</h3><p class="slide-desc">供应商的货源通过平台人工核验后，会在这里展示。</p></div><div class="slide-foot"><a class="btn btn-outline-light btn-sm" href="#/offers">浏览货源大厅</a></div></div></article>`;
  }
  const hasImg = Boolean(item.image_url);
  return `
    <article class="carousel-slide ${index === 0 ? 'active' : ''}">
      <div class="slide-card slide-offer ${hasImg ? 'has-img' : ''}">
        ${hasImg ? `<img class="slide-bg-img" src="${esc(item.image_url)}" alt="" loading="lazy">` : ''}
        <div class="slide-content">
          <div class="slide-label">03 · 热卖建材</div>
          <h3 class="slide-title">${esc(item.material)} <span style="font-weight:600;font-size:.72em;color:#f5dbc9">${esc(item.spec)}</span></h3>
          <div class="slide-meta">
            <span>${icon('building', 14)} ${esc(item.supplier_name || '')}</span>
            <span>${icon('pin', 14)} ${esc(item.supplier_city || '')}</span>
            <span class="tag">${esc(sourceTypeLabel(item.source_type))}</span>
            ${qualityBadge(item.quality_grade)}
          </div>
        </div>
        <div class="slide-foot">
          <div class="slide-price">¥${esc(fmtNum(item.price))}<small>/${esc(item.unit)}</small></div>
          <a class="btn btn-outline-light btn-sm" href="#/offers/${item.id}">查看货源 ${icon('arrowRight', 14)}</a>
        </div>
      </div>
    </article>`;
}

function carouselMarkup(user, featured) {
  const tabs = [
    { label: '火热项目', icon: 'building' },
    { label: '精选供应商', icon: 'award' },
    { label: '热卖建材', icon: 'truck' }
  ];
  let slides;
  if (!user) {
    slides = guestSlides();
  } else {
    const f = featured || {};
    slides = [projectSlide(f.project, 0), supplierSlide(f.supplier, 1), offerSlide(f.offer, 2)].join('');
  }
  const tabsHtml = tabs.map((t, i) => `<button type="button" class="carousel-tab ${i === 0 ? 'active' : ''}" data-index="${i}">${esc(t.label)}</button>`).join('');
  return `
    <div class="featured-carousel" tabindex="0" aria-label="首页精选轮播">
      <div class="carousel-stage">${slides}</div>
      <div class="carousel-controls">
        <div class="carousel-tabs">${tabsHtml}</div>
        <div class="carousel-arrows">
          <button type="button" class="carousel-arrow" data-dir="-1" aria-label="上一张">${icon('chevronLeft', 16)}</button>
          <span class="carousel-counter">1 / 3</span>
          <button type="button" class="carousel-arrow" data-dir="1" aria-label="下一张">${icon('chevronRight', 16)}</button>
        </div>
      </div>
    </div>`;
}

export async function homeView() {
  const boot = state.bootstrap || {};
  const stats = boot.stats || {};
  const user = state.user;
  const aiConfigured = Boolean(boot.aiConfigured);

  const el = document.createElement('div');
  el.innerHTML = `
    <section class="hero">
      <div class="container hero-inner">
        <div class="hero-copy">
          <span class="eyebrow">建筑建材智能撮合与信用展示平台</span>
          <h1>不做交易，<br>只做<span>精准对接</span>。</h1>
          <p>项目需求拆成材料清单与进度条，按供应规模、地区运距、报价竞争力、质量等级与资质条件推荐供应商；把资质、履约与属地商会的荣誉评比、违规通报收进同一份可追溯的信用档案。</p>
          <div class="hero-actions">
            <a class="btn btn-primary btn-lg" href="#/projects/new">发布项目需求</a>
            <a class="btn btn-outline-light btn-lg" href="#/projects">浏览项目大厅</a>
            <a class="btn btn-outline-light btn-lg" href="#/offers">找材料 / 找供应商</a>
          </div>
          <div class="hero-stats">
            <div class="hero-stat"><strong>${esc(fmtNum(stats.projects || 0, 0))}</strong><span>已上线项目</span></div>
            <div class="hero-stat"><strong>${esc(fmtNum(stats.suppliers || 0, 0))}</strong><span>已核验供应商</span></div>
            <div class="hero-stat"><strong>${esc(fmtNum(stats.offers || 0, 0))}</strong><span>已核验货源</span></div>
            <div class="hero-stat"><strong>${esc(fmtNum(stats.enterprises || 0, 0))}</strong><span>已通过企业</span></div>
            <div class="hero-stat"><strong>${esc(fmtNum(stats.creditRecords || 0, 0))}</strong><span>信用记录</span></div>
          </div>
        </div>
        <div class="hero-search-card">
          <h3>把需求说清楚，让合适的供应商找到你</h3>
          <p>支持按品类、数量与地域理解需求</p>
          <form class="hero-search" id="hero-search-form" autocomplete="off">
            <input type="search" id="hero-search-input" maxlength="60" placeholder="搜项目名称、材料或城市">
            <button type="submit">开始寻找</button>
          </form>
          <div class="hot-tags">
            <span>热门：</span>
            <button type="button" data-q="杭州">杭州</button>
            <button type="button" data-q="螺纹钢">螺纹钢</button>
            <button type="button" data-q="宁波">宁波</button>
            <button type="button" data-q="钢结构">钢结构</button>
            <button type="button" data-q="苏州">苏州</button>
            <button type="button" data-q="防水卷材">防水卷材</button>
          </div>
          <div class="hero-note">
            <span><strong>只做信息撮合与信用展示</strong></span>
            <span>不设支付、资金池、履约担保或供应链金融</span>
          </div>
        </div>
      </div>
    </section>

    <section class="section section-alt">
      <div class="container">
        <div class="section-head">
          <div class="eyebrow">01 真实商机池</div>
          <h2>需求拆到材料，<br>进度条看到缺口。</h2>
          <p>项目发布后先核验标书，再把建材需求拆成明细。已锁定多少、还差多少、完成到哪一步，一条进度条说清楚。</p>
        </div>
        <div class="cap-grid">
          <div class="cap-card">
            <div class="cap-num">01</div>
            <div class="cap-icon">${icon('file', 22)}</div>
            <h3>标书抽取</h3>
            <p>上传项目标书，辅助识别材料品类、数量、预算与工期，识别结果需人工核对。</p>
          </div>
          <div class="cap-card">
            <div class="cap-num">02</div>
            <div class="cap-icon">${icon('sparkles', 22)}</div>
            <h3>智能匹配</h3>
            <p>按供应规模、地区运距、报价竞争力、质量等级与资质条件综合排序，给出可解释的匹配分。</p>
          </div>
          <div class="cap-card">
            <div class="cap-num">03</div>
            <div class="cap-icon">${icon('shield', 22)}</div>
            <h3>信用初筛</h3>
            <p>异常价格、违规通报与风险名单提示，辅助人工核验；AI 只提供线索，不替代判断。</p>
          </div>
          <div class="cap-card">
            <div class="cap-num">04</div>
            <div class="cap-icon">${icon('sparkles', 22)}</div>
            <h3>操作问答</h3>
            <p>“寻建小寻”解答发布、找料、报价、企业成员与信用档案等问题，登录后可结合账号上下文。</p>
          </div>
        </div>
        <div class="ai-inline-note">
          <span class="dot ${aiConfigured ? '' : 'local'}"></span>
          <span>AI 辅助层：把重复的信息整理交给 AI，把判断留给人。${aiConfigured ? '在线 AI 已接入。' : '当前使用本地规则兜底，可在服务器配置真实大模型。'}</span>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-head">
          <div class="eyebrow">精选轮播</div>
          <h2>今日精选</h2>
          <p>${user ? '从已上线项目、已通过企业与已核验货源中实时挑选。' : '访客仅可查看平台介绍与聚合数量，登录后查看具体精选内容。'}</p>
        </div>
        ${carouselMarkup(user, boot.featured)}
      </div>
    </section>

    <section class="section credit-section">
      <div class="container credit-layout">
        <div class="credit-copy">
          <div class="eyebrow">02 轻量信用背书</div>
          <h2>信用，<br>不只是一张营业执照。</h2>
          <p>属地商会发布的荣誉评比与违规通报，是判断一家企业最直观的公开信号。寻建把这些散落的信息，连同资质、履约与举报核验，收进同一份信用档案。</p>
          <div class="credit-actions">
            <a class="btn btn-primary" href="#/credit">进入信用中心</a>
            <a class="btn btn-outline-light" href="#/announcements">查看商会公告</a>
          </div>
          <p class="small" style="color:#8fa8a3;margin-top:16px">只展示公开与已核验信息，保留原文出处；信用展示不替代司法信用，也不构成平台担保。</p>
        </div>
        <div class="credit-points">
          <div class="credit-point">
            <h3>${icon('award', 18)} 商会荣誉与通报</h3>
            <p>评优、表彰、违规通报逐条归档，标注来源、发布日期与公示期；只归档公开内容。</p>
          </div>
          <div class="credit-point">
            <h3>${icon('shield', 18)} 资质与履约记录</h3>
            <p>营业执照、资质证书人工核验；历史合作记录与举报处理结果沉淀为可追溯档案。</p>
          </div>
          <div class="credit-point">
            <h3>${icon('history', 18)} 举报、更新线索与风险名单</h3>
            <p>用户提交举报或更新线索，经管理员核验后归档；黑名单与风险提示单独标注，保留处理说明。</p>
          </div>
          <div class="credit-point">
            <h3>${icon('file', 18)} 公开、可追溯、人工核验</h3>
            <p>每条记录保留来源与时间；企业可对信息提出更新线索，纠错与删除规则以平台公示为准。</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section section-alt">
      <div class="container">
        <div class="section-head">
          <div class="eyebrow">03 落地路径</div>
          <h2>三步，跑通一次精准对接。</h2>
          <p>从发布、核验、匹配到线下对接，平台只做信息与信用服务。交易与履约仍由双方自主完成。</p>
        </div>
        <div class="steps">
          <div class="step">
            <div class="step-num">1</div>
            <div class="step-label">发布 · 核验</div>
            <h3>把需求说清楚</h3>
            <p>项目方上传招标或竞标文件，平台人工核验后上线；AI 可辅助提取品类、数量、预算与工期，所有识别结果需人工核对。</p>
          </div>
          <div class="step">
            <div class="step-num">2</div>
            <div class="step-label">拆解 · 匹配</div>
            <h3>把合适的推出来</h3>
            <p>需求拆成材料清单与进度条。按供应规模、地区运距、报价竞争力、质量等级与资质条件综合排序；高安全项目自动屏蔽急售与经济型货源。</p>
          </div>
          <div class="step">
            <div class="step-num">3</div>
            <div class="step-label">对接 · 沉淀</div>
            <h3>把信任留下来</h3>
            <p>双方线下对接；履约记录、举报核验与商会公开信息持续沉淀为下一次匹配的信用依据。锁定供货意向只是意向记录，不是订单或担保。</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-head">
          <div class="eyebrow">04 身份与协作</div>
          <h2>五类身份，各司其职。</h2>
          <p>管理员与总管理使用个人账号登录，不提供管理员代码入口。所有审核均由人工确认。</p>
        </div>
        <div class="role-grid">
          <div class="role-card">
            <span class="role-tag">访客</span>
            <h3>${icon('users', 16)} 看平台</h3>
            <ul><li>查看平台介绍与聚合数量</li><li>数据页面需登录后查看</li><li>可通过 AI 助手了解平台规则</li></ul>
          </div>
          <div class="role-card">
            <span class="role-tag">个人</span>
            <h3>${icon('users', 16)} 建身份</h3>
            <ul><li>注册、发布个人项目</li><li>创建企业或申请加入</li><li>接受或拒绝企业邀请</li><li>退出企业、申请成为管理员</li></ul>
          </div>
          <div class="role-card">
            <span class="role-tag">企业负责人</span>
            <h3>${icon('building', 16)} 管企业</h3>
            <ul><li>企业通过审核后共享企业工作区</li><li>维护供应商与已核验货源</li><li>邀请成员、审批加入或退出</li><li>第一负责人转交</li></ul>
          </div>
          <div class="role-card">
            <span class="role-tag">平台管理员</span>
            <h3>${icon('shield', 16)} 做核验</h3>
            <ul><li>个人账号上的审核权限</li><li>核验企业、项目、供应商、货源</li><li>处理举报与更新线索</li><li>归档商会公告；不能加入企业</li></ul>
          </div>
          <div class="role-card">
            <span class="role-tag">总管理</span>
            <h3>${icon('award', 16)} 管权限</h3>
            <ul><li>由服务器配置的手机号 / 邮箱识别</li><li>审批管理员申请</li><li>撤销管理员</li><li>处理平台核验工作</li></ul>
          </div>
        </div>
      </div>
    </section>

    <section class="section section-sm">
      <div class="container">
        <div class="boundary-banner">
          <div>
            <div class="eyebrow" style="margin-bottom:8px">平台边界</div>
            <h2>信息撮合，不碰资金。</h2>
            <p>寻建只做信息撮合与信用展示，不设支付、资金池、履约担保或供应链金融。平台上的报价、锁定供货意向、信用分与匹配分均不构成成交承诺、质量保证或平台担保。</p>
          </div>
          <div class="boundary-points">
            <div class="boundary-point">不做交易担保<span>交易由双方自主完成</span></div>
            <div class="boundary-point">不设资金池<span>平台不碰资金</span></div>
            <div class="boundary-point">不介入履约<span>履约由双方自行负责</span></div>
            <div class="boundary-point">信息撮合服务<span>人工核验 + 智能匹配</span></div>
          </div>
        </div>
        ${user && (boot.latestAnnouncements || []).length ? `
          <div class="panel" style="margin-top:18px">
            <div class="panel-head">
              <h3>${icon('file', 17)} 最新商会公告</h3>
              <a class="small text-accent" href="#/announcements">查看全部公告</a>
            </div>
            <div class="panel-body tight">
              ${boot.latestAnnouncements.map((a) => `
                <a class="list-row" href="#/announcements">
                  <div class="list-main">
                    <div class="list-title">${esc(a.title)}</div>
                    <div class="list-sub">${esc(a.source_name || '商会公开信息')} · ${esc(fmtDate(a.published_at))}</div>
                  </div>
                  <span class="small muted">${icon('arrowRight', 14)}</span>
                </a>`).join('')}
            </div>
          </div>` : ''}
      </div>
    </section>`;

  // 搜索与热门标签
  const searchForm = $('#hero-search-form', el);
  const searchInput = $('#hero-search-input', el);
  if (searchForm) {
    searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = searchInput.value.trim();
      location.hash = q ? `#/projects?q=${encodeURIComponent(q)}` : '#/projects';
    });
  }
  $$('.hot-tags button', el).forEach((btn) => {
    btn.addEventListener('click', () => {
      const q = btn.dataset.q || '';
      location.hash = `#/projects?q=${encodeURIComponent(q)}`;
    });
  });

  // 精选轮播
  const root = $('.featured-carousel', el);
  let timer = null;
  let index = 0;
  let slides = [];
  let tabs = [];
  let counter = null;
  let paused = false;
  const show = (next) => {
    if (!slides.length) return;
    index = (next + slides.length) % slides.length;
    slides.forEach((slide, i) => slide.classList.toggle('active', i === index));
    tabs.forEach((tab, i) => tab.classList.toggle('active', i === index));
    if (counter) counter.textContent = `${index + 1} / ${slides.length}`;
  };
  const start = () => {
    stop();
    timer = setInterval(() => { if (!paused) show(index + 1); }, 3500);
  };
  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  if (root) {
    slides = $$('.carousel-slide', root);
    tabs = $$('.carousel-tab', root);
    counter = $('.carousel-counter', root);
    tabs.forEach((tab) => tab.addEventListener('click', () => { show(Number(tab.dataset.index || 0)); start(); }));
    $$('.carousel-arrow', root).forEach((btn) => btn.addEventListener('click', () => { show(index + Number(btn.dataset.dir || 1)); start(); }));
    root.addEventListener('mouseenter', () => { paused = true; });
    root.addEventListener('mouseleave', () => { paused = false; });
    root.addEventListener('focusin', () => { paused = true; });
    root.addEventListener('focusout', () => { paused = false; });
    root.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { show(index - 1); start(); }
      if (e.key === 'ArrowRight') { show(index + 1); start(); }
    });
    show(0);
    start();
  }

  return {
    el,
    title: '寻建 · 建筑建材智能撮合与信用展示平台',
    cleanup() { stop(); }
  };
}
