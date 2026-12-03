/**
 * 轻量 HTTP 抓取（不启浏览器）：用于 SSR 页面（htmlmap sitemap）与静态接口。
 */
'use strict';
const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';

async function httpGet(url, opts) {
  const o = opts || {};
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs || 15000);
  const t0 = Date.now();
  try {
    const r = await fetch(url, {
      signal: ctl.signal,
      redirect: 'follow',
      headers: Object.assign({
        'User-Agent': o.ua || DEFAULT_UA,
        'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'Cache-Control': 'no-cache',
      }, o.headers || {}),
    });
    const text = await r.text();
    return { ok: r.ok, status: r.status, text, len: text.length, ms: Date.now() - t0, url };
  } catch (e) {
    return { ok: false, status: 0, text: '', len: 0, ms: Date.now() - t0, url, error: String(e && e.message || e) };
  } finally { clearTimeout(timer); }
}

async function httpJson(url, opts) {
  const r = await httpGet(url, opts);
  let json = null;
  try { json = JSON.parse(r.text); } catch (e) {}
  return Object.assign({}, r, { json });
}

module.exports = { httpGet, httpJson, DEFAULT_UA };
