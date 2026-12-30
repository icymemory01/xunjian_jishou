import { apiFetch } from '../api.js';
import { loadBootstrap } from '../store.js';
import { esc } from '../ui.js';

export async function ssoView({ query }) {
  const el = document.createElement('div');
  el.className = 'auth-wrap container';
  const token = String(query.get('token') || '').trim();
  try {
    window.history.replaceState(null, '', '#/sso');
  } catch (_) { /* ignore */ }

  if (!token) {
    el.innerHTML = `
      <div class="auth-layout" style="grid-template-columns:1fr;max-width:560px">
        <section class="auth-card" style="text-align:center">
          <h1>缺少登录凭证</h1>
          <p style="color:var(--muted);line-height:1.7">请返回主站，登录后点击“急售”重新进入。</p>
          <a class="btn btn-primary" href="#/">先浏览急售区</a>
        </section>
      </div>`;
    return { el, title: '登录' };
  }

  el.innerHTML = `
    <div class="auth-layout" style="grid-template-columns:1fr;max-width:560px">
      <section class="auth-card" style="text-align:center">
        <div class="page-loading"><span class="spinner"></span><p>正在同步主站登录状态…</p></div>
      </section>
    </div>`;

  try {
    await apiFetch('/auth/sso', { method: 'POST', body: { token } });
    await loadBootstrap();
    el.innerHTML = `
      <div class="auth-layout" style="grid-template-columns:1fr;max-width:560px">
        <section class="auth-card" style="text-align:center">
          <h1>登录成功</h1>
          <p style="color:var(--muted);line-height:1.7">主站账号已同步，正在进入急售区。</p>
        </section>
      </div>`;
    window.setTimeout(() => { window.location.hash = '#/'; }, 250);
  } catch (err) {
    const message = err && err.message ? err.message : '登录联动失败，请稍后重试';
    el.innerHTML = `
      <div class="auth-layout" style="grid-template-columns:1fr;max-width:560px">
        <section class="auth-card" style="text-align:center">
          <h1>登录联动失败</h1>
          <p style="color:var(--muted);line-height:1.7">${esc(message)}</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:16px">
            <a class="btn btn-primary" href="#/login">使用急售区账号登录</a>
            <a class="btn btn-outline" href="#/">先浏览急售区</a>
          </div>
        </section>
      </div>`;
  }
  return { el, title: '登录' };
}
