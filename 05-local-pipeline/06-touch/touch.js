/**
 * 06-touch：真实点击进入私信面板 + 填入话术 + 停在发送前（默认 dry-run）。
 *
 * 安全边界（代码级默认值）：
 *   - dryRun 默认 true：只点击进入面板、只填字、不点发送；
 *   - live 模式必须同时给 --target=<sec_uid> 与 --i-understand，且只对这一个账号执行；
 *   - 已触达去重、每小时/每日上限、随机间隔、失败退避全部生效。
 */
'use strict';
const path = require('path');
const P = require('../lib/paths');
const B = require('../lib/browser');
const D = require('../lib/douyin');
const { Limiter, sleep } = require('../lib/ratelimit');
const { createLogger } = require('../lib/log');
const { requireAppSrc } = require('../lib/nm');
const { Store } = require('../03-store/store');

const pageCollect = requireAppSrc('page-collect.js');

const DM_ENTRY_SELECTORS = [
  '[data-e2e="user-dm-btn"]',
  '[data-e2e="user-detail-dm"]',
  'button:has-text("私信")',
  'div[role="button"]:has-text("私信")',
  'span:has-text("私信")',
];

const EDITOR_SELECTORS = ['div[contenteditable="true"]', 'textarea[placeholder]', '[role="textbox"]'];

async function findDmEntry(page) {
  for (const sel of DM_ENTRY_SELECTORS) {
    try {
      const loc = page.locator(sel).first();
      if (await loc.count() && await loc.isVisible().catch(() => false)) return { sel, loc };
    } catch (e) {}
  }
  try {
    const loc = page.getByText('私信', { exact: true }).first();
    if (await loc.count()) return { sel: 'text=私信', loc };
  } catch (e) {}
  return null;
}

async function findEditor(page) {
  // 主框架 + 所有子框架（私信面板可能挂在 iframe 里）
  const scopes = [];
  try { scopes.push(page); } catch (e) {}
  try { for (const f of page.frames()) if (f !== page.mainFrame()) scopes.push(f); } catch (e) {}
  for (const scope of scopes) {
    for (const sel of EDITOR_SELECTORS) {
      try {
        const loc = scope.locator(sel).first();
        if (await loc.count() && await loc.isVisible().catch(() => false)) return { sel, loc, inFrame: scope !== page };
      } catch (e) {}
    }
  }
  return null;
}

/** 轮询等待输入框出现（面板挂载有延迟） */
async function waitEditor(page, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 9000);
  while (Date.now() < deadline) {
    const ed = await findEditor(page);
    if (ed) return ed;
    await sleep(900);
  }
  return null;
}

/** 复用原程序 L2 的 editorCollectScript 做页面内输入框探测 */
async function probeEditorInPage(page) {
  if (!pageCollect || typeof pageCollect.editorCollectScript !== 'function') return null;
  try {
    const r = await page.evaluate(pageCollect.editorCollectScript());
    const visible = (r.items || []).filter(x => !x.hidden && x.w > 0 && x.h > 0);
    return { total: (r.items || []).length, visible: visible.length, sample: visible.slice(0, 3) };
  } catch (e) { return { error: String(e && e.message || e).slice(0, 120) }; }
}

async function loginWallPresent(page) {
  try {
    return await page.evaluate(() => {
      const txt = document.body ? document.body.innerText : '';
      if (/扫码登录|登录后可|请先登录|手机号登录|验证码登录/.test(txt)) return true;
      const sel = ['[class*="login-modal"]', '[class*="login_panel"]', '[class*="loginPanel"]', 'img[src*="qrcode"]', 'canvas[class*="qr"]'];
      for (const s of sel) { const el = document.querySelector(s); if (el && el.getBoundingClientRect().width > 40) return true; }
      return false;
    });
  } catch (e) { return false; }
}

async function bodySnippet(page) {
  try {
    const t = await page.evaluate(() => (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').slice(0, 300));
    return t || '';
  } catch (e) { return ''; }
}

/** 页面内直接派发点击（应对被浮层遮挡、locator 判定不可点击的情况） */
async function jsClickByText(page, texts) {
  try {
    return await page.evaluate((want) => {
      const nodes = Array.from(document.querySelectorAll('button, div[role="button"], span, a'));
      for (const el of nodes) {
        const t = (el.innerText || el.textContent || '').trim();
        if (!want.includes(t)) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
        el.click();
        return t;
      }
      return '';
    }, texts);
  } catch (e) { return ''; }
}

/**
 * 对单个线索执行一次触达（默认停在发送前）
 */
async function touchOne(page, lead, script, opts) {
  const o = opts || {};
  const sec = lead.sec_uid;
  const res = {
    secUid: sec, nickname: lead.nickname || '', scene: o.scene || 'dm',
    mode: o.live ? 'live' : 'dry-run', status: 'unknown', screenshot: '', typed: '', error: '',
    steps: [],
  };
  const url = 'https://www.douyin.com/user/' + encodeURIComponent(sec);
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await sleep(2500);
    res.steps.push({ step: 'goto-user-page', url, title: await page.title() });

    if (await loginWallPresent(page)) {
      const shot = path.join(P.EVIDENCE, `06-touch-loginwall-${sec.slice(-8)}.png`);
      await page.screenshot({ path: shot }).catch(() => {});
      Object.assign(res, { status: 'blocked_by_login', screenshot: shot, error: '页面处于登录墙：先跑 01-login 扫码登录' });
      return res;
    }

    // 1) 点击「私信」
    const entry = await findDmEntry(page);
    if (!entry) {
      const shot = path.join(P.EVIDENCE, `06-touch-noentry-${sec.slice(-8)}.png`);
      await page.screenshot({ path: shot }).catch(() => {});
      Object.assign(res, { status: 'no_dm_entry', screenshot: shot, error: '页面上没找到私信入口（未登录/需关注/隐私设置）' });
      return res;
    }
    const pagesBefore = new Set(page.context().pages());
    let clickWarn = '';
    try {
      await entry.loc.click({ timeout: 4000 });
    } catch (e) {
      clickWarn = String(e && e.message || e).slice(0, 160);
      // locator 判不可点击（浮层/定位问题）→ 页面内派发 click
      const done = await jsClickByText(page, ['私信', '发私信']);
      if (done) clickWarn += ' | jsClick=' + done;
    }
    await sleep(3000);

    // 私信面板常在新窗口打开，切到新页面
    const newPages = page.context().pages().filter(p => !pagesBefore.has(p) && !p.isClosed());
    const work = newPages[0] || page;
    res.steps.push({ step: 'click-dm', selector: entry.sel, newPage: newPages.length > 0, workUrl: (typeof work.url === 'function' ? work.url() : ''), warn: clickWarn });
    res.afterClickText = await bodySnippet(work);

    // 2) 找输入框（面板有挂载延迟 → 轮询；可能在新页面也可能在 iframe）
    let editor = await waitEditor(work, 9000);
    if (!editor && work !== page) editor = await waitEditor(page, 4000);
    if (!editor) {
      // 再点一次（部分账号首次点击只展开悬浮层）
      const again = await jsClickByText(work, ['私信', '发私信']);
      if (again) { await sleep(2500); editor = await waitEditor(work, 6000); }
    }
    const probe = await probeEditorInPage(work);
    res.steps.push({ step: 'probe-editor', sel: editor ? editor.sel : null, inFrame: editor ? editor.inFrame : null, probe });
    if (!editor) {
      const wall = await loginWallPresent(work) || await loginWallPresent(page);
      const shot = path.join(P.EVIDENCE, `06-touch-noeditor-${sec.slice(-8)}.png`);
      await work.screenshot({ path: shot }).catch(() => {});
      Object.assign(res, {
        status: wall ? 'blocked_by_login' : 'no_editor', screenshot: shot,
        error: wall ? '点击私信后弹登录框（未登录）' : '点击私信后没有出现输入框',
      });
      return res;
    }

    // 3) 填字（不发送）
    const text = String(script || '').slice(0, 500);
    let filled = false;
    try { await editor.loc.click({ timeout: 5000 }); } catch (e) {}
    try { await editor.loc.fill(text, { timeout: 5000 }); filled = true; }
    catch (e) {
      try { await editor.loc.click(); await work.keyboard.insertText(text); filled = true; }
      catch (e2) { try { await work.keyboard.type(text, { delay: 25 }); filled = true; } catch (e3) {} }
    }
    await sleep(900);
    const readback = await work.evaluate(() => {
      const els = Array.from(document.querySelectorAll('div[contenteditable="true"], textarea, [role="textbox"]'));
      const el = els.find(x => (x.innerText || x.value || '').trim().length > 0) || els[0];
      return el ? String(el.innerText || el.value || '').slice(0, 200) : '';
    }).catch(() => '');
    res.typed = readback;
    res.steps.push({ step: 'fill-script', filled, chars: text.length, readbackChars: readback.length });

    // 4) 截图留证
    const shot = path.join(P.EVIDENCE, `06-touch-${o.live ? 'live' : 'dryrun'}-${sec.slice(-8)}.png`);
    await work.screenshot({ path: shot }).catch(() => {});
    res.screenshot = shot;

    if (!filled || !readback) {
      res.status = 'fill_failed';
      res.error = '没能把话术填进输入框';
      return res;
    }

    // 5) 发送（仅 live 且目标匹配）
    if (!o.live) {
      res.status = 'dry-run';
      res.steps.push({ step: 'stop-before-send', note: '已填字，未点击发送' });
      return res;
    }
    if (String(o.liveTarget || '') !== String(sec)) {
      res.status = 'skipped_not_target';
      res.error = 'live 模式只允许对 --target 指定的账号发送';
      return res;
    }
    const sendLoc = work.locator('[data-e2e="msg-send-btn"], button:has-text("发送")').first();
    if (!(await sendLoc.count())) { res.status = 'no_send_button'; res.error = '找不到发送按钮'; return res; }
    await sendLoc.click({ timeout: 8000 });
    await sleep(1800);
    const after = path.join(P.EVIDENCE, `06-touch-sent-${sec.slice(-8)}.png`);
    await work.screenshot({ path: after }).catch(() => {});
    res.screenshotAfter = after;
    res.status = 'sent';
    res.steps.push({ step: 'click-send', ok: true });
    return res;
  } catch (e) {
    res.status = 'error';
    res.error = String(e && e.message || e).slice(0, 200);
    return res;
  }
}

/**
 * 批量触达
 * @param {object} opts {targets, scripts, live, liveTarget, profile, headless, maxPerHour, maxPerDay, minDelay, maxDelay, runId, logger, skipTouched, defaultScript}
 */
async function touch(opts) {
  const o = opts || {};
  const log = o.logger || createLogger('touch');
  const limiter = new Limiter({
    name: 'touch',
    minDelay: o.minDelay != null ? o.minDelay : 5000,
    maxDelay: o.maxDelay != null ? o.maxDelay : 11000,
    maxPerHour: o.maxPerHour != null ? o.maxPerHour : 8,
    maxPerDay: o.maxPerDay != null ? o.maxPerDay : 30,
  });
  const store = await Store.open(o.dbFile);
  const ev = { module: '06-touch', mode: o.live ? 'live' : 'dry-run', startedAt: new Date().toISOString(), results: [], notes: [], limiter: limiter.snapshot() };
  const t0 = Date.now();

  let targets = (o.targets || []).slice();
  if (o.skipTouched !== false) {
    const before = targets.length;
    targets = targets.filter(t => !store.hasTouched(t.sec_uid));
    if (before !== targets.length) ev.notes.push(`去重跳过 ${before - targets.length} 条已触达线索`);
  }
  if (o.live) {
    if (!o.liveTarget) {
      ev.status = 'need_live_target';
      ev.notes.push('live 模式需 --target=<sec_uid>，本次未发送任何消息');
      store.close();
      return ev;
    }
    targets = targets.filter(t => String(t.sec_uid) === String(o.liveTarget));
    if (!targets.length) {
      ev.status = 'live_target_not_in_db';
      ev.notes.push('--target 指定账号不在线索库内（或已被去重跳过），未发送');
      store.close();
      return ev;
    }
  }

  const holder = await B.launch({ profile: o.profile || 'p1', headless: !!o.headless });
  const page = await holder.page();
  try {
    await page.goto(D.URLS.home, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await sleep(1200);

    for (const lead of targets) {
      const can = limiter.can();
      if (!can.ok) { ev.notes.push('限速中断：' + can.reason); break; }
      const d = await limiter.wait();
      const script = (o.scripts && (o.scripts[lead.sec_uid] || o.scripts[String(lead.sec_uid).trim()])) || o.defaultScript || '';
      if (!script) { ev.notes.push(`跳过 ${lead.nickname || lead.sec_uid}：没有可用话术`); continue; }

      const r = await touchOne(page, lead, script, { live: !!o.live, liveTarget: o.liveTarget, scene: o.scene });
      r.delayMs = d;
      r.limiter = limiter.hit();
      r.script = script;
      r.touchId = store.insertTouch({
        leadId: lead.id, secUid: lead.sec_uid, runId: o.runId || '', scene: o.scene || 'dm',
        channel: 'dm', script, provider: o.provider || '', status: r.status, error: r.error,
        account: o.profile || 'p1', screenshot: r.screenshot,
      });
      if (r.status === 'sent') store.setLeadStatus(lead.sec_uid, 'contacted');
      store.save();
      ev.results.push(r);
      log.step('触达完成', { nick: lead.nickname, status: r.status, mode: r.mode });
      if (r.status !== 'dry-run' && r.status !== 'sent') limiter.backoff(1); else limiter.resetBackoff();
    }
    ev.status = ev.results.some(r => r.status === 'dry-run' || r.status === 'sent') ? 'pass'
      : (ev.results.length ? 'blocked' : 'no-target');
    ev.limiter = limiter.snapshot();
    ev.elapsedMs = Date.now() - t0;
    ev.finishedAt = new Date().toISOString();
    return ev;
  } finally {
    try { store.close(); } catch (e) {}
    await holder.close();
  }
}

module.exports = { touch, touchOne, findDmEntry, findEditor, loginWallPresent, probeEditorInPage };
