/**
 * 最小化指纹修补（等价替代 dmhub-fingerprint-inject.js 的浏览器侧能力：
 * 该文件依赖 Electron 的 process.argv 取种子，在纯 Chrome 页面里不成立，
 * 这里用 profile 名派生确定性种子，实现同 profile 稳定、跨 profile 有差异）
 */
'use strict';

function seedFromName(name) {
  let h = 2166136261 >>> 0;
  const s = String(name || 'p1');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

/** 页面首帧前注入（addInitScript），从源头抹掉自动化痕迹 */
function buildInitScript(profileName) {
  const seed = seedFromName(profileName);
  return `(() => {
  const SEED = ${seed} >>> 0;
  const rnd = (() => { let s = SEED || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
  const native = (fn, name) => { try { Object.defineProperty(fn, 'name', { value: name, configurable: true }); fn.toString = () => 'function ' + name + '() { [native code] }'; } catch (e) {} return fn; };

  // 1. webdriver
  try { Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => undefined, configurable: true }); } catch (e) {}

  // 2. 语言/平台
  try { Object.defineProperty(Navigator.prototype, 'languages', { get: () => ['zh-CN', 'zh', 'en'], configurable: true }); } catch (e) {}

  // 3. plugins / mimeTypes 非空
  try {
    const mk = (name) => { const p = { name, filename: 'internal-pdf-viewer', description: 'Portable Document Format', length: 1 }; p.item = () => p; p.namedItem = () => p; return p; };
    const arr = [mk('PDF Viewer'), mk('Chrome PDF Viewer'), mk('Chromium PDF Viewer')];
    arr.item = (i) => arr[i] || null; arr.namedItem = (n) => arr.find((x) => x.name === n) || null; arr.refresh = () => {};
    Object.defineProperty(Navigator.prototype, 'plugins', { get: () => arr, configurable: true });
    const mt = [{ type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format', enabledPlugin: arr[0] }];
    mt.item = (i) => mt[i] || null; mt.namedItem = () => mt[0];
    Object.defineProperty(Navigator.prototype, 'mimeTypes', { get: () => mt, configurable: true });
  } catch (e) {}

  // 4. window.chrome
  try {
    if (!window.chrome) window.chrome = {};
    if (!window.chrome.runtime) window.chrome.runtime = { id: undefined, connect: () => {}, sendMessage: () => {} };
    if (!window.chrome.app) window.chrome.app = { isInstalled: false, InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' }, RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' } };
    if (!window.chrome.csi) window.chrome.csi = () => ({ startE: Date.now() - 3000, onloadT: Date.now() - 200, pageT: 12 + rnd() * 30, tran: 15 });
    if (!window.chrome.loadTimes) window.chrome.loadTimes = () => ({ requestTime: Date.now() / 1000 - 1.2, startLoadTime: Date.now() / 1000 - 1.1, commitLoadTime: Date.now() / 1000 - 0.9, finishDocumentLoadTime: Date.now() / 1000 - 0.4, finishLoadTime: Date.now() / 1000 - 0.2, firstPaintTime: Date.now() / 1000 - 0.35, firstPaintAfterLoadTime: 0, navigationType: 'Other', wasFetchedViaSpdy: true, wasNpnNegotiated: true, npnNegotiatedProtocol: 'h2', wasAlternateProtocolAvailable: false, connectionInfo: 'h2' });
  } catch (e) {}

  // 5. permissions.query 的 notifications 一致性
  try {
    const orig = navigator.permissions && navigator.permissions.query ? navigator.permissions.query.bind(navigator.permissions) : null;
    if (orig) navigator.permissions.query = native(function (p) {
      if (p && p.name === 'notifications') return Promise.resolve({ state: Notification.permission, onchange: null });
      return orig(p);
    }, 'query');
  } catch (e) {}

  // 6. WebGL 渲染器（按种子微调）
  try {
    const vendors = ['Google Inc. (NVIDIA)', 'Google Inc. (Intel)', 'Google Inc. (AMD)'];
    const renderers = ['ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (AMD, AMD Radeon RX 580 Direct3D11 vs_5_0 ps_5_0, D3D11)'];
    const idx = SEED % 3;
    const patch = (proto) => {
      if (!proto || !proto.getParameter) return;
      const nativeGet = proto.getParameter;
      proto.getParameter = native(function (p) {
        if (p === 37445) return vendors[idx];
        if (p === 37446) return renderers[idx];
        return nativeGet.call(this, p);
      }, 'getParameter');
    };
    patch(window.WebGLRenderingContext && window.WebGLRenderingContext.prototype);
    patch(window.WebGL2RenderingContext && window.WebGL2RenderingContext.prototype);
  } catch (e) {}

  // 7. canvas 像素级微扰（±1/255，肉眼与业务无感）
  try {
    const ctxProto = window.CanvasRenderingContext2D && window.CanvasRenderingContext2D.prototype;
    if (ctxProto && ctxProto.getImageData) {
      const gid = ctxProto.getImageData;
      ctxProto.getImageData = native(function () {
        const d = gid.apply(this, arguments);
        try {
          let s = SEED || 1;
          for (let i = 0; i < d.data.length; i += 4 * 97) {
            s = (s * 1103515245 + 12345) >>> 0;
            const delta = (s % 3) - 1;
            if (delta) { d.data[i] = Math.min(255, Math.max(0, d.data[i] + delta)); }
          }
        } catch (e) {}
        return d;
      }, 'getImageData');
    }
  } catch (e) {}

  // 8. hardwareConcurrency / deviceMemory
  try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 + (SEED % 5), configurable: true }); } catch (e) {}
  try { Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => [8, 16][SEED % 2], configurable: true }); } catch (e) {}

  // 9. iframe 内 webdriver 兜底
  try {
    const bindFrame = (f) => { try { f.contentWindow && Object.defineProperty(f.contentWindow.navigator, 'webdriver', { get: () => undefined, configurable: true }); } catch (e) {} };
    const ce = document.createElement.bind(document);
    document.createElement = native(function (tag, opts) { const el = ce(tag, opts); if (String(tag).toLowerCase() === 'iframe') el.addEventListener('load', () => bindFrame(el), true); return el; }, 'createElement');
  } catch (e) {}
})();`;
}

module.exports = { buildInitScript, seedFromName };
