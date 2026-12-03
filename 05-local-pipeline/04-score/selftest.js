/**
 * 04-score 自检：对库里 20 条线索打分 → Top10 + 理由；两次运行结果必须完全一致。
 *   node 04-score\selftest.js [--region=浙江,广东]
 * 证据：evidence/04-score.json
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('../lib/paths');
const { writeJson } = require('../lib/log');
const { Store } = require('../03-store/store');
const { scoreLead, rankLeads } = require('./score');

function arg(name, def) {
  const p = process.argv.find(a => a.startsWith('--' + name + '='));
  if (p) return p.slice(name.length + 3);
  return def;
}

function synthRows(n) {
  const nicks = ['样本A', '样本B', '样本C', '样本D', '样本E', '样本F', '样本G', '样本H', '样本I', '样本J'];
  const now = Date.now();
  const rows = [];
  for (let i = 0; i < n; i++) {
    const days = [1, 3, 8, 20, 40, 100, 300, 5, 12, 60][i % 10];
    rows.push({
      sec_uid: 'SYNTH_' + String(i).padStart(3, '0'),
      nickname: nicks[i % nicks.length] + (i + 1),
      follower_count: [500, 3000, 15000, 80000, 300000, 900000, 2000000, 1200, 45000, 120000][i % 10],
      last_aweme_age_days: days,
      last_aweme_time: Math.floor(now / 1000) - days * 86400,
      status: i % 7 === 0 ? 'contacted' : 'new',
      matched_keyword: i % 3 === 0 ? 1 : 0,
      match_fields: i % 3 === 0 ? 'signature' : '',
      ip_location: ['浙江', '广东', '江苏', '四川', '山东'][i % 5],
      province: ['浙江', '广东', '江苏', '四川', '山东'][i % 5],
      city: '',
      is_blue_v: i % 5 === 0 ? 1 : 0,
    });
  }
  return rows;
}

(async () => {
  P.ensureDirs();
  const regions = String(arg('region', '')).split(',').map(s => s.trim()).filter(Boolean);
  const ctx = { nowMs: Date.now(), targetRegions: regions };

  let rows = [], source = 'db';
  const st = await Store.open(P.DB_FILE);
  rows = st.listLeads({ limit: 200, orderBy: 'follower_count DESC, sec_uid ASC' });
  st.close();
  if (rows.length < 10) { rows = synthRows(20); source = 'synthetic(库内线索不足20)'; }

  // 第一遍
  const pass1 = rankLeads(rows, ctx);
  // 第二遍（同输入同 ctx，必须完全一致）
  const pass2 = rankLeads(rows, ctx);

  const strip = arr => arr.map(x => ({ sec: x.row.sec_uid, score: x.score, reason: x.reason }));
  const h1 = crypto.createHash('sha256').update(JSON.stringify(strip(pass1))).digest('hex');
  const h2 = crypto.createHash('sha256').update(JSON.stringify(strip(pass2))).digest('hex');
  const deterministic = h1 === h2;

  const top = pass1.slice(0, 10).map((x, i) => ({
    rank: i + 1, secUid: x.row.sec_uid, nickname: x.row.nickname,
    followerCount: Number(x.row.follower_count) || 0,
    ipLocation: x.row.ip_location || '',
    lastAwemeAgeDays: Number(x.row.last_aweme_age_days),
    status: x.row.status,
    matchedKeyword: Number(x.row.matched_keyword) === 1,
    score: x.score, reason: x.reason, dims: x.dims,
  }));

  const ev = {
    module: '04-score',
    status: deterministic ? 'pass' : 'fail',
    inputSource: source,
    inputRows: rows.length,
    targetRegions: regions,
    deterministic,
    hash1: h1, hash2: h2,
    scoreRange: { min: Math.min(...pass1.map(x => x.score)), max: Math.max(...pass1.map(x => x.score)) },
    top10: top,
    distribution: pass1.reduce((acc, x) => { const b = Math.floor(x.score / 20) * 20; acc[b + '-' + (b + 19)] = (acc[b + '-' + (b + 19)] || 0) + 1; return acc; }, {}),
    at: new Date().toISOString(),
  };
  writeJson(path.join(P.EVIDENCE, '04-score.json'), ev);

  console.log('\n===== 04-score =====');
  console.log(`输入: ${source}  ${rows.length} 条 | 地域过滤: ${regions.length ? regions.join(',') : '未设置'}`);
  console.log(`确定性: ${deterministic ? '一致' : '不一致!'}  hash=${h1.slice(0, 16)}`);
  console.log(`分数区间: ${ev.scoreRange.min} ~ ${ev.scoreRange.max}`);
  console.log('\nTop10:');
  for (const t of top) {
    console.log(`  #${String(t.rank).padStart(2)} ${String(t.score).padStart(3)}分  ${t.nickname}  粉丝${t.followerCount}  ${t.ipLocation || '-'}`);
    console.log(`      理由: ${t.reason}`);
  }
  console.log('\n证据: evidence/04-score.json');
  process.exit(deterministic ? 0 : 1);
})().catch(e => {
  console.error('[04-score] FAIL', e && e.stack || e);
  try { writeJson(path.join(P.EVIDENCE, '04-score.json'), { module: '04-score', status: 'fail', error: String(e && e.message || e), at: new Date().toISOString() }); } catch (e2) {}
  process.exit(1);
});
