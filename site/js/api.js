export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

async function parseResponse(res) {
  let data = null;
  const text = await res.text();
  if (text) {
    try { data = JSON.parse(text); } catch (_) { data = null; }
  }
  if (!res.ok) {
    const message = (data && data.error) || `请求失败（${res.status}）`;
    const err = new ApiError(message, res.status, data);
    if (res.status === 401) window.dispatchEvent(new CustomEvent('xj:unauthorized'));
    throw err;
  }
  return data;
}

export async function apiFetch(path, opts = {}) {
  const { method = 'GET', body, signal } = opts;
  const headers = {};
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: payload,
    credentials: 'same-origin',
    signal
  });
  return parseResponse(res);
}

export async function uploadFile(file, kind) {
  const res = await fetch(`/api/uploads?kind=${encodeURIComponent(kind)}&filename=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
    credentials: 'same-origin'
  });
  return parseResponse(res);
}
