/**
 * 环境与密钥：从 C:\Users\Administrator\.dsh\.env 读取，不回显明文。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const ENV_CANDIDATES = [
  'C:\\Users\\Administrator\\.dsh\\.env',
  path.join(os.homedir(), '.dsh', '.env'),
];

let cached = null;

function parseEnvFile(file) {
  const out = {};
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { return out; }
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i <= 0) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[k] = v;
  }
  return out;
}

function loadEnv() {
  if (cached) return cached;
  const merged = {};
  for (const f of ENV_CANDIDATES) {
    if (fs.existsSync(f)) Object.assign(merged, parseEnvFile(f));
  }
  // 进程环境变量优先级最高
  for (const k of Object.keys(process.env)) if (process.env[k]) merged[k] = process.env[k];
  cached = merged;
  return cached;
}

function get(key, def) {
  const v = loadEnv()[key];
  return (v === undefined || v === '') ? (def === undefined ? '' : def) : v;
}

function mask(v) {
  const s = String(v || '');
  if (!s) return '';
  if (s.length <= 8) return '***';
  return s.slice(0, 4) + '***' + s.slice(-2) + `(${s.length})`;
}

/** 当前可用的 LLM 提供方（不联网探测，只做配置判定） */
function llmStatus() {
  const d = get('CORP_DEEPSEEK_API_KEY');
  const o = get('OLLAMA_API_KEY');
  return {
    deepseek: { configured: !!d, key: mask(d), base: get('DEEPSEEK_BASE_URL', 'https://api.deepseek.com'), model: get('DEEPSEEK_MODEL', 'deepseek-chat') },
    ollama: { configured: !!o, key: mask(o), base: get('OLLAMA_BASE_URL', 'http://127.0.0.1:11434'), model: get('OLLAMA_MODEL', 'qwen2.5:7b') },
    textProviderOrder: [d ? 'deepseek' : null, o ? 'ollama' : null, 'template'].filter(Boolean),
  };
}

module.exports = { loadEnv, get, mask, llmStatus, ENV_CANDIDATES };
