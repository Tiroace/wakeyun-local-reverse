/**
 * 总控：一条命令跑通 1(登录态) → 2(采集) → 3(数据层) → 4(打分) → 5(话术) → 6(触达 dry-run)
 *   node run.js --keyword="美食" --limit=20
 *   node run.js --keyword="美食" --limit=20 --region=浙江,广东 --offer="同城门店获客"
 *   node run.js --keyword="美食" --limit=20 --template-only      # 不调模型
 *   node run.js --skip-login --skip-touch                        # 只跑数据链路
 * 产出：evidence/report.md（每步耗时/产出条数/失败原因）+ evidence/run.json
 */
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('./lib/paths');
const ENV = require('./lib/env');
const B = require('./lib/browser');
const { writeJson, writeUtf8, createLogger } = require('./lib/log');
const { runLoginCheck } = require('./01-login/login');
const { collect } = require('./02-collect/collect');
const { Store } = require('./03-store/store');
const { rankLeads } = require('./04-score/score');
const { generateForLead, crossDedupe } = require('./05-script/gen');
const { touch } = require('./06-touch/touch');

function arg(name, def) {
  const p = process.argv.find(a => a.startsWith('--' + name + '='));
  if (p) return p.slice(name.length + 3);
  return process.argv.includes('--' + name) ? true : def;
}

const KEYWORD = String(arg('keyword', '美食'));
const LIMIT = Number(arg('limit', 20)) || 20;
const REGION = String(arg('region', '')).split(',').map(s => s.trim()).filter(Boolean);
const OFFER = String(arg('offer', '同城门店获客'));
const SCENE = String(arg('scene', 'dm'));
const PROFILE = String(arg('profile', 'p1'));
const HEADLESS = !!arg('headless', false);
const SKIP_LOGIN = !!arg('skip-login', false);
const SKIP_TOUCH = !!arg('skip-touch', false);
const TEMPLATE_ONLY = !!arg('template-only', false);
const TOUCH_N = Number(arg('touch-n', 1)) || 1;
const SCAN_PAGES = Number(arg('scan-pages', 25)) || 25;

const runId = 'run-' + P.stamp();
const log = createLogger(runId);

const steps = [];
async function step(name, fn) {
  const t0 = Date.now();
  const rec = { name, startedAt: new Date().toISOString(), status: 'running' };
  steps.push(rec);
  try {
    const r = await fn();
    rec.status = 'ok'; rec.ms = Date.now() - t0; rec.detail = r;
    log.step(`[${name}] 完成 ${rec.ms}ms`);
    return r;
  } catch (e) {
    rec.status = 'fail'; rec.ms = Date.now() - t0;
    rec.error = String(e && (e.stack || e.message) || e).slice(0, 600);
    log.error(`[${name}] 失败 ${rec.ms}ms`, rec.error);
    return null;
  }
}

const KIT_MAP = [
  { kit: 'page-collect.js#DOM_ROWS_SCRIPT', use: '直播间弹幕/用户行提取', local: '直接 require 原文件复用（原样调用）', status: '已复用' },
  { kit: 'page-collect.js#LIVE_PAGE_SCRIPT', use: '直播页信息（主播/房间/是否在播）', local: 'lib/douyin.js fetchLiveFeed；该脚本作备用', status: '已复用' },
  { kit: 'page-collect.js#editorCollectScript', use: '定位私信输入框', local: '06-touch probeEditorInPage 原样调用', status: '已复用' },
  { kit: 'page-collect.js#captureHookScript', use: '页面内 fetch/XHR 抓包钩子', local: '改为 playwright page.on("response") 网络层捕获', status: '等价替代' },
  { kit: 'chrome-cdp-browser.js', use: 'CDP 起 Chromium + connectOverCDP 接管', local: 'lib/browser.js（同参数同流程重写，无 Electron/租约依赖）', status: '已重写' },
  { kit: 'dmhub-fingerprint-inject.js', use: '指纹注入（webdriver/canvas/webgl/plugins）', local: 'lib/stealth.js（按 profile 名派生确定性种子）', status: '已重写' },
  { kit: 'im-protocol.js', use: 'IM 协议/material 探测（服务端下发 kit + 授权租约）', local: 'lib/douyin.js 走官方 web 读接口，不碰私有协议', status: '未复刻（也不需要）' },
  { kit: 'im-ws-sign.js', use: 'IM WebSocket 签名（ticket PEM + 授权运行时）', local: '不接入：私信走网页 UI 真实点击', status: '未复刻' },
  { kit: 'live-barrage-parser.js#buildReflowLiveUrl', use: '直播回放/流转地址拼装', local: '可直接 require 原函数；本方案用 livePlaza 入口', status: '可复用' },
  { kit: 'live-barrage-ui.js', use: '弹幕渲染 UI（129KB）', local: '未接入（本地闭环不需要渲染 UI）', status: '未接入' },
  { kit: 'feature-ops.js', use: '写操作编排（点赞/关注/评论/私信）', local: '06-touch 只做私信，且默认 dry-run', status: '部分实现' },
  { kit: 'socks-http-bridge.js', use: 'SOCKS5(带账号)→本地 HTTP 代理桥', local: '未接入（无代理需求，需要时 require 原文件）', status: '可复用' },
  { kit: 'cn-city-geo.js', use: '省市地理库（地域/时区/坐标对齐）', local: '打分地域维度用 IP 属地；需要精确对齐可 require', status: '可复用' },
  { kit: 'user-qr.js', use: '主页/直播间二维码 + 导出 Excel', local: '03-store exportXlsx（xlsx 引擎）；二维码可后接', status: '部分实现' },
  { kit: 'lead-notify.js / lead-toast', use: '线索通知/提醒', local: '未接入（run.js 报告即通知）', status: '未接入' },
  { kit: 'user-trace.js', use: '用户轨迹追踪', local: '未接入', status: '未接入' },
];

(async () => {
  P.ensureDirs();
  const t0All = Date.now();
  const run = {
    runId, keyword: KEYWORD, limit: LIMIT, region: REGION, offer: OFFER, scene: SCENE,
    profile: PROFILE, startedAt: new Date().toISOString(),
    env: { llm: ENV.llmStatus(), node: process.version, chrome: B.findBrowser() },
    steps: [],
  };
  log.step('run 开始', { runId, keyword: KEYWORD, limit: LIMIT });

  // ---- 1. 登录态 ----
  const login = SKIP_LOGIN ? { status: 'skipped', loggedIn: false } : await step('01-login 登录态', () => runLoginCheck({ headless: HEADLESS, profile: PROFILE }));
  if (login && login.status && login.status !== 'skipped') writeJson(path.join(P.EVIDENCE, '01-login.json'), login);
  run.login = login ? { status: login.status, nickname: login.nickname || '', cookieCount: login.cookieCount || 0, loggedIn: !!login.loggedIn } : { status: 'fail' };

  // ---- 2. 采集 ----
  const collectEv = await step('02-collect 线索采集', () => collect({
    keyword: KEYWORD, limit: LIMIT, profile: PROFILE, headless: HEADLESS,
    maxScanPages: SCAN_PAGES, runId,
  }));
  if (collectEv) writeJson(path.join(P.EVIDENCE, '02-collect.json'), collectEv);

  // ---- 3. 数据层 ----
  const storeEv = await step('03-store 数据层', async () => {
    const st = await Store.open(P.DB_FILE);
    const all = st.listLeads({ limit: 500 });
    const xlsx = path.join(P.EVIDENCE, '03-store.xlsx');
    await st.exportXlsx(xlsx, all, { sheetName: '线索库' });
    const out = {
      module: '03-store', status: 'pass', db: P.DB_FILE, dbBytes: fs.statSync(P.DB_FILE).size,
      totalLeads: st.countLeads(), exported: xlsx, exportedBytes: fs.statSync(xlsx).size,
      withFollower: all.filter(r => r.follower_count > 0).length,
      withLastAwemeTime: all.filter(r => r.last_aweme_time > 0).length,
      withIpLocation: all.filter(r => r.ip_location).length,
      tables: ['leads', 'touches', 'runs'], at: new Date().toISOString(),
    };
    st.close();
    writeJson(path.join(P.EVIDENCE, '03-store.json'), out);
    return out;
  });

  // ---- 4. 打分 ----
  const scoreEv = await step('04-score 评分排序', async () => {
    const st = await Store.open(P.DB_FILE);
    const rows = st.listLeads({ limit: 500, orderBy: 'follower_count DESC, sec_uid ASC' });
    const ctx = { nowMs: Date.now(), targetRegions: REGION };
    const ranked = rankLeads(rows, ctx);
    for (const x of ranked) st.updateLeadScore(x.row.sec_uid, x.score, x.reason, x.dims);
    st.save();
    const top = ranked.slice(0, 10).map((x, i) => ({
      rank: i + 1, secUid: x.row.sec_uid, nickname: x.row.nickname, score: x.score,
      followerCount: Number(x.row.follower_count) || 0, ipLocation: x.row.ip_location || '',
      lastAwemeAgeDays: Number(x.row.last_aweme_age_days), reason: x.reason,
    }));
    const again = rankLeads(rows, ctx).map(x => x.score);
    const deterministic = JSON.stringify(again) === JSON.stringify(ranked.map(x => x.score));
    st.close();
    const out = { module: '04-score', status: deterministic ? 'pass' : 'fail', scored: ranked.length, deterministic, top10: top, at: new Date().toISOString() };
    writeJson(path.join(P.EVIDENCE, '04-score.json'), out);
    return out;
  });

  // ---- 5. 话术 ----
  const scriptEv = await step('05-script 话术生成', async () => {
    const st = await Store.open(P.DB_FILE);
    const rows = st.listLeads({ limit: 200, orderBy: 'score DESC, follower_count DESC, sec_uid ASC' });
    st.close();
    const n = Math.min(5, rows.length);
    const results = [];
    for (let i = 0; i < n; i++) {
      const r = await generateForLead(rows[i], {
        scene: SCENE, offer: OFFER, count: 3,
        providers: TEMPLATE_ONLY ? ['template'] : ['deepseek', 'ollama', 'template'],
      });
      results.push(r);
    }
    const deduped = crossDedupe(results, 0.9);
    const providers = deduped.reduce((a, x) => { a[x.provider] = (a[x.provider] || 0) + 1; return a; }, {});
    const allPass = deduped.every(x => x.dedupePass && x.candidates.length > 0);
    const out = {
      module: '05-script', status: allPass ? 'pass' : 'fail', scene: SCENE, offer: OFFER,
      providersUsed: providers, leads: deduped.length, allDedupePass: allPass,
      results: deduped.map(x => ({ secUid: x.secUid, nickname: x.nickname, provider: x.provider, model: x.model, candidates: x.candidates, maxPairSim: x.maxPairSim, dedupePass: x.dedupePass })),
      at: new Date().toISOString(),
    };
    writeJson(path.join(P.EVIDENCE, '05-script.json'), out);
    return out;
  });

  // ---- 6. 触达 dry-run ----
  let touchEv = null;
  if (!SKIP_TOUCH) {
    touchEv = await step('06-touch 触达(dry-run)', async () => {
      const st = await Store.open(P.DB_FILE);
      const rows = st.listLeads({ limit: 200, orderBy: 'score DESC, follower_count DESC, sec_uid ASC' });
      st.close();
      if (!rows.length) throw new Error('库里没有线索');
      const targets = rows.slice(0, TOUCH_N);
      const scripts = {};
      const providers = {};
      for (const t of targets) {
        const g = await generateForLead(t, { scene: 'dm', offer: OFFER, count: 3, providers: TEMPLATE_ONLY ? ['template'] : ['deepseek', 'template'] });
        scripts[t.sec_uid] = g.candidates[0] || '你好，看到你的内容，想跟你聊两句。';
        providers[t.sec_uid] = g.provider;
      }
      const ev = await touch({
        targets, scripts, live: false, profile: PROFILE, headless: HEADLESS,
        maxPerHour: 8, maxPerDay: 30, minDelay: 600, maxDelay: 1300,
        runId, provider: Object.values(providers)[0] || '',
      });
      ev.providers = providers;
      const first = (ev.results || []).find(r => r.screenshot);
      if (first) { try { fs.copyFileSync(first.screenshot, path.join(P.EVIDENCE, '06-touch.png')); ev.mainScreenshot = path.join(P.EVIDENCE, '06-touch.png'); } catch (e) {} }
      writeJson(path.join(P.EVIDENCE, '06-touch.json'), ev);
      return ev;
    });
  }

  run.steps = steps.map(s => ({ name: s.name, status: s.status, ms: s.ms, error: s.error || '' }));
  run.elapsedMs = Date.now() - t0All;
  run.finishedAt = new Date().toISOString();

  // 库内最终状态
  const st = await Store.open(P.DB_FILE);
  const finalRows = st.listLeads({ limit: 500, orderBy: 'score DESC, follower_count DESC, sec_uid ASC' });
  const total = st.countLeads();
  const touches = st.listTouches({ limit: 20 });
  st.close();
  run.final = {
    totalLeads: total,
    withFollower: finalRows.filter(r => r.follower_count > 0).length,
    withLastAwemeTime: finalRows.filter(r => r.last_aweme_time > 0).length,
    withIpLocation: finalRows.filter(r => r.ip_location).length,
    matchedKeyword: finalRows.filter(r => Number(r.matched_keyword) === 1).length,
    touches: touches.length,
    touchStatus: touches.reduce((a, t) => { a[t.status] = (a[t.status] || 0) + 1; return a; }, {}),
    top5: finalRows.slice(0, 5).map(r => ({ nickname: r.nickname, score: Math.round(r.score), followerCount: r.follower_count, ipLocation: r.ip_location, lastAwemeAgeDays: r.last_aweme_age_days })),
  };

  // 记录到 runs 表（可复盘每次运行）
  try {
    const st2 = await Store.open(P.DB_FILE);
    st2.upsertRun({
      runId, keyword: KEYWORD, limit: LIMIT,
      startedAt: run.startedAt, finishedAt: run.finishedAt,
      collected: (collectEv && collectEv.stats && collectEv.stats.enriched) || 0,
      inserted: (collectEv && collectEv.stats && collectEv.stats.inserted) || 0,
      updated: (collectEv && collectEv.stats && collectEv.stats.updated) || 0,
      scored: (scoreEv && scoreEv.scored) || 0,
      scripted: (scriptEv && scriptEv.leads) || 0,
      touched: (touchEv && touchEv.results && touchEv.results.length) || 0,
      status: 'done',
      meta: { final: run.final, steps: run.steps },
    });
    st2.save();
    st2.close();
  } catch (e) { log.warn('runs 表记录失败', String(e && e.message || e)); }

  const needUser = [];
  if (!run.login.loggedIn) {
    needUser.push('扫码登录：`node 01-login\\selftest.js --wait=180`，在弹出的窗口里用手机抖音扫码（登录后才能启用「站内关键词搜索」来源；06 的私信面板也需要登录态）');
  } else {
    needUser.push(`当前 profile 已带登录态（${run.login.nickname}）：如果不是你本人扫的码，请在窗口里退出登录，或直接删除 \`profiles\\p1\` 重建`);
  }
  needUser.push('指定测试账号（只有真发私信才需要）：`node 06-touch\\selftest.js --live --target=<sec_uid> --i-understand`，sec_uid 从 evidence/03-store.xlsx 里挑，不带 --i-understand 不会发送');
  if (!ENV.get('CORP_DEEPSEEK_API_KEY')) needUser.push('话术模型：在 `C:\\Users\\Administrator\\.dsh\\.env` 配置 CORP_DEEPSEEK_API_KEY（当前缺失，已回退模板引擎）');
  else needUser.push('（可选）模型：DEEPSEEK_MODEL / OLLAMA_BASE_URL 可改，当前按 .env 走 DeepSeek');
  if (!REGION.length) needUser.push('（可选）地域权重：`--region=浙江,广东`，否则地域维度计 0');
  const searchInfo = (collectEv && collectEv.sources && collectEv.sources.search) || {};
  if (searchInfo.captcha) needUser.push('站内搜索被风控验证码拦住：到浏览器窗口手动完成一次验证（或隔一段时间、降低 --scan-pages 后再跑），之后 02 会自动启用搜索来源');

  const md = [];
  md.push('# 本地闭环运行报告（wakelab/local）');
  md.push('');
  md.push(`- runId: \`${runId}\``);
  md.push(`- 参数: keyword=\`${KEYWORD}\` limit=\`${LIMIT}\` region=\`${REGION.join(',') || '未设置'}\` scene=\`${SCENE}\` offer=\`${OFFER}\``);
  md.push(`- 开始/结束: ${run.startedAt} → ${run.finishedAt}（总耗时 ${(run.elapsedMs / 1000).toFixed(1)}s）`);
  md.push(`- 环境: node ${process.version} / chrome \`${run.env.chrome}\``);
  md.push(`- 模型链路: ${JSON.stringify(run.env.llm.textProviderOrder)}`);
  md.push('');
  md.push('## 1. 各步骤耗时与结果');
  md.push('');
  md.push('| 步骤 | 状态 | 耗时 | 产出/说明 |');
  md.push('|---|---|---|---|');
  for (const s of steps) {
    const d = s.detail || {};
    let note = '';
    if (s.name.includes('01-login')) note = `登录态=${d.status || '-'} 昵称=${d.nickname || '(未登录)'} cookie=${d.cookieCount || 0}`;
    else if (s.name.includes('02-collect')) {
      const cand = Object.fromEntries(Object.entries(d.sources || {}).map(([k, v]) => [k, v.candidates]));
      note = `采到 ${(d.stats && d.stats.enriched) || 0} 条（新增${(d.stats && d.stats.inserted) || 0}/更新${(d.stats && d.stats.updated) || 0}，失败${(d.stats && d.stats.failed) || 0}）来源候选=${JSON.stringify(cand)}`;
    }
    else if (s.name.includes('03-store')) note = `库内 ${d.totalLeads || 0} 条，导出 ${path.basename(d.exported || '')} (${d.exportedBytes || 0}B)`;
    else if (s.name.includes('04-score')) note = `打分 ${d.scored || 0} 条，确定性=${d.deterministic}，Top1=${(d.top10 && d.top10[0] && d.top10[0].nickname) || '-'} ${(d.top10 && d.top10[0] && d.top10[0].score) || 0}分`;
    else if (s.name.includes('05-script')) note = `生成 ${d.leads || 0} 条线索话术，提供方=${JSON.stringify(d.providersUsed || {})}，去重全通过=${d.allDedupePass}`;
    else if (s.name.includes('06-touch')) note = `dry-run ${(d.results || []).length} 个目标，状态=${(d.results || []).map(r => r.status).join('/') || '-'}`;
    if (s.error) note += ` **错误: ${String(s.error).split('\n')[0].slice(0, 160)}**`;
    md.push(`| ${s.name} | ${s.status} | ${((s.ms || 0) / 1000).toFixed(1)}s | ${note} |`);
  }
  md.push('');
  md.push('## 2. 数据来源明细');
  md.push('');
  if (collectEv && collectEv.sources) {
    const s = collectEv.sources;
    md.push(`- **直播广场 feed**（live.douyin.com/webcast/feed）：候选 ${(s.liveFeed && s.liveFeed.candidates) || 0} 个主播`);
    md.push(`- **热门创作者 sitemap**（www.douyin.com/htmlmap/hotauthor_0_N，纯 HTTP）：扫 ${(s.hotAuthor && s.hotAuthor.pagesScanned) || 0} 页 / 候选 ${(s.hotAuthor && s.hotAuthor.candidates) || 0} 个，昵称命中关键词 ${(s.hotAuthor && s.hotAuthor.nameMatched) || 0} 个`);
    const se = s.search || {};
    md.push(`- **站内关键词搜索**（www.douyin.com/search?type=user）：候选 ${se.candidates || 0} 个` + (se.ok ? '' : `（未取到：${se.captcha ? '风控验证码拦截，需人工在窗口过验证' : (se.skipped || '未知原因')}）`));
    md.push(`- 关键词落库命中：**${run.final.matchedKeyword}/${run.final.totalLeads}** 条（命中判定：昵称 / 签名 / 房间标题 / 作品标题，enrichment 后复核）`);
  }
  md.push('');
  md.push('## 3. 库内最终状态');
  md.push('');
  md.push('```json');
  md.push(JSON.stringify(run.final, null, 2));
  md.push('```');
  md.push('');
  md.push('## 4. Top5 线索（评分规则见 04-score/score.js）');
  md.push('');
  md.push('| # | 昵称 | 评分 | 粉丝 | IP属地 | 最近作品 |');
  md.push('|---|---|---|---|---|---|');
  run.final.top5.forEach((r, i) => md.push(`| ${i + 1} | ${r.nickname} | ${r.score} | ${r.followerCount} | ${r.ipLocation || '-'} | ${r.lastAwemeAgeDays >= 0 ? r.lastAwemeAgeDays + '天前' : '-'} |`));
  md.push('');
  if (scriptEv && scriptEv.results) {
    md.push('## 5. 话术样例（含两两相似度）');
    md.push('');
    for (const r of scriptEv.results) {
      md.push(`**${r.nickname}**（${r.provider}/${r.model}，最大两两相似度 ${r.maxPairSim}，去重通过=${r.dedupePass}）`);
      r.candidates.forEach((c, i) => md.push(`${i + 1}. ${c}`));
      md.push('');
    }
  }
  if (touchEv) {
    md.push('## 6. 触达（dry-run，停在发送前）');
    md.push('');
    for (const r of touchEv.results || []) {
      md.push(`- **${r.nickname}** → \`${r.status}\``);
      if (r.script) md.push(`  - 话术: ${r.script}`);
      if (r.typed) md.push(`  - 输入框回读: ${String(r.typed).slice(0, 80)}`);
      if (r.error) md.push(`  - 说明: ${r.error}`);
      if (r.screenshot) md.push(`  - 截图: \`evidence/${path.basename(r.screenshot)}\``);
    }
    md.push(`- 限速: 每小时 ${touchEv.limiter.maxPerHour} / 每日 ${touchEv.limiter.maxPerDay}，本次计数 ${touchEv.limiter.today}`);
    md.push('');
  }
  md.push('## 7. 需要你动手的事项');
  md.push('');
  needUser.forEach((x, i) => md.push(`${i + 1}. ${x}`));
  md.push('');
  md.push('## 8. 原程序 kit ↔ 本地实现对应表');
  md.push('');
  md.push('| 原 kit / fn | 作用 | 本地实现 | 状态 |');
  md.push('|---|---|---|---|');
  for (const k of KIT_MAP) md.push(`| \`${k.kit}\` | ${k.use} | ${k.local} | ${k.status} |`);
  md.push('');
  md.push('## 9. 证据清单');
  md.push('');
  for (const f of ['01-login.json', '01-login-qr.png', '01-login.png', '02-collect.json', '03-store.json', '03-store.xlsx', '04-score.json', '05-script.json', '06-touch.json', '06-touch.png', 'run.json', 'report.md']) {
    const p = path.join(P.EVIDENCE, f);
    if (fs.existsSync(p)) md.push(`- \`evidence/${f}\` (${fs.statSync(p).size} B)`);
  }
  md.push('');

  writeUtf8(path.join(P.EVIDENCE, 'report.md'), md.join('\n'));
  run.kitMap = KIT_MAP;
  run.needUser = needUser;
  writeJson(path.join(P.EVIDENCE, 'run.json'), run);
  log.flush();

  console.log('\n===== run.js 结果 =====');
  for (const s of steps) console.log(`  ${s.status === 'ok' ? 'OK  ' : 'FAIL'} ${s.name.padEnd(24)} ${((s.ms || 0) / 1000).toFixed(1)}s ${s.error ? '| ' + String(s.error).split('\n')[0].slice(0, 100) : ''}`);
  console.log(`\n库内线索: ${run.final.totalLeads} 条（有粉丝数 ${run.final.withFollower}，有作品时间 ${run.final.withLastAwemeTime}，有IP属地 ${run.final.withIpLocation}，关键词命中 ${run.final.matchedKeyword}）`);
  console.log(`触达记录: ${run.final.touches} 条 ${JSON.stringify(run.final.touchStatus)}`);
  console.log(`总耗时  : ${(run.elapsedMs / 1000).toFixed(1)}s`);
  console.log('报告    : evidence/report.md');
  console.log('runId   : ' + runId);
  process.exit(0);
})().catch(e => {
  console.error('[run] FAIL', e && e.stack || e);
  process.exit(1);
});
