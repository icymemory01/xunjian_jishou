import { state, loadBootstrap } from './store.js';
import { apiFetch } from './api.js';
import { $, esc, toast, roleLabel, initials, closeModal, handleError } from './ui.js';
import { homeView } from './views/home.js';
import { listingsListView, listingDetailView } from './views/listings.js';
import { publishView } from './views/publish.js';
import { sellerView } from './views/seller.js';
import { operatorView } from './views/operator.js';
import { helpView } from './views/help.js';
import { authView } from './views/auth.js';
import { ssoView } from './views/sso.js';

const XUNJIAN_REGULAR_URL = 'https://xunjian.wwyl-room.cn/';

const routes = [
  { name: 'home', pattern: '/', view: homeView, auth: false, title: '寻建 · 钢材急售专区' },
  { name: 'login', pattern: '/login', view: authView, auth: false, authPage: true, title: '登录' },
  { name: 'sso', pattern: '/sso', view: ssoView, auth: false, title: '登录' },
  // 旧“货源大厅”链接统一跳转到 xunjian 常规平台；本站不再承载常规货源。
  { name: 'offersLegacy', pattern: '/offers', redirect: XUNJIAN_REGULAR_URL, auth: false, title: '常规货源' },
  { name: 'urgent', pattern: '/urgent', view: listingsListView, auth: false, title: '急售区' },
  { name: 'listingDetail', pattern: '/listings/:id', view: listingDetailView, auth: false, title: '货源详情' },
  { name: 'seller', pattern: '/seller', view: sellerView, auth: true, title: '卖家中心' },
  { name: 'publish', pattern: '/seller/publish', view: publishView, auth: true, title: '发布急售货源' },
  { name: 'publishEdit', pattern: '/seller/publish/:id', view: publishView, auth: true, title: '编辑急售货源' },
  { name: 'operator', pattern: '/operator', view: operatorView, auth: true, operator: true, title: '平台运营台' },
  { name: 'help', pattern: '/help', view: helpView, auth: false, title: '帮助与规则' }
];

const NAV = [
  { path: '/', label: '首页' },
  { path: '/urgent', label: '急售区' },
  { path: '/seller', label: '卖家中心' },
  { path: '/help', label: '帮助与规则' },
  { href: XUNJIAN_REGULAR_URL, label: '常规货源 ↗', external: true }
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

function userRoleText(user) {
  return user.isOperator ? '平台运营' : '普通用户';
}

function logoutIcon() {
  return '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/></svg>';
}

function renderChrome(current) {
  const links = NAV.slice();
  if (state.user && state.user.isOperator) links.push({ path: '/operator', label: '运营台' });
  const linkHtml = links.map((link) => link.external
    ? `<a href="${esc(link.href)}" target="_blank" rel="noopener">${esc(link.label)}</a>`
    : `<a href="#${link.path}" class="${linkActive(link.path, current) ? 'active' : ''}">${esc(link.label)}</a>`).join('');
  $('#nav-links').innerHTML = linkHtml;

  if (state.user) {
    $('#nav-actions').innerHTML = `
      <a class="user-chip" href="#/seller" title="卖家中心">
        <span class="avatar">${esc(initials(state.user.name))}</span>
        <span class="user-chip-text">
          <span class="user-chip-name">${esc(state.user.name)}</span>
          <span class="user-chip-role">${esc(userRoleText(state.user))}</span>
        </span>
      </a>
      <button class="icon-btn" type="button" data-logout title="退出登录" aria-label="退出登录">${logoutIcon()}</button>`;
  } else {
    $('#nav-actions').innerHTML = '<a class="btn btn-primary btn-sm" href="#/login">登录 / 注册</a>';
  }

  let mobile = '';
  if (state.user) {
    mobile = `
      <div class="mobile-user">
        <span class="avatar">${esc(initials(state.user.name))}</span>
        <div>
          <div class="mobile-user-name">${esc(state.user.name)}</div>
          <div class="small muted">${esc(userRoleText(state.user))} · ${esc(state.user.city || '未填写城市')}</div>
        </div>
      </div>
      <div class="mobile-menu-group">${linkHtml}</div>
      <div class="mobile-menu-group"><button type="button" data-logout>退出登录</button></div>`;
  } else {
    mobile = `
      <div class="mobile-menu-group">${linkHtml}</div>
      <div class="mobile-menu-group">
        <a class="btn btn-primary" href="#/login">登录</a>
        <a class="btn btn-outline" href="#/login?tab=register">注册账号</a>
      </div>`;
  }
  $('#mobile-menu').innerHTML = mobile;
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
    sessionStorage.removeItem('xj_urgent_risk_ack');
    await loadBootstrap();
    toast('已退出登录', 'success');
    closeModal();
    closeMobileMenu();
    const { raw } = parseCurrent();
    renderChrome(parseCurrent().path);
    if (raw === '/') window.dispatchEvent(new Event('xj:refresh'));
    else location.hash = '#/';
  } catch (err) { handleError(err); }
}

let renderSeq = 0;
let cleanupFn = null;
let lastRaw = null;
let unauthorizedHandling = false;

const LOADING_HTML = '<div class="page-loading"><span class="spinner"></span><p>正在加载…</p></div>';

function errorMarkup(message) {
  return `<div class="page-error"><div class="empty-icon">!</div><h2>页面暂时无法显示</h2><p>${esc(message || '请稍后再试')}</p><button class="btn btn-primary" id="retry-btn" type="button">重新加载</button></div>`;
}

async function renderRoute() {
  const seq = ++renderSeq;
  const { raw, path, query } = parseCurrent();
  try { await loadBootstrap(); } catch (_) { /* keep previous state */ }
  if (seq !== renderSeq) return;

  const matched = matchRoute(path);
  const app = $('#app');
  renderChrome(path);
  document.body.classList.toggle('auth-mode', Boolean(matched && matched.route.authPage));
  closeMobileMenu();

  if (!matched) {
    if (cleanupFn) { cleanupFn(); cleanupFn = null; }
    document.title = '页面不存在 · 寻建急售区';
    app.innerHTML = `<div class="page-error"><div class="empty-icon">?</div><h2>页面不存在</h2><p>这个地址没有对应的页面，可能已移动。</p><a class="btn btn-primary" href="#/">回到急售首页</a></div>`;
    lastRaw = raw;
    window.scrollTo(0, 0);
    return;
  }

  const { route, params } = matched;
  if (route.redirect) {
    window.location.replace(route.redirect);
    return;
  }
  if (route.auth && !state.user) {
    const next = encodeURIComponent(raw);
    toast('请先登录后继续', 'info');
    if (!location.hash.startsWith('#/login')) location.hash = `#/login?next=${next}`;
    return;
  }
  if (route.operator && !(state.user && state.user.isOperator)) {
    toast('需要平台运营权限', 'error');
    navigate('/');
    return;
  }

  const isRefresh = lastRaw === raw;
  const previousScroll = window.scrollY;
  if (cleanupFn) { cleanupFn(); cleanupFn = null; }
  app.innerHTML = LOADING_HTML;
  if (!isRefresh) window.scrollTo(0, 0);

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
    if (!isRefresh) window.scrollTo(0, 0);
    else window.scrollTo(0, previousScroll);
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
    const { path, raw } = parseCurrent();
    renderChrome(path);
    if (path !== '/login' && !location.hash.startsWith('#/login')) {
      toast('登录状态已失效，请重新登录', 'warn');
      location.hash = `#/login?next=${encodeURIComponent(raw)}`;
    }
  } catch (_) { /* ignore */ }
  finally { setTimeout(() => { unauthorizedHandling = false; }, 600); }
}

function initGlobalEvents() {
  const toggle = document.getElementById('nav-toggle');
  if (toggle) toggle.addEventListener('click', (e) => { e.stopPropagation(); toggleMobileMenu(); });
  document.addEventListener('click', async (e) => {
    const logoutBtn = e.target.closest('[data-logout]');
    if (logoutBtn) { e.preventDefault(); await handleLogout(); return; }
    if (e.target.closest('#mobile-menu a')) closeMobileMenu();

    // 同平台双界面：已登录急售区时，前往主站 xunjian 用当前账号做一次性 SSO，
    // 避免用户在主站重新登录；主站 -> 急售区则由主站“急售”按钮完成反向联动。
    const anchor = e.target.closest('a[href]');
    if (anchor && state.user && !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      let target;
      try { target = new URL(anchor.href, location.href); } catch (_) { target = null; }
      if (target && target.origin === new URL(XUNJIAN_REGULAR_URL).origin) {
        e.preventDefault();
        const newTab = anchor.target === '_blank';
        const preopened = newTab ? window.open('', '_blank') : null;
        try {
          const data = await apiFetch('/auth/sso-xunjian', { method: 'POST' });
          if (!data || !data.url) throw new Error('主站登录联动失败');
          if (preopened) preopened.location.href = data.url;
          else window.location.href = data.url;
        } catch (err) {
          // 联动失败时仍回到主站，避免挡路；用户可在主站用同一账号登录。
          if (preopened) preopened.location.href = XUNJIAN_REGULAR_URL;
          else window.location.href = XUNJIAN_REGULAR_URL;
        }
        return;
      }
    }
  });
  window.addEventListener('hashchange', renderRoute);
  window.addEventListener('xj:refresh', renderRoute);
  window.addEventListener('xj:unauthorized', handleUnauthorized);
}

async function boot() {
  initGlobalEvents();
  if (!location.hash) history.replaceState(null, '', '#/');
  await renderRoute();
}

boot();
