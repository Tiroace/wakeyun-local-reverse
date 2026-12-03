/**
 * 04-score：纯规则加权打分（0~100），不依赖任何模型，确定性可复现。
 *
 * 维度（权重上限）：
 *   活跃度 30  —— 最近作品时间（天）
 *   粉丝区间 22 —— 分档表
 *   联系状态 ±   —— 已联系扣分、新线索加分
 *   关键词命中 14
 *   地域命中 16
 *   认证加分 3
 * 同一个输入（同一行数据 + 同一 ctx.nowMs + 同一 ctx.targetRegions）两次结果必须完全一致。
 */
'use strict';

const ACTIVE_TABLE = [
  [3, 30, '3天内'],
  [7, 26, '1周内'],
  [15, 20, '半个月内'],
  [30, 14, '1个月内'],
  [60, 8, '2个月内'],
  [180, 3, '半年内'],
  [Infinity, 0, '半年以上'],
];

const FANS_TABLE = [
  [999, 6, '1千以下'],
  [9999, 14, '1千~1万'],
  [99999, 22, '1万~10万'],
  [499999, 18, '10万~50万'],
  [999999, 12, '50万~100万'],
  [Infinity, 8, '100万以上'],
];

function pick(table, value) {
  for (const [limit, score, label] of table) if (value <= limit) return { score, label };
  return { score: 0, label: '未知' };
}

function fmtFans(n) {
  const v = Number(n) || 0;
  if (v >= 10000) return (v / 10000).toFixed(1).replace(/\.0$/, '') + '万';
  return String(v);
}

function normRegion(s) {
  return String(s || '').replace(/^IP属地[:：]\s*/, '').replace(/\s|省|市|自治区|特别行政区|壮族|回族|维吾尔/g, '');
}

function ageDaysOf(lead, nowMs) {
  const stored = Number(lead.last_aweme_age_days);
  if (Number.isFinite(stored) && stored >= 0) return stored;
  const t = Number(lead.last_aweme_time) || 0;
  if (!t) return -1;
  const base = Number(nowMs) || Date.now();
  return Math.max(0, Math.round((base / 1000 - t) / 86400));
}

/**
 * @param {object} lead 库行（snake_case）
 * @param {object} ctx {nowMs, targetRegions:[], targetKeywords:[]}
 * @returns {{score:number, reason:string, dims:object}}
 */
function scoreLead(lead, ctx) {
  const c = ctx || {};
  const dims = {};
  const parts = [];
  let total = 0;

  // 1. 活跃度
  const age = ageDaysOf(lead, c.nowMs);
  if (age < 0) {
    dims.activity = 0;
    parts.push('活跃度+0(无作品数据)');
  } else {
    const a = pick(ACTIVE_TABLE, age);
    dims.activity = a.score;
    total += a.score;
    parts.push(`活跃度+${a.score}(${age}天前/${a.label})`);
  }

  // 2. 粉丝区间
  const fans = Number(lead.follower_count) || 0;
  const f = pick(FANS_TABLE, fans);
  dims.fans = f.score;
  total += f.score;
  parts.push(`粉丝+${f.score}(${fmtFans(fans)}/${f.label})`);

  // 3. 联系状态
  const status = String(lead.status || 'new');
  if (status === 'contacted') { dims.status = -20; total -= 20; parts.push('已联系-20'); }
  else if (status === 'skipped') { dims.status = -30; total -= 30; parts.push('已跳过-30'); }
  else { dims.status = 6; total += 6; parts.push('未联系+6'); }

  // 4. 关键词命中
  const matched = Number(lead.matched_keyword) === 1;
  dims.keyword = matched ? 14 : 0;
  if (matched) { total += 14; parts.push(`关键词命中+14(${lead.match_fields || 'n/a'})`); }
  else parts.push('关键词命中+0');

  // 5. 地域命中（仅在 ctx.targetRegions 非空时生效）
  const regions = (c.targetRegions || []).map(normRegion).filter(Boolean);
  if (regions.length) {
    const blob = normRegion(lead.ip_location) + '|' + normRegion(lead.province) + '|' + normRegion(lead.city);
    const hit = regions.some(r => blob.includes(r));
    dims.region = hit ? 16 : 0;
    if (hit) { total += 16; parts.push(`地域命中+16(${lead.ip_location || lead.province})`); }
    else parts.push('地域命中+0');
  } else {
    dims.region = 0;
    parts.push('地域未设置+0');
  }

  // 6. 认证加分
  dims.verified = Number(lead.is_blue_v) === 1 ? 3 : 0;
  if (dims.verified) { total += 3; parts.push('认证+3'); }

  const score = Math.max(0, Math.min(100, Math.round(total)));
  return { score, reason: parts.join(' · '), dims };
}

/** 批量：按分数降序，同分用 sec_uid 保证稳定排序（确定性） */
function rankLeads(rows, ctx) {
  const scored = (rows || []).map(r => {
    const s = scoreLead(r, ctx);
    return { row: r, score: s.score, reason: s.reason, dims: s.dims };
  });
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const fa = Number(a.row.follower_count) || 0, fb = Number(b.row.follower_count) || 0;
    if (fb !== fa) return fb - fa;
    return String(a.row.sec_uid).localeCompare(String(b.row.sec_uid));
  });
  return scored;
}

module.exports = { scoreLead, rankLeads, ageDaysOf, fmtFans, normRegion, ACTIVE_TABLE, FANS_TABLE };
