import { state, loadBootstrap } from './store.js';
import { apiFetch } from './api.js';
import { $, esc, toast, roleLabel, initials, closeModal, handleError } from './ui.js';
import { homeView } from './views/home.js';
import { authView } from './views/auth.js';
import { projectListView, projectDetailView } from './views/projects.js';
import { publishView } from './views/publish.js';
import { offerListView, offerDetailView } from './views/offers.js';
import { matchingView } from './views/matching.js';
import { creditListView, creditDetailView, announcementListView } from './views/credit.js';
import { accountView } from './views/account.js';
import { enterpriseView } from './views/enterprise.js';
import { adminView } from './views/admin.js';
import { mountAIWidget } from './views/ai.js';

const routes = [
  { name: 'home', pattern: '/', view: homeView, auth: false, title: '寻建 · 建筑建材智能撮合与信用展示平台' },
  { name: 'login', pattern: '/login', view: authView, auth: false, authPage: true, title: '登录' },
  { name: 'projects', pattern: '/projects', view: projectListView, auth: true, title: '项目大厅' },
  { name: 'publish', pattern: '/projects/new', view: publishView, auth: true, title: '发布项目需求' },
  { name: 'projectEdit', pattern: '/projects/:id/edit', view: publishView, auth: true, title: '编辑项目需求' },
  { name: 'projectDetail', pattern: '/projects/:id', view: projectDetailView, auth: true, title: '项目详情' },
  { name: 'offers', pattern: '/offers', view: offerListView, auth: true, title: '货源大厅' },
  { name: 'offerDetail', pattern: '/offers/:id', view: offerDetailView, auth: true, title: '货源详情' },
  { name: 'matching', pattern: '/matching', view: matchingView, auth: true, title: '智能匹配' },
  { name: 'credit', pattern: '/credit', view: creditListView, auth: true, title: '信用中心' },
  { name: 'creditDetail', pattern: '/credit/:id', view: creditDetailView, auth: true, title: '企业信用档案' },
  { name: 'announcements', pattern: '/announcements', view: announcementListView, auth: true, title: '商会公告' },
  { name: 'account', pattern: '/account', view: accountView, auth: true, title: '个人中心' },
  { name: 'enterprise', pattern: '/enterprise', view: enterpriseView, auth: true, title: '企业中心' },
  { name: 'admin', pattern: '/admin', view: adminView, auth: true, admin: true, title: '平台工作台' }
];

const NAV = [
  { path: '/', label: '首页' },
  { path: '/projects', label: '项目大厅' },
  { path: '/offers', label: '货源大厅' },
  { path: '/matching', label: '智能匹配' },
  { path: '/credit', label: '信用中心' },
  { path: '/announcements', label: '公告' }
];

function parseCurrent() {
  let raw = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash;
  if (!raw) raw = '/';
  if (!raw.startsWith('/')) raw = `/${raw}`;
  const qIndex = raw.indexOf('?');
  const path = (qIndex >= 0 ? raw.slice(0, qIndex) : raw).replace(/\/+$/, '') || '/';
  const query = new URLSearchParams(qIndex >= 0 ? raw.slice(qIndex + 1) : '');
  return { raw, path, query };
}

function matchRoute(path) {
  const segs = path.split('/').filter(Boolean);
  for (const route of routes) {
    const patternSegs = route.pattern.split('/').filter(Boolean);
    if (patternSegs.length !== segs.length) continue;
    const params = {};
    let ok = true;
    for (let i = 0; i < patternSegs.length; i += 1) {
      const p = patternSegs[i];
      if (p.startsWith(':')) {
        try { params[p.slice(1)] = decodeURIComponent(segs[i]); } catch (_) { params[p.slice(1)] = segs[i]; }
      } else if (p !== segs[i]) { ok = false; break; }
    }
    if (ok) return { route, params };
  }
  return null;
}

function linkActive(path, current) {
  if (path === '/') return current === '/';
  return current === path || current.startsWith(`${path}/`);
}

function renderChrome(current) {
  const links = NAV.concat(state.user && !state.user.isAdmin && state.user.membership ? [{ path: '/enterprise', label: '企业中心' }] : [])
    .concat(state.user && state.user.isAdmin ? [{ path: '/admin', label: '工作台' }] : []);

  const desktopLinks = links.map((link) => `<a href="#${link.path}" class="${linkActive(link.path, current) ? 'active' : ''}">${esc(link.label)}</a>`).join('');
  $('#nav-links').innerHTML = desktopLinks;

  let actions = '';
  if (state.user) {
    actions = `
      <a class="user-chip" href="#/account" title="个人中心">
        <span class="avatar">${esc(initials(state.user.name))}</span>
        <span class="user-chip-text">
          <span class="user-chip-name">${esc(state.user.name)}</span>
          <span class="user-chip-role">${esc(roleLabel(state.user))}</span>
        </span>
      </a>
      <button class="icon-btn" type="button" data-logout title="退出登录" aria-label="退出登录">${logoutIcon()}</button>`;
  } else {
    actions = `<a class="btn btn-primary btn-sm" href="#/login">登录 / 注册</a>`;
  }
  $('#nav-actions').innerHTML = actions;

  const mobileLinks = links.map((link) => `<a href="#${link.path}" class="${linkActive(link.path, current) ? 'active' : ''}">${esc(link.label)}</a>`).join('');
  let mobileTop = '';
  if (state.user) {
    mobileTop = `
      <div class="mobile-user">
        <span class="avatar">${esc(initials(state.user.name))}</span>
        <div>
          <div class="mobile-user-name">${esc(state.user.name)}</div>
          <div class="small muted">${esc(roleLabel(state.user))} · ${esc(state.user.city || '未填写城市')}</div>
        </div>
      </div>
      <div class="mobile-menu-group">
        ${mobileLinks}
        <a href="#/account" class="${linkActive('/account', current) ? 'active' : ''}">个人中心</a>
      </div>
      <div class="mobile-menu-group">
        <button type="button" data-logout>退出登录</button>
      </div>`;
  } else {
    mobileTop = `
      <div class="mobile-menu-group">${mobileLinks}</div>
      <div class="mobile-menu-group">
        <a class="btn btn-primary" href="#/login">登录</a>
        <a class="btn btn-outline" href="#/login?tab=register">注册个人账号</a>
      </div>`;
  }
  $('#mobile-menu').innerHTML = mobileTop;
}

function logoutIcon() {
  return '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/></svg>';
}

function isMobileMenuOpen() {
  return !$('#mobile-menu').hidden && $('#mobile-menu').classList.contains('open');
}

function closeMobileMenu() {
  const menu = $('#mobile-menu');
  const toggle = $('#nav-toggle');
  if (menu) { menu.classList.remove('open'); menu.hidden = true; }
  if (toggle) { toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-label', '展开菜单'); }
}

function toggleMobileMenu() {
  const menu = $('#mobile-menu');
  const toggle = $('#nav-toggle');
  const open = !menu.classList.contains('open');
  menu.hidden = !open;
  menu.classList.toggle('open', open);
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? '收起菜单' : '展开菜单');
}

function navigate(path) {
  const target = `#${path}`;
  if (location.hash === target) window.dispatchEvent(new Event('xj:refresh'));
  else location.hash = target;
}

async function handleLogout() {
  try {
    await apiFetch('/auth/logout', { method: 'POST' });
    await loadBootstrap();
    toast('已退出登录', 'success');
    closeModal();
    closeMobileMenu();
    const { raw } = parseCurrent();
    renderChrome(parseCurrent().path);
    if (raw === '/') window.dispatchEvent(new Event('xj:refresh'));
    else location.hash = '#/';
  } catch (err) {
    handleError(err);
  }
}

let renderSeq = 0;
let cleanupFn = null;
let lastRaw = null;
let unauthorizedHandling = false;

const LOADING_HTML = `<div class="page-loading"><span class="spinner"></span><p>正在加载…</p></div>`;

function errorMarkup(message) {
  return `<div class="page-error"><div class="empty-icon">!</div><h2>页面暂时无法显示</h2><p>${esc(message || '请稍后再试')}</p><button class="btn btn-primary" id="retry-btn" type="button">重新加载</button></div>`;
}

async function renderRoute() {
  const seq = ++renderSeq;
  const { raw, path, query } = parseCurrent();

  try {
    await loadBootstrap();
  } catch (_) {
    // 保留已有状态，继续渲染；接口错误会在具体页面显示
  }
  if (seq !== renderSeq) return;

  const matched = matchRoute(path);
  const app = $('#app');
  renderChrome(path);
  document.body.classList.toggle('auth-mode', Boolean(matched && matched.route.authPage));
  closeMobileMenu();

  if (!matched) {
    if (cleanupFn) { cleanupFn(); cleanupFn = null; }
    document.title = '页面不存在 · 寻建';
    app.innerHTML = `<div class="page-error"><div class="empty-icon">?</div><h2>页面不存在</h2><p>这个地址没有对应的页面，可能已被移动。</p><a class="btn btn-primary" href="#/">回到首页</a></div>`;
    lastRaw = raw;
    window.scrollTo(0, 0);
    return;
  }

  const { route, params } = matched;
  if (route.auth && !state.user) {
    const next = encodeURIComponent(raw);
    toast('请先登录后查看', 'info');
    if (location.hash !== `#/login?next=${next}`) location.hash = `#/login?next=${next}`;
    return;
  }
  if (route.admin && !(state.user && state.user.isAdmin)) {
    toast('需要平台管理员权限', 'error');
    navigate('/');
    return;
  }

  const isRefresh = lastRaw === raw;
  const previousScroll = window.scrollY;
  if (cleanupFn) { cleanupFn(); cleanupFn = null; }
  app.innerHTML = LOADING_HTML;
  window.scrollTo(0, 0);

  try {
    const result = await route.view({ params, query, raw, route });
    if (seq !== renderSeq) return;
    const el = result && result.el ? result.el : result;
    if (!el) return;
    if (result && typeof result.cleanup === 'function') cleanupFn = result.cleanup;
    app.replaceChildren(el);
    const pageTitle = result.title || route.title;
    document.title = pageTitle && pageTitle.includes('寻建') ? pageTitle : `${pageTitle} · 寻建`;
    if (result.afterRender) result.afterRender();
    window.scrollTo(0, isRefresh ? previousScroll : 0);
    lastRaw = raw;
  } catch (err) {
    if (seq !== renderSeq) return;
    if (err && err.status === 401) return;
    console.error(err);
    app.innerHTML = errorMarkup((err && err.message) || '加载失败，请稍后再试');
    const retry = document.getElementById('retry-btn');
    if (retry) retry.addEventListener('click', renderRoute);
    document.title = '加载失败 · 寻建';
  }
}

async function handleUnauthorized() {
  if (!state.user || unauthorizedHandling) return;
  unauthorizedHandling = true;
  try {
    await loadBootstrap();
    const { path, raw, query } = parseCurrent();
    renderChrome(path);
    if (path !== '/login' && !location.hash.startsWith('#/login')) {
      toast('登录状态已失效，请重新登录', 'warn');
      location.hash = `#/login?next=${encodeURIComponent(raw)}`;
    }
  } catch (_) {
    // ignore
  } finally {
    setTimeout(() => { unauthorizedHandling = false; }, 600);
  }
}

function initGlobalEvents() {
  const toggle = document.getElementById('nav-toggle');
  if (toggle) {
    toggle.addEventListener('click', (e) => { e.stopPropagation(); toggleMobileMenu(); });
  }
  document.addEventListener('click', async (e) => {
    const logoutBtn = e.target.closest('[data-logout]');
    if (logoutBtn) {
      e.preventDefault();
      await handleLogout();
      return;
    }
    if (e.target.closest('#mobile-menu a')) closeMobileMenu();
  });
  window.addEventListener('hashchange', renderRoute);
  window.addEventListener('xj:refresh', renderRoute);
  window.addEventListener('xj:unauthorized', handleUnauthorized);
  window.addEventListener('storage', (e) => {
    if (e.key === 'xj_session_hint') loadBootstrap().then(() => renderRoute()).catch(() => {});
  });
}

async function boot() {
  initGlobalEvents();
  mountAIWidget();
  if (!location.hash) history.replaceState(null, '', '#/');
  await renderRoute();
}

boot();
