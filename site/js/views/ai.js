import { apiFetch } from '../api.js';
import { handleError, toast } from '../ui.js';

const QUICK_PROMPTS = [
  '怎么发布项目需求？',
  '如何提交报价和锁定供货意向？',
  '企业负责人怎么邀请和审批成员？',
  '信用档案里的信息从哪里来？'
];

export function mountAIWidget() {
  const host = document.getElementById('ai-widget');
  if (!host) return;
  host.innerHTML = `
    <div class="ai-widget-root">
      <aside class="ai-panel" id="ai-panel" hidden aria-label="寻建小寻 AI 助手">
        <div class="ai-head">
          <img id="ai-head-mascot" src="assets/ai-xiaoxun-stand.png" alt="">
          <div class="ai-head-main">
            <div class="ai-head-title">寻建小寻</div>
            <div class="ai-head-sub">AI 助手 · 信息辅助，不替代人工核验</div>
          </div>
          <button type="button" class="ai-close" id="ai-close" aria-label="关闭助手">×</button>
        </div>
        <div class="ai-messages" id="ai-messages"></div>
        <div class="ai-quick" id="ai-quick">
          ${QUICK_PROMPTS.map((p) => `<button type="button" data-prompt="${p}">${p}</button>`).join('')}
        </div>
        <div class="ai-input-row">
          <textarea id="ai-input" rows="1" maxlength="2000" placeholder="问问我：怎么发布项目？如何报价？"></textarea>
          <button type="button" id="ai-send">发送</button>
        </div>
        <div class="ai-note">AI 可能会出错。企业信用、项目进度与审核结果以平台人工核验为准；平台不提供支付、担保或交易托管。</div>
      </aside>
      <button type="button" class="ai-fab" id="ai-fab" aria-label="打开寻建小寻 AI 助手">
        <img src="assets/ai-xiaoxun-stand.png" alt="">
      </button>
    </div>`;

  const panel = host.querySelector('#ai-panel');
  const fab = host.querySelector('#ai-fab');
  const messagesEl = host.querySelector('#ai-messages');
  const input = host.querySelector('#ai-input');
  const sendBtn = host.querySelector('#ai-send');
  const closeBtn = host.querySelector('#ai-close');
  const quick = host.querySelector('#ai-quick');
  const headMascot = host.querySelector('#ai-head-mascot');
  const fabImg = fab.querySelector('img');

  const messages = [];
  let isOpen = false;
  let loading = false;
  let mascotTimer = null;

  function appendBubble(role, content, extraClass = '') {
    const wrap = document.createElement('div');
    wrap.className = `ai-msg ${role} ${extraClass}`;
    const label = document.createElement('div');
    label.className = 'ai-msg-label';
    label.textContent = role === 'user' ? '我' : '寻建小寻';
    const bubble = document.createElement('div');
    bubble.className = 'ai-msg-bubble';
    bubble.textContent = content;
    wrap.append(label, bubble);
    messagesEl.appendChild(wrap);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return wrap;
  }

  function addMessage(role, content, extra = {}) {
    messages.push({ role, content, ...extra });
    appendBubble(role, content, extra.degraded ? 'degraded' : '');
  }

  addMessage('assistant', '你好，我是寻建小寻。可以问我平台怎么用、项目和货源怎么发布、报价与锁定如何操作、企业成员如何协作，以及信用档案里的信息如何归档。\n\n我只做信息与操作指引，不提供交易担保或资金服务，也不代替人工审核。');

  function startMascot() {
    stopMascot();
    let wave = false;
    mascotTimer = setInterval(() => {
      wave = !wave;
      const src = wave ? 'assets/ai-xiaoxun-wave.png' : 'assets/ai-xiaoxun-stand.png';
      headMascot.src = src;
      fabImg.src = 'assets/ai-xiaoxun-stand.png';
    }, 1400);
  }
  function stopMascot() {
    if (mascotTimer) { clearInterval(mascotTimer); mascotTimer = null; }
    headMascot.src = 'assets/ai-xiaoxun-stand.png';
  }

  function openPanel() {
    isOpen = true;
    panel.hidden = false;
    fab.style.display = 'none';
    startMascot();
    setTimeout(() => input.focus(), 30);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }
  function closePanel() {
    isOpen = false;
    panel.hidden = true;
    fab.style.display = '';
    stopMascot();
  }

  async function send(text) {
    const message = String(text || '').trim();
    if (!message || loading) return;
    const history = messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));
    addMessage('user', message);
    input.value = '';
    input.style.height = 'auto';
    loading = true;
    sendBtn.disabled = true;
    const typing = appendBubble('assistant', '正在思考…', 'typing');
    try {
      const res = await apiFetch('/ai/chat', { method: 'POST', body: { message, history } });
      typing.remove();
      addMessage('assistant', res.reply || '抱歉，我暂时没有合适回答。', { degraded: Boolean(res.degraded) });
      if (res.degraded) toast('AI 服务降级，当前使用平台规则兜底', 'warn');
    } catch (err) {
      typing.remove();
      addMessage('assistant', '抱歉，这个问题暂时无法回答。你可以稍后再试，或查看对应页面说明；涉及审核结果以平台人工核验为准。', { degraded: true });
      handleError(err);
    } finally {
      loading = false;
      sendBtn.disabled = false;
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  }

  fab.addEventListener('click', openPanel);
  closeBtn.addEventListener('click', closePanel);
  sendBtn.addEventListener('click', () => send(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send(input.value);
    }
  });
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 100)}px`;
  });
  quick.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-prompt]');
    if (!btn) return;
    send(btn.dataset.prompt || btn.textContent);
  });
}
