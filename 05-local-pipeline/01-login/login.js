/**
 * 01-login：独立 profile 起 CDP 浏览器 → 打开抖音 → 判定登录态 → 输出证据。
 * 不代扫、不代登：没有登录态就输出"等待扫码"与手动步骤，进程正常退出。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('../lib/paths');
const B = require('../lib/browser');
const D = require('../lib/douyin');
const { createLogger, writeJson } = require('../lib/log');

const PROFILE = 'p1';

async function openSession(opts) {
  const o = opts || {};
  const log = o.logger || createLogger('login', { echo: o.echo !== false });
  const holder = await B.launch({
    profile: o.profile || PROFILE,
    headless: !!o.headless,
    width: 1440, height: 960,
    startUrl: 'about:blank',
  });
  const page = await holder.page();
  log.step('CDP 就绪', { port: holder.port, profileDir: holder.profileDir, adopted: holder.adopted, exe: holder.exe });
  return { holder, page, log };
}

/** 触发登录入口（扫码弹窗），只在未登录时调用 */
async function openLoginEntry(page, log) {
  const tries = [];
  try {
    await page.goto(D.URLS.home, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await B.sleep(2500);
    const clicked = await page.evaluate(() => {
      const nodes = Array.from(document.querySelectorAll('button, span, div, a'));
      const hit = nodes.find(n => (n.innerText || '').trim() === '登录' && n.getBoundingClientRect().width > 0);
      if (hit) { hit.click(); return true; }
      return false;
    }).catch(() => false);
    tries.push({ step: 'click-login', ok: !!clicked });
    if (!clicked) {
      await page.goto('https://www.douyin.com/user/self?from_nav=1', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      tries.push({ step: 'goto-user-self', ok: true });
    }
    await B.sleep(2500);
  } catch (e) {
    tries.push({ step: 'open-login-entry', error: String(e && e.message || e).slice(0, 160) });
  }
  try {
    const shot = path.join(P.EVIDENCE, '01-login-qr.png');
    await page.screenshot({ path: shot, fullPage: false });
    tries.push({ step: 'screenshot', file: shot });
  } catch (e) {}
  if (log) log.step('登录入口已打开', tries);
  return tries;
}

const MANUAL_STEPS = [
  '1) 保持弹出的 Chromium 窗口在前台（profile: profiles/p1）',
  '2) 在页面右上角点「登录」→ 选择「扫码登录」，用手机抖音 App 扫窗口里的二维码',
  '3) 扫码确认后不要关窗口，等本进程打印「登录态有效」即完成',
  '4) 若窗口已被关掉，重跑：node 01-login\\selftest.js --wait=180',
  '注意：全程由你本人在窗口里操作，本工具不读取、不存储你的账号口令。',
];

/**
 * 主流程：判定登录态；未登录且给 waitSec 时轮询等待扫码。
 */
async function runLoginCheck(opts) {
  const o = opts || {};
  const waitSec = Number(o.waitSec || 0);
  const log = o.logger || createLogger('login');
  const { holder, page } = await openSession({ headless: o.headless, profile: o.profile, logger: log });
  const t0 = Date.now();
  const ev = {
    module: '01-login',
    profile: o.profile || PROFILE,
    profileDir: holder.profileDir,
    cdpPort: holder.port,
    chrome: holder.exe,
    headless: !!o.headless,
    startedAt: new Date().toISOString(),
    status: 'unknown',
    manualSteps: MANUAL_STEPS,
  };
  try {
    await page.goto(D.URLS.home, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await B.sleep(2000);
    let state = await D.checkLogin(page);
    ev.firstCheck = state;

    if (!state.loggedIn && waitSec > 0) {
      await openLoginEntry(page, log);
      const deadline = Date.now() + waitSec * 1000;
      let i = 0;
      while (Date.now() < deadline) {
        await B.sleep(5000);
        i++;
        state = await D.checkLogin(page);
        log.step(`等待扫码 第${i}次检测`, { loggedIn: state.loggedIn, nickname: state.nickname || '' });
        if (state.loggedIn) break;
      }
      ev.waitedSec = Math.round((Date.now() - t0) / 1000);
    } else if (!state.loggedIn) {
      await openLoginEntry(page, log);
      state = await D.checkLogin(page);
    }

    ev.loggedIn = !!state.loggedIn;
    ev.nickname = state.nickname || '';
    ev.uid = state.uid || '';
    ev.followerCount = state.followerCount || 0;
    ev.cookieCount = state.cookieCount || 0;
    ev.cookieNames = state.cookieNames || [];
    ev.signals = state.signals || {};
    ev.status = state.loggedIn ? 'logged_in' : 'waiting_scan';
    ev.checkedAt = new Date().toISOString();
    ev.elapsedMs = Date.now() - t0;

    if (!state.loggedIn) {
      ev.nextActions = MANUAL_STEPS;
      ev.note = '未检测到登录态：功能 02/06 需要登录后才可执行，03/04/05 与 run.js 的采集降级路径不受影响。';
    }
    try {
      const shot = path.join(P.EVIDENCE, '01-login.png');
      await page.screenshot({ path: shot, fullPage: false });
      ev.screenshot = shot;
    } catch (e) {}
    return ev;
  } finally {
    await holder.close();
  }
}

module.exports = { runLoginCheck, openSession, openLoginEntry, MANUAL_STEPS, PROFILE };
