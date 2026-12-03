/**
 * 05-script 自检：对 5 条线索生成话术，做两两相似度去重校验。
 *   node 05-script\selftest.js [--scene=dm] [--offer="同城门店获客"] [--n=5] [--template-only]
 * 证据：evidence/05-script.json
 */
'use strict';
const path = require('path');
const P = require('../lib/paths');
const ENV = require('../lib/env');
const { writeJson } = require('../lib/log');
const { Store } = require('../03-store/store');
const { rankLeads } = require('../04-score/score');
const { generateForLead, pairMaxSim, crossDedupe, SIM_THRESHOLD } = require('./gen');

function arg(name, def) {
  const p = process.argv.find(a => a.startsWith('--' + name + '='));
  if (p) return p.slice(name.length + 3);
  return process.argv.includes('--' + name) ? true : def;
}

(async () => {
  P.ensureDirs();
  const scene = String(arg('scene', 'dm'));
  const offer = String(arg('offer', '同城门店获客'));
  const n = Number(arg('n', 5)) || 5;
  const templateOnly = !!arg('template-only', false);

  const st = await Store.open(P.DB_FILE);
  const rows = st.listLeads({ limit: 200, orderBy: 'follower_count DESC, sec_uid ASC' });
  st.close();
  if (!rows.length) throw new Error('库里没有线索：先跑 node 02-collect\\selftest.js');

  const ranked = rankLeads(rows, { nowMs: Date.now(), targetRegions: [] }).slice(0, n);
  const t0 = Date.now();
  const results = [];
  for (const x of ranked) {
    const r = await generateForLead(x.row, {
      scene, offer, count: 3,
      providers: templateOnly ? ['template'] : ['deepseek', 'ollama', 'template'],
    });
    r.score = x.score;
    results.push(r);
  }
  const deduped = crossDedupe(results, 0.9);

  const perLead = deduped.map(r => ({
    secUid: r.secUid, nickname: r.nickname, score: r.score,
    provider: r.provider, model: r.model,
    candidates: r.candidates,
    maxPairSim: r.maxPairSim, threshold: r.threshold, dedupePass: r.dedupePass,
    crossDropped: r.crossDropped || 0,
    attempts: r.attempts,
  }));
  const allPass = perLead.every(x => x.dedupePass && x.candidates.length > 0);
  const providers = perLead.reduce((acc, x) => { acc[x.provider] = (acc[x.provider] || 0) + 1; return acc; }, {});

  const ev = {
    module: '05-script',
    status: allPass ? 'pass' : 'fail',
    scene, offer, threshold: SIM_THRESHOLD,
    llm: ENV.llmStatus().textProviderOrder,
    providersUsed: providers,
    leads: perLead.length,
    allDedupePass: allPass,
    results: perLead,
    elapsedMs: Date.now() - t0,
    at: new Date().toISOString(),
  };
  writeJson(path.join(P.EVIDENCE, '05-script.json'), ev);

  console.log('\n===== 05-script =====');
  console.log(`场景=${scene}  业务=${offer}  线索=${perLead.length}  提供方=${JSON.stringify(providers)}`);
  console.log(`去重阈值=${SIM_THRESHOLD}  全部通过=${allPass}`);
  for (const r of perLead) {
    console.log(`\n--- ${r.nickname} (${r.provider}/${r.model}, 评分${r.score}, 最大两两相似度=${r.maxPairSim}) ---`);
    r.candidates.forEach((c, i) => console.log(`  ${i + 1}. ${c}`));
  }
  console.log('\n证据: evidence/05-script.json');
  process.exit(allPass ? 0 : 1);
})().catch(e => {
  console.error('[05-script] FAIL', e && e.stack || e);
  try { writeJson(path.join(P.EVIDENCE, '05-script.json'), { module: '05-script', status: 'fail', error: String(e && e.message || e), at: new Date().toISOString() }); } catch (e2) {}
  process.exit(1);
});
