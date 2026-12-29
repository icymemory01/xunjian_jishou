'use strict';

const dns = require('node:dns').promises;
const net = require('node:net');
const { HttpError } = require('../http');

function ipToLong(ip) {
  return ip.split('.').reduce((acc, part) => ((acc << 8) >>> 0) + Number(part), 0) >>> 0;
}

function isPrivateIPv4(ip) {
  const n = ipToLong(ip);
  const ranges = [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
    ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
    ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
    ['224.0.0.0', 4], ['240.0.0.0', 4], ['255.255.255.255', 32]
  ];
  return ranges.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (n & mask) === (ipToLong(base) & mask);
  });
}

function isPrivateIP(address) {
  const ip = String(address || '').toLowerCase();
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true;
    if (ip.startsWith('ff')) return true;
    const mapped = ip.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIPv4(mapped[1]);
    return false;
  }
  return true;
}

async function assertPublicUrl(rawUrl) {
  let url;
  try { url = new URL(String(rawUrl || '').trim()); } catch (_) { throw new HttpError(400, '链接格式不正确'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new HttpError(400, '仅支持 http / https 公开页面');
  if (url.username || url.password) throw new HttpError(400, '链接不能包含账号信息');
  if (url.port && !['80', '443'].includes(url.port)) throw new HttpError(400, '仅支持 80 / 443 端口的公开页面');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new HttpError(400, '不能访问本机或内网地址');
  }
  let addresses;
  if (net.isIP(host)) {
    addresses = [{ address: host }];
  } else {
    try { addresses = await dns.lookup(host, { all: true, verbatim: true }); } catch (_) {
      throw new HttpError(400, '域名无法解析');
    }
  }
  if (!addresses.length) throw new HttpError(400, '域名无法解析');
  if (addresses.some((item) => isPrivateIP(item.address))) {
    throw new HttpError(400, '不能访问本机或内网地址');
  }
  return url;
}

async function readLimited(res, maxBytes) {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch (_) { /* ignore */ }
      throw new HttpError(400, '页面内容过大，无法抓取');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function safeFetchText(rawUrl, opts = {}) {
  const { maxBytes = 2 * 1024 * 1024, timeoutMs = 12000, maxHops = 4 } = opts;
  let current = String(rawUrl || '').trim();
  for (let hop = 0; hop <= maxHops; hop += 1) {
    const url = await assertPublicUrl(current);
    let res;
    try {
      res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'User-Agent': 'XunjianBot/1.0 (public announcement archiver)',
          'Accept': 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5'
        }
      });
    } catch (err) {
      throw new HttpError(502, `抓取失败：${(err && err.message) || '网络错误'}`);
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const location = res.headers.get('location');
      if (!location) throw new HttpError(502, '远端返回了不完整的重定向');
      current = new URL(location, url).toString();
      continue;
    }
    if (!res.ok) throw new HttpError(502, `抓取失败：远端返回 HTTP ${res.status}`);
    const contentType = res.headers.get('content-type') || '';
    if (contentType && !/text\/html|application\/xhtml|text\/plain/i.test(contentType)) {
      throw new HttpError(400, '该链接不是可解析的网页');
    }
    const text = await readLimited(res, maxBytes);
    return { url: current, text, contentType };
  }
  throw new HttpError(502, '重定向次数过多');
}

function decodeEntities(value) {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function stripTags(html) {
  return String(html || '')
    .replace(/<(script|style|noscript|svg|canvas|iframe|form|nav|header|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, (m) => decodeEntities(m));
}

function pickMeta(html, patterns) {
  for (const re of patterns) {
    const m = html.match(re);
    if (m && m[1]) return decodeEntities(m[1].trim());
  }
  return '';
}

function extractDate(text) {
  const m = String(text || '').match(/(20\d{2})[-年/.](\d{1,2})[-月/.](\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
}

/** 轻量解析公开公告页面；复杂前端渲染页面可能只能拿到标题，由管理员补充正文。 */
function parseAnnouncementHtml(html, url) {
  const source = String(html || '');
  const title = (pickMeta(source, [
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i,
    /<title[^>]*>([\s\S]*?)<\/title>/i
  ]) || '').replace(/\s+/g, ' ').trim();

  const siteName = pickMeta(source, [
    /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+name=["']application-name["'][^>]+content=["']([^"']+)["']/i
  ]);

  const publishedRaw = pickMeta(source, [
    /<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+name=["'](?:publishdate|pubdate|date|PubDate)["'][^>]+content=["']([^"']+)["']/i,
    /<time[^>]+datetime=["']([^"']+)["']/i
  ]);
  let publishedAt = extractDate(publishedRaw);

  const articleMatch = source.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = source.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const bodyMatch = source.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  let content = '';

  // 先取正文所在区域，再清理脚本、导航、页眉页脚
  const scope = articleMatch ? articleMatch[1] : mainMatch ? mainMatch[1] : bodyMatch ? bodyMatch[1] : source;
  content = stripTags(scope).replace(/[ \t\r\f\v]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!publishedAt) publishedAt = extractDate(content);
  const lines = content.split('\n').map((l) => l.trim()).filter(Boolean);
  // 去掉过短的导航碎片
  content = lines.filter((l) => l.length > 8).join('\n').slice(0, 16000);

  let host = '';
  try { host = new URL(url).hostname; } catch (_) { /* ignore */ }
  return {
    title: title.slice(0, 160),
    source_name: (siteName || host).slice(0, 120),
    source_url: url,
    published_at: publishedAt,
    summary: content.replace(/\s+/g, ' ').slice(0, 220),
    content
  };
}

module.exports = { safeFetchText, parseAnnouncementHtml, isPrivateIP, assertPublicUrl };
