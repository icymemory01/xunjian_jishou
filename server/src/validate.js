'use strict';

const { HttpError } = require('./http');

function text(value, opts = {}) {
  const { label = '内容', min = 0, max = 200, required = false, fallback = '' } = opts;
  if (value === null || value === undefined) {
    if (required) throw new HttpError(400, `${label}不能为空`);
    return fallback;
  }
  const s = String(value).trim();
  if (!s) {
    if (required) throw new HttpError(400, `${label}不能为空`);
    return fallback;
  }
  if (s.length < min) throw new HttpError(400, `${label}至少需要 ${min} 个字符`);
  if (s.length > max) throw new HttpError(400, `${label}不能超过 ${max} 个字符`);
  return s;
}

function number(value, opts = {}) {
  const { label = '数值', min = -Infinity, max = Infinity, required = true, integer = false, fallback = null } = opts;
  if (value === null || value === undefined || value === '') {
    if (required) throw new HttpError(400, `${label}不能为空`);
    return fallback;
  }
  const n = Number(value);
  if (!Number.isFinite(n)) throw new HttpError(400, `${label}必须是数字`);
  if (integer && !Number.isInteger(n)) throw new HttpError(400, `${label}必须是整数`);
  if (n < min) throw new HttpError(400, `${label}不能小于 ${min}`);
  if (n > max) throw new HttpError(400, `${label}不能大于 ${max}`);
  return n;
}

function oneOf(value, allowed, opts = {}) {
  const { label = '选项', fallback } = opts;
  const s = String(value || '').trim();
  if (!s) {
    if (fallback !== undefined) return fallback;
    throw new HttpError(400, `请选择${label}`);
  }
  if (!allowed.includes(s)) throw new HttpError(400, `${label}不合法`);
  return s;
}

function stringList(value, opts = {}) {
  const { label = '列表', maxItems = 20, maxLen = 60 } = opts;
  let list = value;
  if (typeof list === 'string') list = list.split(/[,，、\n]/);
  if (!Array.isArray(list)) list = [];
  const out = [];
  for (const item of list) {
    const s = String(item || '').trim();
    if (!s) continue;
    if (s.length > maxLen) throw new HttpError(400, `${label}单项不能超过 ${maxLen} 个字符`);
    if (!out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
    if (out.length > maxItems) throw new HttpError(400, `${label}最多 ${maxItems} 项`);
  }
  return out;
}

function intList(value, opts = {}) {
  const { label = '编号列表', maxItems = 20 } = opts;
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    const n = Number(item);
    if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `${label}不合法`);
    if (!out.includes(n)) out.push(n);
    if (out.length > maxItems) throw new HttpError(400, `${label}最多 ${maxItems} 项`);
  }
  return out;
}

function todayOrEmpty(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new HttpError(400, '日期格式应为 YYYY-MM-DD');
  return s;
}

module.exports = { text, number, oneOf, stringList, intList, todayOrEmpty };
