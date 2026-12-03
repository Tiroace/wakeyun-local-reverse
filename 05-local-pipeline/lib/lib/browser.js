/**
 * CDP 浏览器驱动：独立 user-data-dir 起 Chromium，再用 playwright-core connectOverCDP 接管。
 * 与原生 chrome-cdp-browser.js 同一套思路（--remote-debugging-port + --user-data-dir + connectOverCDP），
 * 但不依赖 Electron 与授权租约。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn, execSync } = require('child_process');
const P = require('./paths');
const { requireApp } = require('./nm');
const { buildInitScript } = require('./stealth');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

function findBrowser() {
  for (const c of CHROME_CANDIDATES) {
    try { if (c && fs.existsSync(c)) return c; } catch (e) {}
  }
  // playwright 自带 chromium 兜底
  const base = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  try {
    for (const d of fs.readdirSync(base)) {
      if (!/^chromium-\d+$/.test(d)) continue;
      for (const rel of ['chrome-win\\chrome.exe', 'chrome-win64\\chrome.exe']) {
        const p = path.join(base, d, rel);
        if (fs.existsSync(p)) return p;
      }
    }
  } catch (e) {}
  return '';
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function portFree(port) {
  return new Promise(resolve => {
    const s = net.connect({ host: '127.0.0.1', port }, () => { s.destroy(); resolve(false); });
    s.on('error', () => resolve(true));
    s.setTimeout(600, () => { s.destroy(); resolve(true); });
  });
}

async function probeCdp(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}

async function waitCdp(port, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < (timeoutMs || 25000)) {
    const v = await probeCdp(port);
    if (v && v.webSocketDebuggerUrl) return v;
    await sleep(300);
  }
  return null;
}

function readActivePort(profileDir) {
  try {
    const f = path.join(profileDir, 'DevToolsActivePort');
    const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean);
    const port = parseInt(lines[0], 10);
    return Number.isFinite(port) ? port : 0;
  } catch (e) { return 0; }
}

function isProcessAliveWithProfile(profileDir) {
  try {
    const out = execSync('tasklist /FI "IMAGENAME eq chrome.exe" /FO CSV /NH', { encoding: 'utf8', windowsHide: true });
    return /chrome\.exe/i.test(out);
  } catch (e) { return false; }
}

/** 拉起/接管一个带独立 profile 的 Chromium，返回 CDP 句柄 */
async function launch(opts) {
  const o = opts || {};
  const profileName = o.profile || 'p1';
  const profileDir = path.isAbsolute(profileName) ? profileName : path.join(P.PROFILES, profileName);
  fs.mkdirSync(profileDir, { recursive: true });

  const exe = o.executablePath || findBrowser();
  if (!exe) throw new Error('未找到 Chrome/Edge/Chromium 可执行文件');

  let port = o.port || (9300 + Math.floor(Math.random() * 400));
  let proc = null;
  let adopted = false;

  const existing = readActivePort(profileDir);
  if (existing && await probeCdp(existing)) {
    port = existing; adopted = true;
  } else {
    // 端口占用则换
    for (let i = 0; i < 12; i++) {
      if (await portFree(port)) break;
      port += 7;
    }
    const args = [
      `--remote-debugging-port=${port}`,
      '--remote-debugging-address=127.0.0.1',
      '--remote-allow-origins=*',
      `--user-data-dir=${profileDir}`,
      '--no-first-run', '--no-default-browser-check', '--disable-sync',
      '--disable-blink-features=AutomationControlled',
      '--disable-features=Translate,MediaRouter,ChromeWhatsNewUI,InterestFeedContentSuggestions',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--no-pings', '--metrics-recording-only',
      '--lang=zh-CN',
      `--window-size=${o.width || 1440},${o.height || 960}`,
      '--window-position=80,60',
    ];
    if (o.headless) args.push('--headless=new', '--disable-gpu');
    if (o.extraArgs) args.push(...o.extraArgs);
    if (o.proxy) args.push(`--proxy-server=${o.proxy}`);
    args.push(o.startUrl || 'about:blank');

    proc = spawn(exe, args, { stdio: 'ignore', windowsHide: false, detached: false });
    proc.on('exit', () => {});
    const ver = await waitCdp(port, o.timeoutMs || 25000);
    if (!ver) {
      try { proc.kill(); } catch (e) {}
      throw new Error(`CDP 端口 ${port} 未就绪（profile=${profileDir}）`);
    }
  }

  const { chromium } = requireApp('playwright-core');
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: o.cdpTimeout || 25000 });
  let ctx = browser.contexts()[0];
  if (!ctx) ctx = await browser.newContext();

  // 指纹补丁：只注入一次
  try {
    if (!ctx.__wkInitInjected) {
      await ctx.addInitScript({ content: buildInitScript(profileName) });
      ctx.__wkInitInjected = true;
    }
  } catch (e) {}

  const holder = {
    browser, ctx, port, proc, profileDir, adopted, exe,
    async page(preferred) {
      try { if (preferred && !preferred.isClosed()) return preferred; } catch (e) {}
      const pages = ctx.pages().filter(p => { try { return !p.isClosed(); } catch (e) { return false; } });
      if (pages.length) return pages[0];
      return await ctx.newPage();
    },
    async cookies() { try { return await ctx.cookies(); } catch (e) { return []; } },
    async close() {
      try { await browser.close(); } catch (e) {}
      try { if (proc && !proc.killed) proc.kill(); } catch (e) {}
      await sleep(400);
    },
  };
  return holder;
}

/** 在页面上下文里带 cookie 调抖音接口（免 a_bogus 的读接口） */
async function pageFetch(page, url, init) {
  return await page.evaluate(async ({ u, opt }) => {
    try {
      const r = await fetch(u, Object.assign({ credentials: 'include', headers: { Accept: 'application/json' } }, opt || {}));
      const text = await r.text();
      let json = null;
      try { json = JSON.parse(text); } catch (e) {}
      return { status: r.status, ok: r.ok, len: text.length, json, text: json ? null : text.slice(0, 400) };
    } catch (e) {
      return { status: 0, ok: false, error: String(e && e.message || e) };
    }
  }, { u: url, opt: init || null });
}

module.exports = {
  findBrowser, launch, probeCdp, waitCdp, readActivePort, portFree, pageFetch, sleep,
  isProcessAliveWithProfile,
};
