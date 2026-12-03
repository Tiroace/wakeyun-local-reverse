/**
 * 05-script：话术生成（DeepSeek → 本地 ollama → 模板引擎），带去重校验。
 *
 * 输入：用户画像（昵称/粉丝/作品主题/签名/IP属地）+ 场景（dm 私信 / comment 评论 / live 直播间）
 * 输出：≤3 条候选 + 两两相似度（阈值 0.55，超过则重生成/换模板）
 */
'use strict';
const crypto = require('crypto');
const ENV = require('../lib/env');

const SIM_THRESHOLD = 0.55;

/** 归一化：去标点/表情/空白，保留中文数字字母 */
function normalize(s) {
  return String(s || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '')
    .toLowerCase();
}

/** 字符 bigram 集合（中文短句用 bigram 比 trigram 稳） */
function grams(s, n) {
  const t = normalize(s);
  const k = n || 2;
  const out = new Set();
  if (t.length <= k) { if (t) out.add(t); return out; }
  for (let i = 0; i + k <= t.length; i++) out.add(t.slice(i, i + k));
  return out;
}

function jaccard(a, b) {
  const A = grams(a), B = grams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

/** 两两相似度矩阵 → 最大相似度 */
function pairMaxSim(list) {
  let max = 0;
  const pairs = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const s = jaccard(list[i], list[j]);
      pairs.push({ i, j, sim: Number(s.toFixed(4)) });
      if (s > max) max = s;
    }
  }
  return { max: Number(max.toFixed(4)), pairs };
}

function hashNum(s) {
  const h = crypto.createHash('md5').update(String(s || '')).digest();
  return h.readUInt32BE(0);
}

function fansText(n) {
  const v = Number(n) || 0;
  if (v >= 10000) return (v / 10000).toFixed(1).replace(/\.0$/, '') + '万';
  return String(v);
}

function topicOf(lead) {
  const src = String(lead.last_aweme_desc || lead.recent_titles || lead.signature || '');
  const tags = [...src.matchAll(/#([^\s#]{2,12})/g)].map(m => m[1]);
  if (tags.length) return tags[0];
  const t = src.replace(/\s+/g, '').slice(0, 8);
  return t || '内容';
}

// ---------------- 模板引擎（兜底，永远能产出） ----------------
const SCENE_TPLS = {
  dm: [
    (l, o) => `${l.nickname || '你好'}，刚刷到你${o.topic}那条，${o.detail}。我这边做${o.offer}的，能聊两句吗？`,
    (l, o) => `你好${l.nickname || ''}，看了你${o.topic}的作品，感觉${o.praise}。我们在做${o.offer}，想请教你一个点，方便吗？`,
    (l, o) => `${l.nickname || '老板'}你好！你${o.topic}这方向挺对我们口味的，我们在${o.region || '本地'}做${o.offer}，想跟你对接一下，可以吗？`,
    (l, o) => `冒昧打扰～看你${o.topic}做得挺用心，${o.fansHint}。我们这边是做${o.offer}的，如果方便想加个联系方式细聊。`,
    (l, o) => `${l.nickname || '你好'}，你的${o.topic}内容我连着看了几条，${o.praise}。我们在${o.region || '本地'}做${o.offer}，有合作空间想跟你聊下。`,
    (l, o) => `你好，关注你${o.topic}有一阵了。我们在做${o.offer}，手上有些${o.region || '本地'}的资源，想问问你最近有没有兴趣对接？`,
  ],
  comment: [
    (l, o) => `这条${o.topic}拍得真好，${o.praise}，学到了。`,
    (l, o) => `刷到你的${o.topic}，${o.praise}，蹲一个后续。`,
    (l, o) => `${o.detail}，这个${o.topic}思路值得抄作业。`,
    (l, o) => `同做${o.offer}的，看你这条${o.topic}很受启发，${o.praise}。`,
    (l, o) => `这条${o.topic}我看了两遍，${o.praise}，老师能出个详细版吗？`,
  ],
  live: [
    (l, o) => `${l.nickname || '主播'}讲得挺实在，${o.praise}，蹲个后续场次。`,
    (l, o) => `刚进直播间，${o.topic}这块正好在找，${o.praise}。`,
    (l, o) => `关注了，${o.topic}这块想请教下，${o.praise}。`,
    (l, o) => `主播${o.topic}这话题讲透一点，${o.praise}，我在做${o.offer}，想对接。`,
  ],
};

const PRAISE = ['节奏很舒服', '信息密度高', '讲得很实在', '细节做得到位', '表达很真诚', '选题很准'];
const DETAIL = ['讲得挺透', '细节给得足', '看着就有共鸣', '节奏一点不拖'];

/** 用 sec_uid 派生确定性选择，保证同输入同输出 */
function templateCandidates(lead, opts) {
  const scene = opts.scene || 'dm';
  const tpls = SCENE_TPLS[scene] || SCENE_TPLS.dm;
  const h = hashNum(lead.sec_uid || lead.nickname || 'x');
  const o = {
    topic: topicOf(lead),
    praise: PRAISE[h % PRAISE.length],
    detail: DETAIL[(h >> 3) % DETAIL.length],
    offer: opts.offer || '同城门店获客',
    region: (lead.ip_location || lead.province || '').replace(/^IP属地[:：]\s*/, ''),
    fansHint: Number(lead.follower_count) >= 10000 ? `粉丝${fansText(lead.follower_count)}还这么勤更，不容易` : '更新挺勤的',
  };
  const out = [];
  const start = h % tpls.length;
  for (let i = 0; i < tpls.length && out.length < (opts.count || 3); i++) {
    const t = tpls[(start + i) % tpls.length](lead, o);
    const norm = normalize(t);
    if (out.some(x => normalize(x) === norm)) continue;
    out.push(t);
  }
  return out;
}

// ---------------- LLM 提供方 ----------------
function buildPrompt(lead, opts) {
  const profile = {
    nickname: lead.nickname || '',
    fans: fansText(lead.follower_count),
    ipLocation: (lead.ip_location || '').replace(/^IP属地[:：]\s*/, ''),
    signature: String(lead.signature || '').slice(0, 80),
    latestWork: String(lead.last_aweme_desc || lead.recent_titles || '').slice(0, 80),
    topic: topicOf(lead),
  };
  const sceneName = { dm: '私信', comment: '评论区', live: '直播间' }[opts.scene || 'dm'] || '私信';
  const system = [
    '你是抖音获客话术策划。根据用户画像写「' + sceneName + '」场景的开场话术。',
    '硬要求：',
    '1) 输出 3 条候选，每条不超过 60 个汉字；',
    '2) 口语化、自然，像真人打字，不用书面语和营销黑话；',
    '3) 必须引用对方的具体信息（昵称/作品主题/地域）做个性化，不能空泛；',
    '4) 三条之间句式与用词必须明显不同，禁止同义改写；',
    '5) 不承诺收益、不夸大、不群发感；',
    '6) 只输出 JSON：{"scripts":["...","...","..."]}',
    '我方业务：' + (opts.offer || '同城门店获客'),
  ].join('\n');
  const user = '用户画像：' + JSON.stringify(profile) + '\n请输出 JSON。';
  return { system, user };
}

function parseScripts(text) {
  if (!text) return [];
  let s = String(text).trim();
  s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try {
    const j = JSON.parse(s);
    const arr = Array.isArray(j) ? j : (j.scripts || j.candidates || j.data || []);
    return arr.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean);
  } catch (e) {}
  // 兜底：抓引号里的句子
  const m = [...s.matchAll(/"([^"]{8,120})"/g)].map(x => x[1]).filter(x => /[\u4e00-\u9fa5]/.test(x));
  return m;
}

async function callDeepSeek(lead, opts) {
  const key = ENV.get('CORP_DEEPSEEK_API_KEY');
  if (!key) throw new Error('no-deepseek-key');
  const base = ENV.get('DEEPSEEK_BASE_URL', 'https://api.deepseek.com').replace(/\/$/, '');
  const model = ENV.get('DEEPSEEK_MODEL', 'deepseek-chat');
  const { system, user } = buildPrompt(lead, opts);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs || 45000);
  try {
    const r = await fetch(base + '/chat/completions', {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
        temperature: 0.9,
        max_tokens: 600,
        response_format: { type: 'json_object' },
      }),
    });
    if (!r.ok) throw new Error('deepseek-http-' + r.status);
    const j = await r.json();
    const content = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    const scripts = parseScripts(content);
    if (!scripts.length) throw new Error('deepseek-empty');
    return { provider: 'deepseek', model: j.model || model, scripts, usage: j.usage || null };
  } finally { clearTimeout(timer); }
}

async function callOllama(lead, opts) {
  const base = ENV.get('OLLAMA_BASE_URL', 'http://127.0.0.1:11434').replace(/\/$/, '');
  const model = ENV.get('OLLAMA_MODEL', 'qwen2.5:7b');
  const key = ENV.get('OLLAMA_API_KEY');
  const { system, user } = buildPrompt(lead, opts);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs || 30000);
  try {
    const r = await fetch(base + '/api/chat', {
      method: 'POST',
      signal: ctl.signal,
      headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { Authorization: 'Bearer ' + key } : {}),
      body: JSON.stringify({ model, stream: false, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
    });
    if (!r.ok) throw new Error('ollama-http-' + r.status);
    const j = await r.json();
    const scripts = parseScripts(j && j.message && j.message.content);
    if (!scripts.length) throw new Error('ollama-empty');
    return { provider: 'ollama', model, scripts };
  } finally { clearTimeout(timer); }
}

/** 选出两两相似度最低的合格子集 */
function pickDiverse(cands, count) {
  const list = cands.filter(Boolean);
  if (list.length <= count) return list;
  // 贪心：从第一条开始，每次挑与已选最大相似度最小的
  const chosen = [list[0]];
  while (chosen.length < count && chosen.length < list.length) {
    let best = null, bestScore = Infinity;
    for (const c of list) {
      if (chosen.includes(c)) continue;
      const s = Math.max(...chosen.map(x => jaccard(x, c)));
      if (s < bestScore) { bestScore = s; best = c; }
    }
    if (!best) break;
    chosen.push(best);
  }
  return chosen;
}

/**
 * 为单条线索生成话术
 * @param {object} lead 库行
 * @param {object} opts {scene, offer, count, nowMs, providers:['deepseek','ollama','template'], timeoutMs}
 */
async function generateForLead(lead, opts) {
  const o = opts || {};
  const scene = o.scene || 'dm';
  const count = Math.min(3, Number(o.count) || 3);
  const providers = o.providers || ['deepseek', 'ollama', 'template'];
  const attempts = [];
  let chosen = [];
  let provider = 'template';
  let model = '';
  let lastErr = '';

  for (const p of providers) {
    if (p === 'deepseek') {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const r = await callDeepSeek(lead, { scene, offer: o.offer, timeoutMs: o.timeoutMs });
          const picked = pickDiverse(r.scripts, count);
          const sims = pairMaxSim(picked);
          attempts.push({ provider: 'deepseek', attempt, ok: true, n: picked.length, maxPairSim: sims.max });
          if (sims.max <= SIM_THRESHOLD || attempt === 2) {
            chosen = picked; provider = 'deepseek'; model = r.model; break;
          }
        } catch (e) {
          lastErr = String(e && e.message || e);
          attempts.push({ provider: 'deepseek', attempt, ok: false, error: lastErr });
          if (/no-deepseek-key/.test(lastErr)) break;
        }
      }
      if (chosen.length) break;
    } else if (p === 'ollama') {
      try {
        const r = await callOllama(lead, { scene, offer: o.offer, timeoutMs: o.timeoutMs });
        const picked = pickDiverse(r.scripts, count);
        const sims = pairMaxSim(picked);
        attempts.push({ provider: 'ollama', ok: true, n: picked.length, maxPairSim: sims.max });
        chosen = picked; provider = 'ollama'; model = r.model;
        break;
      } catch (e) {
        lastErr = String(e && e.message || e);
        attempts.push({ provider: 'ollama', ok: false, error: lastErr });
      }
    } else if (p === 'template') {
      chosen = templateCandidates(lead, { scene, offer: o.offer, count });
      provider = 'template';
      model = 'rule-engine';
      attempts.push({ provider: 'template', ok: true, n: chosen.length });
      break;
    }
  }

  if (!chosen.length) {
    chosen = templateCandidates(lead, { scene, offer: o.offer, count });
    provider = 'template'; model = 'rule-engine';
  }
  // 长度护栏
  chosen = chosen.map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, count);
  const sims = pairMaxSim(chosen);
  return {
    secUid: lead.sec_uid,
    nickname: lead.nickname,
    scene, provider, model,
    candidates: chosen,
    maxPairSim: sims.max,
    pairs: sims.pairs,
    threshold: SIM_THRESHOLD,
    dedupePass: sims.max <= SIM_THRESHOLD,
    attempts,
    error: lastErr || '',
  };
}

/** 跨线索去重：不同线索之间也不该出现整句重复 */
function crossDedupe(results, threshold) {
  const th = threshold == null ? 0.9 : threshold;
  const seen = [];
  const out = [];
  for (const r of results) {
    const cands = [];
    for (const c of r.candidates) {
      const dup = seen.some(s => jaccard(s, c) >= th);
      if (!dup) { cands.push(c); seen.push(c); }
    }
    out.push(Object.assign({}, r, { candidates: cands, crossDropped: r.candidates.length - cands.length }));
  }
  return out;
}

module.exports = { generateForLead, templateCandidates, jaccard, pairMaxSim, normalize, pickDiverse, crossDedupe, SIM_THRESHOLD, topicOf };
