/**
 * 02-collect 自检
 *   node 02-collect\selftest.js --keyword="美食" --limit=20
 * 证据：evidence/02-collect.json
 */
'use strict';
const path = require('path');
const P = require('../lib/paths');
const { writeJson } = require('../lib/log');
const { collect } = require('./collect');
const { Store } = require('../03-store/store');

function arg(name, def) {
  const p = process.argv.find(a => a.startsWith('--' + name + '='));
  if (p) return p.slice(name.length + 3);
  return process.argv.includes('--' + name) ? true : def;
}

(async () => {
  P.ensureDirs();
  const keyword = String(arg('keyword', '美食'));
  const limit = Number(arg('limit', 20)) || 20;
  const ev = await collect({
    keyword, limit,
    scene: arg('scene', 'auto'),
    headless: !!arg('headless', false),
    maxPages: Number(arg('max-pages', 0)) || undefined,
    maxScanPages: Number(arg('scan-pages', 25)) || 25,
    profile: arg('profile', 'p1'),
  });

  // 回读库校验（全库口径 + 本次关键词口径）
  const st = await Store.open(P.DB_FILE);
  const all = st.listLeads({ limit: 500 });
  const kwRows = st.listLeads({ keyword, limit: 500 });
  const matchedRows = st.listLeads({ matchedOnly: true, limit: 500 });
  const total = st.countLeads();
  st.close();

  ev.dbReadback = {
    totalLeads: total,
    keywordRows: kwRows.length,
    matchedKeywordRows: matchedRows.length,
    withFollower: all.filter(r => r.follower_count > 0).length,
    withLastAwemeTime: all.filter(r => r.last_aweme_time > 0).length,
    withIpLocation: all.filter(r => r.ip_location).length,
    withHomeUrl: all.filter(r => (r.home_url || '').includes('/user/')).length,
  };

  writeJson(path.join(P.EVIDENCE, '02-collect.json'), ev);

  console.log('\n===== 02-collect =====');
  console.log(`关键词=${keyword}  目标=${limit}  实采=${ev.stats.enriched}  新增=${ev.stats.inserted}  更新=${ev.stats.updated}  失败=${ev.stats.failed}`);
  console.log('候选池     :', ev.stats.candidates, '(昵称/标题命中', ev.stats.matchedCandidates, '，落库命中', ev.stats.matchedPersisted, ')');
  const src = Object.fromEntries(Object.entries(ev.sources).map(([k, v]) => [k, v.candidates]));
  console.log('数据来源   :', JSON.stringify(src));
  console.log('库内总数   :', ev.dbReadback.totalLeads, '| 有关注数', ev.dbReadback.withFollower, '| 有作品时间', ev.dbReadback.withLastAwemeTime, '| 有IP属地', ev.dbReadback.withIpLocation);
  console.log('耗时       :', ev.elapsedMs + 'ms');
  console.log('\n样例：');
  for (const s of ev.samples) console.log(`  ${s.nickname} | 粉丝${s.followerCount} | ${s.ipLocation || '-'} | 最近作品${s.lastAwemeAgeDays}天前 | matched=${s.matchedKeyword} (${s.matchFields || '-'}) | ${s.sourceType}`);
  for (const n of ev.notes || []) console.log('  注意: ' + n);
  console.log('\n证据: evidence/02-collect.json');
  process.exit(ev.status === 'fail' ? 1 : 0);
})().catch(e => {
  console.error('[02-collect] FAIL', e && e.stack || e);
  try { writeJson(path.join(P.EVIDENCE, '02-collect.json'), { module: '02-collect', status: 'fail', error: String(e && e.message || e), at: new Date().toISOString() }); } catch (e2) {}
  process.exit(1);
});
