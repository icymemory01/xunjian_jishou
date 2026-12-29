import { state, loadBootstrap } from '../store.js';
import { apiFetch } from '../api.js';
import { $, esc, toast, handleError, openModal, setButtonBusy, icon } from '../ui.js';

function safeNext(raw) {
  const value = String(raw || '/');
  if (!value.startsWith('/') || value.startsWith('//')) return '/';
  if (value.startsWith('/login')) return '/';
  return value;
}

export async function authView({ query }) {
  const el = document.createElement('div');
  el.className = 'auth-wrap container';

  if (state.user) {
    el.innerHTML = `
      <div class="auth-layout" style="grid-template-columns:1fr;max-width:560px">
        <section class="auth-card" style="text-align:center">
          <div class="profile-avatar" style="margin:0 auto 14px">${esc(state.user.name.slice(0, 1))}</div>
          <h1 class="page-title" style="font-size:24px">欢迎回来，${esc(state.user.name)}</h1>
          <p class="page-sub" style="margin-left:auto;margin-right:auto">你已登录，无需重复登录。</p>
          <div class="inline-actions" style="justify-content:center;margin-top:18px">
            <a class="btn btn-primary" href="#/">回到首页</a>
            <a class="btn btn-outline" href="#/account">个人中心</a>
          </div>
        </section>
      </div>`;
    return { el, title: '登录' };
  }

  const initialTab = query.get('tab') === 'register' ? 'register' : 'login';
  const initialMode = query.get('mode') === 'code' ? 'code' : 'password';
  const next = safeNext(query.get('next') || '/');
  let currentTab = initialTab;
  let loginMode = initialMode;
  let timers = [];

  el.innerHTML = `
    <div class="auth-layout">
      <aside class="auth-side">
        <div>
          <div class="brand">
            <img src="assets/brand-icon.png" alt="" width="44" height="44">
            <span class="brand-text">寻建<small>XUNJIAN</small></span>
          </div>
          <h1>不做交易，<br>只做精准对接。</h1>
          <p>把项目需求拆成材料清单与进度条，把资质、履约与商会公开信息收进同一份信用档案。</p>
          <ul>
            <li>项目需求人工核验后上线，材料缺口一目了然</li>
            <li>企业共享工作区，负责人协作维护货源</li>
            <li>报价与锁定供货意向，仅作对接记录</li>
            <li>AI 辅助整理信息，审核与判断留给人工</li>
          </ul>
        </div>
        <div class="auth-side-foot">平台不设支付、资金池、履约担保或供应链金融。${next !== '/' ? '<br>登录后将返回刚才的页面。' : ''}</div>
      </aside>
      <section class="auth-card">
        <div class="auth-tabs" role="tablist">
          <button type="button" class="auth-tab ${currentTab === 'login' ? 'active' : ''}" data-tab="login" role="tab">登录</button>
          <button type="button" class="auth-tab ${currentTab === 'register' ? 'active' : ''}" data-tab="register" role="tab">注册</button>
        </div>
        <div id="auth-panel"></div>
        <p class="auth-page-hint">演示环境验证码会直接显示在页面上；企业注册请先注册个人账号，再在个人中心创建企业。</p>
      </section>
    </div>`;

  const panel = $('#auth-panel', el);

  const clearTimers = () => {
    for (const t of timers) clearInterval(t);
    timers = [];
  };

  const countdown = (btn, seconds = 60) => {
    let left = seconds;
    btn.disabled = true;
    const original = btn.dataset.originalText || btn.textContent;
    btn.dataset.originalText = original;
    btn.textContent = `${left}s 后重试`;
    const timer = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(timer);
        btn.disabled = false;
        btn.textContent = original;
      } else {
        btn.textContent = `${left}s 后重试`;
      }
    }, 1000);
    timers.push(timer);
  };

  const requestCode = async (btn, body, hintEl) => {
    setButtonBusy(btn, true, '发送中…');
    try {
      const data = await apiFetch('/auth/request-code', { method: 'POST', body });
      if (hintEl) {
        hintEl.hidden = false;
        hintEl.innerHTML = data.demoCode
          ? `演示验证码：<strong>${esc(data.demoCode)}</strong>（5 分钟内有效，不用于正式环境）`
          : '验证码已发送，请查收短信。';
      }
      toast(data.demoCode ? `验证码：${data.demoCode}` : '验证码已发送', 'success', 6000);
      btn.disabled = false;
      btn.textContent = btn.dataset.originalText || '获取验证码';
      countdown(btn, 60);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = btn.dataset.originalText || '获取验证码';
      handleError(err);
    }
  };

  const afterLogin = async (data, message) => {
    toast(message || '登录成功', 'success');
    await loadBootstrap();
    const target = next === '/' ? '#/' : `#${next}`;
    if (location.hash === target) window.dispatchEvent(new Event('xj:refresh'));
    else location.hash = target;
  };

  const openResetModal = () => {
    let resetTimer = null;
    let closed = false;
    const modal = openModal({
      title: '重置密码',
      size: 'modal-sm',
      content: `
        <form id="reset-form" class="auth-form">
          <div class="field">
            <label for="reset-identifier">手机号或邮箱<span class="req">*</span></label>
            <input id="reset-identifier" type="text" maxlength="120" autocomplete="username" placeholder="用于定位账号">
          </div>
          <div class="field">
            <label for="reset-code">验证码<span class="req">*</span></label>
            <div class="otp-row">
              <input id="reset-code" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 位验证码">
              <button type="button" class="btn btn-outline otp-btn" id="reset-code-btn" data-original-text="获取验证码">获取验证码</button>
            </div>
            <div class="code-hint" id="reset-hint" hidden></div>
            <span class="field-hint">验证码会发送到账号绑定的手机号。</span>
          </div>
          <div class="field">
            <label for="reset-password">新密码<span class="req">*</span></label>
            <input id="reset-password" type="password" maxlength="64" autocomplete="new-password" placeholder="8-64 位，字母 + 数字">
          </div>
          <div class="field">
            <label for="reset-password2">确认新密码<span class="req">*</span></label>
            <input id="reset-password2" type="password" maxlength="64" autocomplete="new-password">
          </div>
          <button class="btn btn-primary btn-block" type="submit" id="reset-submit">重置密码</button>
        </form>`,
      onClose() {
        closed = true;
        if (resetTimer) clearInterval(resetTimer);
      }
    });
    if (!modal) return;
    const layer = modal.layer;
    const codeBtn = $('#reset-code-btn', layer);
    const hint = $('#reset-hint', layer);
    codeBtn.addEventListener('click', async () => {
      const identifier = $('#reset-identifier', layer).value.trim();
      if (!identifier) { toast('请先输入手机号或邮箱', 'warn'); return; }
      setButtonBusy(codeBtn, true, '发送中…');
      try {
        const data = await apiFetch('/auth/request-code', { method: 'POST', body: { identifier, purpose: 'reset' } });
        hint.hidden = false;
        hint.innerHTML = data.demoCode
          ? `演示验证码：<strong>${esc(data.demoCode)}</strong>（5 分钟内有效）`
          : '验证码已发送到绑定手机号。';
        toast(data.demoCode ? `验证码：${data.demoCode}` : '验证码已发送', 'success', 6000);
        codeBtn.disabled = false;
        codeBtn.textContent = codeBtn.dataset.originalText || '获取验证码';
        let left = 60;
        codeBtn.disabled = true;
        codeBtn.textContent = `${left}s 后重试`;
        resetTimer = setInterval(() => {
          left -= 1;
          if (closed) return;
          if (left <= 0) {
            clearInterval(resetTimer);
            codeBtn.disabled = false;
            codeBtn.textContent = codeBtn.dataset.originalText || '获取验证码';
          } else {
            codeBtn.textContent = `${left}s 后重试`;
          }
        }, 1000);
      } catch (err) {
        codeBtn.disabled = false;
        codeBtn.textContent = codeBtn.dataset.originalText || '获取验证码';
        handleError(err);
      }
    });
    $('#reset-form', layer).addEventListener('submit', async (e) => {
      e.preventDefault();
      const identifier = $('#reset-identifier', layer).value.trim();
      const code = $('#reset-code', layer).value.trim();
      const password = $('#reset-password', layer).value;
      const password2 = $('#reset-password2', layer).value;
      if (!identifier) { toast('请输入手机号或邮箱', 'warn'); return; }
      if (!/^\d{6}$/.test(code)) { toast('请输入 6 位验证码', 'warn'); return; }
      if (password !== password2) { toast('两次输入的密码不一致', 'warn'); return; }
      const submit = $('#reset-submit', layer);
      setButtonBusy(submit, true, '重置中…');
      try {
        await apiFetch('/auth/password/reset', { method: 'POST', body: { identifier, code, password } });
        toast('密码已重置，请使用新密码登录', 'success');
        modal.close();
        loginMode = 'password';
        renderPanel();
      } catch (err) {
        handleError(err);
        setButtonBusy(submit, false);
      }
    });
  };

  const renderRegister = () => {
    panel.innerHTML = `
      <form class="auth-form" id="register-form" novalidate>
        <div class="form-grid">
          <div class="field">
            <label for="reg-name">姓名<span class="req">*</span></label>
            <input id="reg-name" type="text" maxlength="30" autocomplete="name" placeholder="2-30 个字符">
          </div>
          <div class="field">
            <label for="reg-city">所在城市</label>
            <input id="reg-city" type="text" maxlength="30" autocomplete="address-level2" placeholder="例如：杭州">
          </div>
          <div class="field">
            <label for="reg-phone">手机号<span class="req">*</span></label>
            <input id="reg-phone" type="tel" inputmode="numeric" maxlength="11" autocomplete="tel" placeholder="11 位大陆手机号">
          </div>
          <div class="field">
            <label for="reg-email">邮箱<span class="req">*</span></label>
            <input id="reg-email" type="email" maxlength="120" autocomplete="email" placeholder="用于登录与账号识别">
          </div>
          <div class="field full">
            <label for="reg-code">手机验证码<span class="req">*</span></label>
            <div class="otp-row">
              <input id="reg-code" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 位验证码">
              <button type="button" class="btn btn-outline otp-btn" id="reg-code-btn" data-original-text="获取验证码">获取验证码</button>
            </div>
            <div class="code-hint" id="reg-hint" hidden></div>
          </div>
          <div class="field">
            <label for="reg-password">密码<span class="req">*</span></label>
            <input id="reg-password" type="password" maxlength="64" autocomplete="new-password" placeholder="8-64 位，字母 + 数字">
          </div>
          <div class="field">
            <label for="reg-password2">确认密码<span class="req">*</span></label>
            <input id="reg-password2" type="password" maxlength="64" autocomplete="new-password">
          </div>
        </div>
        <label class="check-row">
          <input type="checkbox" id="reg-apply">
          <span>同时申请成为平台管理员（可选，由总管理审批；管理员保留个人功能，但不能创建或加入企业）</span>
        </label>
        <button class="btn btn-primary btn-block" type="submit" id="reg-submit">注册并登录</button>
        <p class="auth-hint">注册即表示你理解：平台只做信息撮合与信用展示，不提供支付、担保或交易保证；信用分与匹配分不构成平台担保。</p>
      </form>`;

    const phoneInput = $('#reg-phone', panel);
    const codeBtn = $('#reg-code-btn', panel);
    codeBtn.addEventListener('click', () => {
      const phone = phoneInput.value.trim();
      if (!/^1[3-9]\d{9}$/.test(phone)) { toast('请输入正确的 11 位手机号', 'warn'); return; }
      requestCode(codeBtn, { phone, purpose: 'register' }, $('#reg-hint', panel));
    });

    $('#register-form', panel).addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('#reg-name', panel).value.trim();
      const city = $('#reg-city', panel).value.trim();
      const phone = phoneInput.value.trim();
      const email = $('#reg-email', panel).value.trim();
      const code = $('#reg-code', panel).value.trim();
      const password = $('#reg-password', panel).value;
      const password2 = $('#reg-password2', panel).value;
      const applyAdmin = $('#reg-apply', panel).checked;
      if (name.length < 2 || name.length > 30) { toast('姓名需为 2-30 个字符', 'warn'); return; }
      if (!/^1[3-9]\d{9}$/.test(phone)) { toast('请输入正确的 11 位手机号', 'warn'); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('请输入正确的邮箱', 'warn'); return; }
      if (!/^\d{6}$/.test(code)) { toast('请输入 6 位验证码', 'warn'); return; }
      if (password.length < 8 || password.length > 64 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        toast('密码需为 8-64 位且同时包含字母和数字', 'warn'); return;
      }
      if (password !== password2) { toast('两次输入的密码不一致', 'warn'); return; }
      const submit = $('#reg-submit', panel);
      setButtonBusy(submit, true, '注册中…');
      try {
        const data = await apiFetch('/auth/register', { method: 'POST', body: { name, city, phone, email, password, code, applyAdmin } });
        await afterLogin(data, data.message || '注册成功');
      } catch (err) {
        handleError(err);
        setButtonBusy(submit, false);
      }
    });
  };

  const renderLogin = () => {
    panel.innerHTML = `
      <div class="auth-subtabs">
        <button type="button" class="${loginMode === 'password' ? 'active' : ''}" data-mode="password">密码登录</button>
        <button type="button" class="${loginMode === 'code' ? 'active' : ''}" data-mode="code">验证码登录</button>
      </div>
      ${loginMode === 'password' ? `
        <form class="auth-form" id="login-password-form" novalidate>
          <div class="field">
            <label for="login-identifier">手机号或邮箱<span class="req">*</span></label>
            <input id="login-identifier" type="text" maxlength="120" autocomplete="username" placeholder="输入手机号或邮箱">
          </div>
          <div class="field">
            <label for="login-password">密码<span class="req">*</span></label>
            <input id="login-password" type="password" maxlength="64" autocomplete="current-password" placeholder="输入密码">
          </div>
          <button class="btn btn-primary btn-block" type="submit" id="login-submit">登录</button>
        </form>` : `
        <form class="auth-form" id="login-code-form" novalidate>
          <div class="field">
            <label for="login-phone">手机号<span class="req">*</span></label>
            <input id="login-phone" type="tel" inputmode="numeric" maxlength="11" autocomplete="tel" placeholder="已注册的 11 位手机号">
          </div>
          <div class="field">
            <label for="login-code">验证码<span class="req">*</span></label>
            <div class="otp-row">
              <input id="login-code" type="text" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6 位验证码">
              <button type="button" class="btn btn-outline otp-btn" id="login-code-btn" data-original-text="获取验证码">获取验证码</button>
            </div>
            <div class="code-hint" id="login-hint" hidden></div>
          </div>
          <button class="btn btn-primary btn-block" type="submit" id="login-submit">登录</button>
        </form>`}
      <div class="auth-links">
        <button type="button" id="forgot-password">忘记密码？</button>
        <button type="button" id="go-register">还没有账号？注册个人账号</button>
      </div>`;

    $('.auth-subtabs', panel).addEventListener('click', (e) => {
      const btn = e.target.closest('[data-mode]');
      if (!btn) return;
      loginMode = btn.dataset.mode;
      clearTimers();
      renderPanel();
    });
    $('#forgot-password', panel).addEventListener('click', openResetModal);
    $('#go-register', panel).addEventListener('click', () => { currentTab = 'register'; clearTimers(); setTabUI(); renderPanel(); });

    if (loginMode === 'password') {
      $('#login-password-form', panel).addEventListener('submit', async (e) => {
        e.preventDefault();
        const identifier = $('#login-identifier', panel).value.trim();
        const password = $('#login-password', panel).value;
        if (!identifier || !password) { toast('请输入账号和密码', 'warn'); return; }
        const submit = $('#login-submit', panel);
        setButtonBusy(submit, true, '登录中…');
        try {
          const data = await apiFetch('/auth/login-password', { method: 'POST', body: { identifier, password } });
          await afterLogin(data, data.message || '登录成功');
        } catch (err) {
          handleError(err);
          setButtonBusy(submit, false);
        }
      });
    } else {
      const phoneInput = $('#login-phone', panel);
      const codeBtn = $('#login-code-btn', panel);
      codeBtn.addEventListener('click', () => {
        const phone = phoneInput.value.trim();
        if (!/^1[3-9]\d{9}$/.test(phone)) { toast('请输入正确的 11 位手机号', 'warn'); return; }
        requestCode(codeBtn, { phone, purpose: 'login' }, $('#login-hint', panel));
      });
      $('#login-code-form', panel).addEventListener('submit', async (e) => {
        e.preventDefault();
        const phone = phoneInput.value.trim();
        const code = $('#login-code', panel).value.trim();
        if (!/^1[3-9]\d{9}$/.test(phone)) { toast('请输入正确的 11 位手机号', 'warn'); return; }
        if (!/^\d{6}$/.test(code)) { toast('请输入 6 位验证码', 'warn'); return; }
        const submit = $('#login-submit', panel);
        setButtonBusy(submit, true, '登录中…');
        try {
          const data = await apiFetch('/auth/login-code', { method: 'POST', body: { phone, code } });
          await afterLogin(data, data.message || '登录成功');
        } catch (err) {
          handleError(err);
          setButtonBusy(submit, false);
        }
      });
    }
  };

  const setTabUI = () => {
    el.querySelectorAll('.auth-tab').forEach((tab) => tab.classList.toggle('active', tab.dataset.tab === currentTab));
  };

  const renderPanel = () => {
    if (currentTab === 'register') renderRegister();
    else renderLogin();
  };

  el.querySelectorAll('.auth-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      currentTab = tab.dataset.tab;
      clearTimers();
      setTabUI();
      renderPanel();
    });
  });

  setTabUI();
  renderPanel();

  return {
    el,
    title: '登录',
    cleanup() { clearTimers(); }
  };
}
