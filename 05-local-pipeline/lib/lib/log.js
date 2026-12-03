/**
 * 日志与证据落盘（UTF-8，无 BOM）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('./paths');

function writeUtf8(file, text) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch (e) {}
  fs.writeFileSync(file, text, { encoding: 'utf8' });
}

function writeJson(file, obj) { writeUtf8(file, JSON.stringify(obj, null, 2)); }

function readJson(file, def) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return def; }
}

function createLogger(name, opts) {
  const o = opts || {};
  const logFile = o.file || path.join(P.RUNS, `${name}-${P.stamp()}.log`);
  const lines = [];
  const push = (level, msg, extra) => {
    const line = `[${P.ts()}] [${level}] ${msg}` + (extra === undefined ? '' : ' ' + safeJson(extra));
    lines.push(line);
    if (o.echo !== false) {
      const fn = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.log;
      fn(line);
    }
  };
  const api = {
    file: logFile,
    lines,
    info: (m, e) => push('INFO', m, e),
    warn: (m, e) => push('WARN', m, e),
    error: (m, e) => push('ERROR', m, e),
    step: (m, e) => push('STEP', m, e),
    flush() { writeUtf8(logFile, lines.join('\n') + '\n'); return logFile; },
  };
  return api;
}

function safeJson(x) {
  try { return typeof x === 'string' ? x : JSON.stringify(x); } catch (e) { return String(x); }
}

module.exports = { writeUtf8, writeJson, readJson, createLogger };
