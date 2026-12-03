/**
 * 路径与目录约定（全部绝对路径，UTF-8）
 * 所有产物落在 wakelab/local 下，不触碰虚拟机 / D:\VM / %TEMP%\wkrt
 */
'use strict';
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const EVIDENCE = path.join(ROOT, 'evidence');
const DATA = path.join(ROOT, 'data');
const RUNS = path.join(ROOT, 'runs');
const PROFILES = path.join(ROOT, 'profiles');
const VENDOR = path.join(ROOT, 'vendor');

// 原程序零件库（只读复用，不修改）
const APP_SRC = 'D:\\MalLab\\09-deploy\\WakeYunPortable\\resources\\app';
const APP_MODULES = path.join(APP_SRC, 'node_modules');
// 去混淆源码（参考）
const APP_DEOB = 'D:\\MalLab\\01-extract\\asar';

function ensureDirs() {
  for (const d of [EVIDENCE, DATA, RUNS, PROFILES, VENDOR]) {
    try { fs.mkdirSync(d, { recursive: true }); } catch (e) {}
  }
}

function ts(d) {
  const x = d ? new Date(d) : new Date();
  const p = n => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())} ${p(x.getHours())}:${p(x.getMinutes())}:${p(x.getSeconds())}`;
}
function iso(d) { return (d ? new Date(d) : new Date()).toISOString(); }
function stamp() {
  const x = new Date(); const p = n => String(n).padStart(2, '0');
  return `${x.getFullYear()}${p(x.getMonth() + 1)}${p(x.getDate())}-${p(x.getHours())}${p(x.getMinutes())}${p(x.getSeconds())}`;
}

const DB_FILE = path.join(DATA, 'wakelab.db');
const RATE_FILE = path.join(DATA, 'ratelimit.json');
const CHECKPOINT_FILE = path.join(DATA, 'collect-checkpoint.json');
const SCRIPT_CACHE = path.join(DATA, 'script-cache.json');

module.exports = {
  ROOT, EVIDENCE, DATA, RUNS, PROFILES, VENDOR,
  APP_SRC, APP_MODULES, APP_DEOB,
  DB_FILE, RATE_FILE, CHECKPOINT_FILE, SCRIPT_CACHE,
  ensureDirs, ts, iso, stamp,
};
