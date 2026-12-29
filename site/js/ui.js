export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function refreshView() {
  window.dispatchEvent(new Event('xj:refresh'));
}

export function fmtDate(value) {
  if (!value) return '—';
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fmtDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${fmtDate(value)} ${hh}:${mm}`;
}

export function fmtNum(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('zh-CN', { maximumFractionDigits: digits });
}

export function safeHttpUrl(value) {
  const s = String(value || '').trim();
  if (!/^https?:\/\//i.test(s)) return '';
  try {
    const u = new URL(s);
    return ['http:', 'https:'].includes(u.protocol) ? u.href : '';
  } catch (_) {
    return '';
  }
}

export function toast(message, type = 'info', duration = 3800) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  while (root.children.length >= 4) root.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.textContent = String(message || '');
  root.appendChild(el);
  const timer = setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  }, duration);
  el.addEventListener('mouseenter', () => clearTimeout(timer));
}

let modalKeyHandler = null;

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.replaceChildren();
  document.body.classList.remove('modal-open');
  if (modalKeyHandler) {
    document.removeEventListener('keydown', modalKeyHandler);
    modalKeyHandler = null;
  }
}

export function openModal({ title, content, size = '', foot = '', onMount, onClose }) {
  const root = document.getElementById('modal-root');
  if (!root) return null;
  closeModal();
  const layer = document.createElement('div');
  layer.className = 'modal-layer';
  layer.innerHTML = `
    <div class="modal-backdrop" data-modal-close></div>
    <div class="modal ${size}" role="dialog" aria-modal="true">
      <div class="modal-head">
        <h3>${esc(title)}</h3>
        <button class="modal-close" type="button" aria-label="关闭" data-modal-close>×</button>
      </div>
      <div class="modal-body"></div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
    </div>`;
  const bodyEl = layer.querySelector('.modal-body');
  if (typeof content === 'string') bodyEl.innerHTML = content;
  else if (content instanceof Node) bodyEl.appendChild(content);
  root.replaceChildren(layer);
  document.body.classList.add('modal-open');
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    layer.remove();
    document.body.classList.remove('modal-open');
    if (modalKeyHandler) {
      document.removeEventListener('keydown', modalKeyHandler);
      modalKeyHandler = null;
    }
    if (typeof onClose === 'function') onClose();
  };
  layer.querySelectorAll('[data-modal-close]').forEach((node) => node.addEventListener('click', close));
  modalKeyHandler = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', modalKeyHandler);
  if (typeof onMount === 'function') onMount({ layer, bodyEl, modal: layer.querySelector('.modal'), close });
  return { layer, bodyEl, close };
}

export function confirmDialog({ title = '请确认', message = '', confirmText = '确认', cancelText = '取消', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    openModal({
      title,
      size: 'modal-sm',
      content: `<p>${esc(message)}</p>`,
      foot: `<button type="button" class="btn btn-outline" data-cancel>${esc(cancelText)}</button><button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(confirmText)}</button>`,
      onMount({ layer, close }) {
        layer.querySelector('[data-cancel]').addEventListener('click', () => { finish(false); close(); });
        layer.querySelector('[data-ok]').addEventListener('click', () => { finish(true); close(); });
      },
      onClose() { finish(false); }
    });
  });
}

export function promptDialog({ title = '请填写', label = '', hint = '', placeholder = '', value = '', confirmText = '确定', cancelText = '取消', required = true, multiline = true, danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const input = multiline
      ? `<textarea id="prompt-dialog-input" placeholder="${esc(placeholder)}" rows="3">${esc(value)}</textarea>`
      : `<input id="prompt-dialog-input" type="text" placeholder="${esc(placeholder)}" value="${esc(value)}">`;
    openModal({
      title,
      size: 'modal-sm',
      content: `
        <form id="prompt-dialog-form">
          <div class="field">
            <label for="prompt-dialog-input">${esc(label)}${required ? '<span class="req">*</span>' : ''}</label>
            ${input}
            ${hint ? `<span class="field-hint">${esc(hint)}</span>` : ''}
            <span class="field-error" id="prompt-dialog-error"></span>
          </div>
        </form>`,
      foot: `<button type="button" class="btn btn-outline" data-cancel>${esc(cancelText)}</button><button type="submit" form="prompt-dialog-form" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${esc(confirmText)}</button>`,
      onMount({ layer, close }) {
        const form = layer.querySelector('#prompt-dialog-form');
        const field = layer.querySelector('#prompt-dialog-input');
        layer.querySelector('[data-cancel]').addEventListener('click', () => { finish(null); close(); });
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const val = field.value.trim();
          if (required && !val) {
            layer.querySelector('#prompt-dialog-error').textContent = '请填写内容';
            field.focus();
            return;
          }
          finish(val);
          close();
        });
        setTimeout(() => field.focus(), 0);
      },
      onClose() { finish(null); }
    });
  });
}

export function setButtonBusy(btn, busy, busyText = '处理中…') {
  if (!btn) return;
  if (busy) {
    if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = busyText;
  } else {
    btn.disabled = false;
    if (btn.dataset.originalHtml) {
      btn.innerHTML = btn.dataset.originalHtml;
      delete btn.dataset.originalHtml;
    }
  }
}

export function handleError(err) {
  const message = (err && err.message) || '操作失败，请稍后再试';
  toast(message, 'error', 4500);
}

const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  check: '<path d="M5 12l4.5 4.5L19 7"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowUpRight: '<path d="M7 17L17 7M9 7h8v8"/>',
  chevronLeft: '<path d="M15 5l-7 7 7 7"/>',
  chevronRight: '<path d="M9 5l7 7-7 7"/>',
  sparkles: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z"/>',
  building: '<path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16"/><path d="M15 10h4a1 1 0 0 1 1 1v10M8 8h3M8 12h3M8 16h3M2 21h20"/>',
  truck: '<path d="M3 6h11v10H3zM14 9h4l3 3v4h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  shield: '<path d="M12 3l7 3v5c0 4.6-2.8 8.1-7 10-4.2-1.9-7-5.4-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 5.5a3 3 0 0 1 0 5.5M18 14c2 .8 3 2.9 3 6"/>',
  logout: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  alert: '<path d="M12 3l9 17H3z"/><path d="M12 9v5M12 17h.01"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M10 6H4v14h14v-6"/>',
  image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="10" r="1.5"/><path d="M21 16l-5-5-8 8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pin: '<path d="M12 21s7-6.3 7-11a7 7 0 1 0-14 0c0 4.7 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  filter: '<path d="M4 5h16l-6 7v7l-4-2v-5z"/>',
  award: '<circle cx="12" cy="9" r="5"/><path d="M8.5 13L7 21l5-2.5L17 21l-1.5-8"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'
};

export function icon(name, size = 18) {
  const body = ICONS[name] || ICONS.sparkles;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function progressBar(percent, warm = false) {
  const p = Math.max(0, Math.min(100, Number(percent) || 0));
  return `<div class="progress ${warm ? 'warm' : ''}"><span style="width:${p}%"></span></div>`;
}

export function notice(type, html, iconName = '') {
  const ic = iconName ? `<span class="notice-icon">${icon(iconName, 16)}</span>` : '';
  return `<div class="notice notice-${type}">${ic}<div>${html}</div></div>`;
}

export function emptyState({ iconName = 'sparkles', title = '暂无内容', text = '', action = '' }) {
  return `<div class="empty"><div class="empty-icon">${icon(iconName, 24)}</div><h3>${esc(title)}</h3><p>${esc(text)}</p>${action}</div>`;
}

export function badge(text, cls = '') {
  return `<span class="badge ${cls}">${esc(text)}</span>`;
}

export function roleLabel(user) {
  if (!user) return '访客';
  const map = { individual: '个人', enterprise_owner: '企业负责人', platform_admin: '平台管理员', super_admin: '总管理' };
  return map[user.role] || '个人';
}

export function riskLabel(level) {
  return { small: '自建 / 小型', general: '一般房建 / 市政', high: '桥梁 / 隧道 / 主体结构' }[level] || level || '—';
}

export function riskBadge(level) {
  const cls = level === 'high' ? 'badge-red' : level === 'small' ? 'badge-green' : 'badge-blue';
  return badge(riskLabel(level), cls);
}

export function sourceTypeLabel(type) {
  return { normal: '常规货源', urgent: '急售', economy: '经济型' }[type] || type || '—';
}

export function sourceTypeBadge(type) {
  const cls = type === 'urgent' ? 'badge-amber' : type === 'economy' ? 'badge-purple' : 'badge-green';
  return badge(sourceTypeLabel(type), cls);
}

export function qualityLabel(grade) {
  return grade ? `${grade} 级` : '—';
}

export function qualityBadge(grade) {
  return badge(qualityLabel(grade), grade === 'A' ? 'badge-green' : grade === 'B' ? 'badge-blue' : 'badge-amber');
}

export function statusLabel(status, kind = 'generic') {
  const maps = {
    project: { pending_review: '待平台核验', active: '已上线', rejected: '已驳回', closed: '已关闭' },
    enterprise: { pending_review: '待平台审核', active: '已通过', rejected: '已驳回' },
    supplier: { pending_review: '待核验', active: '已核验', rejected: '已驳回', offline: '已下线' },
    offer: { pending_review: '待核验', active: '已上线', rejected: '已驳回', offline: '已下线' },
    clue: { pending: '待核验', accepted: '已采纳', rejected: '已驳回' },
    invite: { pending: '待处理', accepted: '已接受', rejected: '已拒绝', cancelled: '已撤回' },
    join: { pending: '待审批', approved: '已通过', rejected: '已驳回', cancelled: '已取消' },
    admin_app: { pending: '待审批', approved: '已通过', rejected: '已驳回' },
    generic: {
      pending_review: '待审核', active: '已通过', rejected: '已驳回', pending: '待处理',
      accepted: '已采纳', approved: '已通过', cancelled: '已取消', closed: '已关闭', offline: '已下线'
    }
  };
  const map = maps[kind] || maps.generic;
  return map[status] || status || '—';
}

export function statusBadge(status, kind = 'generic') {
  const cls = ['active', 'approved', 'accepted'].includes(status) ? 'badge-green'
    : ['pending_review', 'pending'].includes(status) ? 'badge-amber'
    : ['rejected', 'closed'].includes(status) ? 'badge-red'
    : 'badge-outline';
  return badge(statusLabel(status, kind), cls);
}

export function clueKindLabel(kind) {
  return kind === 'report' ? '举报线索' : kind === 'update' ? '更新线索' : kind || '';
}

export function pager({ page, pages, makeHref }) {
  if (!pages || pages <= 1) return '';
  const prev = page > 1 ? `<a href="${esc(makeHref(page - 1))}">上一页</a>` : `<span class="disabled">上一页</span>`;
  const next = page < pages ? `<a href="${esc(makeHref(page + 1))}">下一页</a>` : `<span class="disabled">下一页</span>`;
  return `<div class="pager">${prev}<span class="current">第 ${page} / ${pages} 页</span>${next}</div>`;
}

export function qsString(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    sp.set(k, v);
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export function initials(name) {
  const s = String(name || '').trim();
  return s ? s.slice(0, 1) : '寻';
}
