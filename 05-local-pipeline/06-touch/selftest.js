/**
 * 06-touch 自检：对分数最高的一条线索做一次 dry-run（点进私信面板 + 填话术 + 停在发送前 + 截图）
 *   node 06-touch\selftest.js                       # dry-run，一条
 *   node 06-touch\selftest.js --n=2 --headless       # 无头 dry-run
 *   node 06-touch\selftest.js --live --target=<sec_uid> --i-understand   # 只对指定测试账号真发
 * 证据：evidence/06-touch.json + evidence/06-touch-*.png
 */
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('../lib/paths');
const { writeJson } = require('../lib/log');
const { Store } = require('../03-store/store');
const { rankLeads } = require('../04-score/score');
const { generateForLead } = require('../05-script/gen');
const { touch } = require('./touch');

function arg(name, def) {
  const p = process.argv.find(a => a.startsWith('--' + name + '='));
  if (p) return p.slice(name.length + 3);
  return process.argv.includes('--' + name) ? true : def;
}

(async () => {
  P.ensureDirs();
  const n = Number(arg('n', 1)) || 1;
  const live = !!arg('live', false);
  const liveTarget = String(arg('target', ''));
  const understand = !!arg('i-understand', false);

  if (live && (!liveTarget || !understand)) {
    console.log('live 模式需要同时提供 --target=<sec_uid> 与 --i-understand；本次按 dry-run 执行。');
  }
  const doLive = live && liveTarget && understand;

  const st = await Store.open(P.DB_FILE);
  const rows = st.listLeads({ limit: 200, orderBy: 'follower_count DESC, sec_uid ASC' });
  st.close();
  if (!rows.length) throw new Error('库里没有线索：先跑 node 02-collect\\selftest.js');

  let targets;
  const ranked = rankLeads(rows, { nowMs: Date.now(), targetRegions: [] });
  if (doLive) targets = ranked.filter(x => String(x.row.sec_uid) === liveTarget).slice(0, 1).map(x => x.row);
  else targets = ranked.slice(0, n).map(x => x.row);

  // 为每个目标生成话术（模板优先，快且确定；有 key 就走模型）
  const scripts = {};
  const providers = {};
  for (const t of targets) {
    const g = await generateForLead(t, { scene: 'dm', offer: '同城门店获客', count: 3, providers: ['deepseek', 'template'] });
    scripts[t.sec_uid] = g.candidates[0] || '你好，看到你的内容，想跟你聊两句。';
    providers[t.sec_uid] = g.provider;
  }

  const ev = await touch({
    targets, scripts, live: doLive, liveTarget,
    profile: arg('profile', 'p1'),
    headless: !!arg('headless', false),
    maxPerHour: Number(arg('max-hour', 8)) || 8,
    maxPerDay: Number(arg('max-day', 30)) || 30,
    minDelay: 500,
    maxDelay: 1200,
    provider: Object.values(providers)[0] || '',
  });
  ev.scripts = scripts;
  ev.providers = providers;

  // 统一主证据截图名
  const first = ev.results.find(r => r.screenshot);
  if (first) {
    try {
      fs.copyFileSync(first.screenshot, path.join(P.EVIDENCE, '06-touch.png'));
      ev.mainScreenshot = path.join(P.EVIDENCE, '06-touch.png');
    } catch (e) {}
  }
  writeJson(path.join(P.EVIDENCE, '06-touch.json'), ev);

  console.log('\n===== 06-touch =====');
  console.log(`模式: ${ev.mode}  目标数: ${ev.results.length}  结果: ${ev.status}`);
  for (const r of ev.results) {
    console.log(`  ${r.nickname} (${r.secUid.slice(0, 18)}...) -> ${r.status}`);
    if (r.script) console.log(`    话术: ${r.script}`);
    if (r.typed) console.log(`    回读输入框: ${r.typed.slice(0, 80)}`);
    if (r.error) console.log(`    说明: ${r.error}`);
    if (r.screenshot) console.log(`    截图: ${path.basename(r.screenshot)}`);
  }
  for (const n2 of ev.notes || []) console.log('  注意: ' + n2);
  console.log(`限速: 每小时${ev.limiter.maxPerHour} / 每日${ev.limiter.maxPerDay}，本次计 ${ev.limiter.today}`);
  console.log('\n证据: evidence/06-touch.json' + (ev.mainScreenshot ? ', evidence/06-touch.png' : ''));
  process.exit(0);
})().catch(e => {
  console.error('[06-touch] FAIL', e && e.stack || e);
  try { writeJson(path.join(P.EVIDENCE, '06-touch.json'), { module: '06-touch', status: 'fail', error: String(e && e.message || e), at: new Date().toISOString() }); } catch (e2) {}
  process.exit(1);
});
