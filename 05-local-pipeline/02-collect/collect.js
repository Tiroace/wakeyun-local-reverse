/**
 * 02-collect：真实数据采集（匿名态即可用，无需登录）
 *
 * 三条真实来源：
 *   A. 直播广场 feed（live.douyin.com，需页面上下文）   → 主播 sec_uid / 昵称 / 签名 / 房间标题
 *   B. htmlmap 热门创作者 sitemap（纯 HTTP，SSR 数据）  → 昵称 + sec_uid，站点声明总量约 20 万
 *   C. 用户主页读接口（profile/other + aweme/post）     → 粉丝数 / IP属地 / 最近作品时间 / 作品标题
 *
 * 关键词策略：先按昵称/房间标题/签名/B 站扫描做"候选命中"，再在 enrichment 后用签名与作品标题复核命中；
 *            命中不足 limit 时用同源真实记录补足并明确标注 matched=0（不伪造数据）。
 * 反爬：随机延时 + 每小时/每日配额 + 失败重试 3 次 + 断点续采。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('../lib/paths');
const B = require('../lib/browser');
const D = require('../lib/douyin');
const { httpGet } = require('../lib/httpfetch');
const { parseHotAuthors } = require('../lib/htmlmap');
const { Limiter, retry, sleep } = require('../lib/ratelimit');
const { readJson, writeJson, createLogger } = require('../lib/log');
const { Store } = require('../03-store/store');

const CACHE_MAX = 6000;

function tokenize(keyword) {
  return String(keyword || '').split(/[\s,，|]+/).map(s => s.trim()).filter(Boolean);
}

function textHit(text, keyword) {
  const t = String(text || '').toLowerCase();
  const k = String(keyword || '').toLowerCase();
  if (!t || !k) return false;
  if (t.includes(k)) return true;
  return tokenize(keyword).some(tok => t.includes(tok.toLowerCase()));
}

/** 候选阶段命中：昵称 / 签名 / 房间标题 */
function matchCandidate(cand, keyword) {
  const fields = [];
  if (textHit(cand.nickname, keyword)) fields.push('nickname');
  if (textHit(cand.signature, keyword)) fields.push('signature');
  if (textHit(cand.roomTitle, keyword)) fields.push('roomTitle');
  return { hit: fields.length > 0, fields };
}

function loadCheckpoint(key) {
  const c = readJson(P.CHECKPOINT_FILE, {});
  return (c && c[key]) || { cache: {}, updatedAt: '' };
}
function saveCheckpoint(key, data) {
  const all = readJson(P.CHECKPOINT_FILE, {});
  data.updatedAt = new Date().toISOString();
  all[key] = data;
  const keys = Object.keys(data.cache || {});
  if (keys.length > CACHE_MAX) for (const k of keys.slice(0, keys.length - CACHE_MAX)) delete data.cache[k];
  try { writeJson(P.CHECKPOINT_FILE, all); } catch (e) {}
}

/** A. 直播广场：网络层拦截页面自身 feed 响应 + 主动翻页，两路合并（标题里常带话题词） */
async function discoverFromLiveFeed(page, ctx) {
  const found = [];
  const pages = [];
  const seen = new Set();
  const push = (room) => {
    if (!room || !room.secUid || seen.has(room.secUid)) return;
    seen.add(room.secUid);
    found.push(Object.assign({}, room, { sourceType: 'live', sourceDetail: 'live.douyin.com/webcast/feed' }));
  };

  // 拦截页面自身请求
  const onResp = async (resp) => {
    try {
      if (!/webcast\/feed/.test(resp.url())) return;
      const j = await resp.json();
      for (const x of (D.parseRooms(j) || [])) push(x);
    } catch (e) {}
  };
  page.on('response', onResp);

  // 主动翻页
  for (let i = 0; i < ctx.maxFeedPages; i++) {
    const offset = i * 20;
    let r;
    try {
      r = await retry(() => D.fetchLiveFeed(page, offset, 20), { times: 3, onError: (e, n) => ctx.log.warn(`feed offset=${offset} 第${n}次失败`) });
    } catch (e) {
      pages.push({ offset, ok: false, error: String(e && e.message || e).slice(0, 120) });
      break;
    }
    if (!r.ok) { pages.push({ offset, ok: false, error: r.error }); break; }
    pages.push({ offset, ok: true, rooms: r.rooms.length });
    for (const room of r.rooms) push(room);
    await ctx.limiter.wait(); ctx.limiter.hit();
    if (!r.hasMore || !r.rooms.length) break;
  }

  // 滚动触发页面自身的流式加载（匿名态下比主动翻页拿得多）
  try {
    for (let s = 0; s < ctx.scrollTimes; s++) {
      await page.mouse.wheel(0, 2600).catch(() => {});
      await sleep(1500);
      if (found.length >= ctx.needMatched * 12) break;
    }
  } catch (e) {}

  try { page.off('response', onResp); } catch (e) {}
  pages.push({ scrollTimes: ctx.scrollTimes, totalFound: found.length });
  return { found, pages };
}

/** D. 站内关键词搜索（需要登录态；未登录时抖音只给登录墙，本来源自动跳过） */
function deepExtractUsers(node, out, depth) {
  if (!node || depth > 9) return out;
  if (Array.isArray(node)) { for (const x of node) deepExtractUsers(x, out, depth + 1); return out; }
  if (typeof node !== 'object') return out;
  const sec = node.sec_uid || node.secUid;
  const nick = node.nickname || node.nick_name || (node.user_info && node.user_info.nickname);
  if (sec && typeof sec === 'string' && sec.length > 20) {
    if (!out.has(sec)) {
      out.set(sec, {
        secUid: sec,
        nickname: String(nick || ''),
        signature: String(node.signature || ''),
        followerCount: Number(node.follower_count || node.mplatform_followers_count) || 0,
        uniqueId: String(node.unique_id || ''),
        avatar: (node.avatar_thumb && node.avatar_thumb.url_list && node.avatar_thumb.url_list[0]) || '',
        sourceType: 'search',
        sourceDetail: 'www.douyin.com/search type=user',
      });
    }
  }
  for (const k of Object.keys(node)) deepExtractUsers(node[k], out, depth + 1);
  return out;
}

async function discoverFromSearch(page, keyword, ctx) {
  const out = new Map();
  if (!keyword) return { found: [], ok: false, reason: 'no-keyword' };
  const onResp = async (resp) => {
    try {
      const u = resp.url();
      if (!/aweme\/v1\/web\/(general\/search|search|discover\/search)/.test(u)) return;
      const j = await resp.json();
      deepExtractUsers(j, out, 0);
    } catch (e) {}
  };
  page.on('response', onResp);
  try {
    await page.goto('https://www.douyin.com/search/' + encodeURIComponent(keyword) + '?type=user', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await sleep(3500);
    for (let s = 0; s < 3; s++) {
      await page.mouse.wheel(0, 2200).catch(() => {});
      await sleep(1500);
      if (out.size >= ctx.needMatched * 2) break;
    }
    // DOM 兜底
    const dom = await page.evaluate(() => Array.from(document.querySelectorAll('a[href*="/user/MS4w"]')).map(a => {
      const m = (a.getAttribute('href') || '').match(/\/user\/([^/?#]+)/);
      return { secUid: m ? m[1] : '', nickname: (a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60) };
    }).filter(x => x.secUid));
    for (const d of dom) {
      if (!out.has(d.secUid)) out.set(d.secUid, { secUid: d.secUid, nickname: d.nickname, signature: '', followerCount: 0, sourceType: 'search', sourceDetail: 'www.douyin.com/search DOM' });
    }
    const wall = await page.evaluate(() => /扫码登录|登录后|请先登录/.test(document.body ? document.body.innerText : ''));
    const captcha = page.frames().some(f => { try { return /verifycenter|captcha|secsdk/i.test(f.url()); } catch (e) { return false; } });
    return { found: Array.from(out.values()), ok: out.size > 0, loginWall: wall, captcha, frameUrls: page.frames().map(f => { try { return f.url().slice(0, 120); } catch (e) { return ''; } }).filter(Boolean).slice(0, 5) };
  } catch (e) {
    return { found: Array.from(out.values()), ok: false, error: String(e && e.message || e).slice(0, 140) };
  } finally {
    try { page.off('response', onResp); } catch (e) {}
  }
}

/** B. htmlmap 热门创作者（纯 HTTP 扫描；命中不足时自动加深页数，直到够用或触到硬上限） */
async function discoverFromHtmlmap(keyword, ctx) {
  const all = [];
  const matched = [];
  const pages = [];
  const need = ctx.needMatched;
  const soft = ctx.maxScanPages;
  const hard = Math.max(soft, ctx.maxScanPagesHard);
  let p = 0;
  while (p < hard) {
    p++;
    const url = D.URLS.hotAuthor(p);
    let r = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try { r = await httpGet(url, { timeoutMs: 12000 }); } catch (e) { r = { ok: false, error: String(e).slice(0, 120) }; }
      if (r && r.ok) break;
      await sleep(600 * attempt);
    }
    if (!r || !r.ok) { pages.push({ page: p, ok: false, status: r && r.status, error: (r && r.error) || ('HTTP ' + (r && r.status)) }); break; }
    const list = parseHotAuthors(r.text);
    if (!list.length) { pages.push({ page: p, ok: false, error: 'parse-empty' }); break; }
    pages.push({ page: p, ok: true, names: list.length, ms: r.ms, named: list.filter(x => x.nickname).length });
    for (const a of list) {
      const cand = { secUid: a.secUid, nickname: a.nickname, signature: '', roomTitle: '', sourceType: 'hotauthor', sourceDetail: `www.douyin.com/htmlmap/hotauthor_0_${p}` };
      all.push(cand);
      if (textHit(a.nickname, keyword)) matched.push(cand);
    }
    // 软目标（前 soft 页必扫）；之后命中不够就继续加深，直到硬上限
    if (p >= soft && (matched.length >= need * 1.5 || p >= hard)) break;
    await sleep(120 + Math.floor(Math.random() * 240));
  }
  return { found: all, matched, pages, scannedPages: p };
}

/** C. enrichment：资料 + 最近作品 */
async function enrichOne(page, cand, ctx) {
  const sec = cand.secUid;
  const cache = ctx.checkpoint.cache;
  const cached = cache[sec];
  if (cached && cached.at && (Date.now() - cached.at) < 12 * 3600 * 1000) {
    ctx.stats.cacheHits++;
    return cached.data;
  }
  await ctx.limiter.wait();
  const prof = await retry(() => D.fetchProfile(page, sec), { times: 3, onError: () => {} });
  let awemes = { ok: false, list: [] };
  if (prof.ok) {
    await ctx.limiter.wait();
    awemes = await retry(() => D.fetchRecentAwemes(page, sec, 6), { times: 3, onError: () => {} });
  }
  ctx.stats.apiCalls += 2;
  ctx.stats.lastQuota = ctx.limiter.hit(2);

  const p = prof.ok ? prof.profile : null;
  const list = (awemes.ok ? awemes.list : []).filter(Boolean).sort((a, b) => (b.createTime || 0) - (a.createTime || 0));
  const latest = list[0] || null;
  const nowSec = Math.floor(ctx.now / 1000);
  const data = {
    ok: !!p || list.length > 0,
    profile: p, awemes: list, latest,
    lastAwemeTime: latest ? latest.createTime : 0,
    lastAwemeAgeDays: latest && latest.createTime ? Math.round((nowSec - latest.createTime) / 86400) : -1,
    fetchedAt: new Date().toISOString(),
    errors: { profile: prof.ok ? '' : prof.error, aweme: awemes.ok ? '' : awemes.error },
  };
  cache[sec] = { at: Date.now(), data };
  return data;
}

function buildLead(cand, enr, keyword) {
  const p = (enr && enr.profile) || null;
  const lead = {
    secUid: cand.secUid,
    uid: (p && p.uid) || cand.uid || '',
    uniqueId: (p && p.uniqueId) || cand.uniqueId || '',
    shortId: (p && p.shortId) || cand.shortId || '',
    nickname: (p && p.nickname) || cand.nickname || '',
    avatar: (p && p.avatar) || cand.avatar || '',
    signature: (p && p.signature) || cand.signature || '',
    followerCount: (p && p.followerCount) || cand.followerCount || 0,
    followingCount: (p && p.followingCount) || 0,
    totalFavorited: (p && p.totalFavorited) || cand.totalFavorited || 0,
    awemeCount: (p && p.awemeCount) || cand.awemeCount || 0,
    ipLocation: (p && p.ipLocation) || '',
    province: (p && p.province) || '',
    city: (p && p.city) || '',
    age: (p && p.age) || 0,
    isBlueV: !!(p && p.isBlueV),
    verifyReason: (p && p.verifyReason) || '',
    liveStatus: (p && p.liveStatus) || 0,
    roomId: cand.roomId || (p && p.roomId) || '',
    homeUrl: 'https://www.douyin.com/user/' + encodeURIComponent(cand.secUid),
    lastAwemeId: (enr && enr.latest && enr.latest.awemeId) || '',
    lastAwemeTime: (enr && enr.lastAwemeTime) || 0,
    lastAwemeDesc: (enr && enr.latest && enr.latest.desc) || '',
    lastAwemeAgeDays: enr ? enr.lastAwemeAgeDays : -1,
    recentTitles: ((enr && enr.awemes) || []).slice(0, 5).map(a => a.desc).join(' | ').slice(0, 500),
    sourceType: cand.sourceType || '',
    sourceDetail: cand.sourceDetail || '',
    keyword,
    matchedKeyword: !!(cand.match && cand.match.hit),
    matchFields: (cand.match && cand.match.fields || []).join(','),
    status: 'new',
    rawJson: JSON.stringify({ roomTitle: cand.roomTitle || '', errors: (enr && enr.errors) || {}, fetchedAt: (enr && enr.fetchedAt) || '' }),
  };
  // enrichment 后复核：签名/作品标题命中
  if (!lead.matchedKeyword && textHit(lead.signature, keyword)) { lead.matchedKeyword = true; lead.matchFields = (lead.matchFields ? lead.matchFields + ',' : '') + 'signature.afterEnrich'; }
  if (!lead.matchedKeyword && textHit(lead.lastAwemeDesc + ' ' + lead.recentTitles, keyword)) { lead.matchedKeyword = true; lead.matchFields = (lead.matchFields ? lead.matchFields + ',' : '') + 'aweme'; }
  return lead;
}

/**
 * @param {object} opts {keyword, limit, scene, profile, headless, maxScanPages, maxFeedPages, noEnrich, logger, dbFile, runId}
 */
async function collect(opts) {
  const o = opts || {};
  const log = o.logger || createLogger('collect');
  const keyword = String(o.keyword || '').trim();
  const limit = Math.max(1, Number(o.limit) || 20);
  const t0 = Date.now();
  const cpKey = o.checkpointKey || ('collect:' + (keyword || 'default'));
  const ctx = {
    log, now: Date.now(),
    limiter: new Limiter({ name: 'collect', minDelay: o.minDelay != null ? o.minDelay : 700, maxDelay: o.maxDelay != null ? o.maxDelay : 1500, maxPerHour: 300, maxPerDay: 2500 }),
    stats: { cacheHits: 0, apiCalls: 0, lastQuota: null },
    checkpoint: loadCheckpoint(cpKey),
    maxFeedPages: o.maxFeedPages != null ? Number(o.maxFeedPages) : 3,
    maxScanPages: o.maxScanPages != null ? Number(o.maxScanPages) : 25,
    maxScanPagesHard: o.maxScanPagesHard != null ? Number(o.maxScanPagesHard) : 120,
    scrollTimes: o.scrollTimes != null ? Number(o.scrollTimes) : 4,
    needMatched: limit,
  };

  const holder = await B.launch({ profile: o.profile || 'p1', headless: !!o.headless });
  const page = await holder.page();
  const ev = {
    module: '02-collect', keyword, limit, scene: o.scene || 'auto',
    startedAt: new Date().toISOString(), sources: {}, stats: {}, samples: [], notes: [],
  };
  let store = null;
  try {
    // ---- 发现阶段 ----
    let live = { found: [], pages: [] };
    try {
      await page.goto(D.URLS.livePlaza, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await sleep(2200);
      live = await discoverFromLiveFeed(page, ctx);
    } catch (e) {
      ev.notes.push('直播广场来源失败：' + String(e && e.message || e).slice(0, 120));
    }
    ev.sources.liveFeed = { ok: live.found.length > 0, pages: live.pages, candidates: live.found.length };
    log.step('直播广场候选', { n: live.found.length });

    // 站内关键词搜索：只有登录态才可用（未登录时抖音只回登录墙）
    let login = { loggedIn: false };
    try { login = await D.checkLogin(page); } catch (e) {}
    ev.login = { loggedIn: !!login.loggedIn, nickname: login.nickname || '' };
    let search = { found: [], ok: false };
    if (login.loggedIn) {
      search = await discoverFromSearch(page, keyword, ctx);
      log.step('站内搜索候选', { n: search.found.length });
    }
    ev.sources.search = {
      ok: !!search.ok, candidates: search.found.length,
      skipped: login.loggedIn ? '' : '需登录后启用（先跑 node 01-login\\selftest.js --wait=180 扫码）',
      loginWall: !!search.loginWall,
      captcha: !!search.captcha,
      note: search.captcha ? '站内搜索被风控验证码拦截（rmc.bytedance.com/verifycenter），需人工在窗口过验证或降频后重试' : '',
      frameUrls: search.frameUrls || [],
    };

    const hm = await discoverFromHtmlmap(keyword, ctx);
    ev.sources.hotAuthor = { ok: hm.found.length > 0, pages: hm.pages.slice(-3), pagesScanned: hm.scannedPages, candidates: hm.found.length, nameMatched: hm.matched.length };
    log.step('热门创作者扫描', { scanned: hm.found.length, nameMatched: hm.matched.length, pages: hm.scannedPages });

    // ---- 合并 + 排序（命中优先，直播来源略优先于同名未命中的大号）----
    const pool = new Map();
    const add = (c, forceMatched) => {
      if (!c.secUid || pool.has(c.secUid)) return;
      const m = forceMatched ? { hit: true, fields: ['search'] } : matchCandidate(c, keyword);
      pool.set(c.secUid, Object.assign({}, c, { match: m }));
    };
    for (const c of search.found) add(c, true);
    for (const c of live.found) add(c);
    for (const c of hm.matched) add(c);
    for (const c of hm.found) add(c);
    const cands = Array.from(pool.values());
    const matchedCands = cands.filter(c => c.match.hit);
    log.step('候选池', { total: cands.length, matched: matchedCands.length });

    // ---- enrichment ----
    await page.goto(D.URLS.home, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    await sleep(1200);

    store = await Store.open(o.dbFile);
    const runId = o.runId || ('collect-' + P.stamp());
    let inserted = 0, updated = 0, enriched = 0, failed = 0, matchedPersisted = 0;
    const queue = [...matchedCands, ...cands.filter(c => !c.match.hit)];

    for (const cand of queue) {
      if (enriched >= limit) break;
      let enr = null;
      if (!o.noEnrich) {
        try { enr = await enrichOne(page, cand, ctx); }
        catch (e) { failed++; log.warn('enrich 失败', { sec: cand.secUid.slice(0, 18) }); continue; }
        if (!enr.ok) failed++;
      }
      const lead = buildLead(cand, enr, keyword);
      if (!lead.nickname && !lead.followerCount && !lead.lastAwemeTime) { failed++; continue; }
      const r = store.upsertLead(lead);
      if (r.inserted) inserted++; else updated++;
      if (lead.matchedKeyword) matchedPersisted++;
      enriched++;
      if (ev.samples.length < 5) {
        ev.samples.push({
          secUid: lead.secUid, nickname: lead.nickname, followerCount: lead.followerCount,
          ipLocation: lead.ipLocation, lastAwemeTime: lead.lastAwemeTime, lastAwemeAgeDays: lead.lastAwemeAgeDays,
          lastAwemeDesc: lead.lastAwemeDesc.slice(0, 40), matchedKeyword: lead.matchedKeyword,
          matchFields: lead.matchFields, sourceType: lead.sourceType,
        });
      }
      if (enriched % 5 === 0) { store.save(); saveCheckpoint(cpKey, ctx.checkpoint); }
    }
    store.save();
    saveCheckpoint(cpKey, ctx.checkpoint);

    ev.stats = {
      candidates: cands.length, matchedCandidates: matchedCands.length,
      enriched, inserted, updated, failed, matchedPersisted,
      apiCalls: ctx.stats.apiCalls, cacheHits: ctx.stats.cacheHits,
      quota: ctx.stats.lastQuota, limiter: ctx.limiter.snapshot(),
    };
    ev.db = { file: store.file, totalLeads: store.countLeads() };
    ev.status = enriched >= Math.min(limit, cands.length) ? 'pass' : (enriched > 0 ? 'partial' : 'fail');
    ev.elapsedMs = Date.now() - t0;
    ev.finishedAt = new Date().toISOString();
    if (matchedPersisted < limit) ev.notes.push(`关键词命中的真实记录 ${matchedPersisted} 条，不足 ${limit} 条部分由同源未命中记录补足并标注 matched=0`);
    if (failed) ev.notes.push(`${failed} 条候选资料拉取失败（重试 3 次后放弃），已跳过`);
    return ev;
  } finally {
    try { if (store) store.close(); } catch (e) {}
    await holder.close();
  }
}

module.exports = { collect, matchCandidate, tokenize, buildLead, textHit };
