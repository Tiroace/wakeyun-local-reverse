'use strict';
/**
 * integrity-check.js —— 校验 integrity.json（签名 + 逐文件 sha256）
 *
 * 口径（licsys.js 签发、已实测）：
 *   sig = sign(sha256, JSON.stringify({version, generatedAt, files}))  用 integrity-private.pem
 *   验签用 integrity-public.pem
 *
 * 用法:
 *   node integrity-check.js --dir <app目录>   [--pub <pem>] [--ij <integrity.json 路径>]
 *   node integrity-check.js --asar <a.asar>   [--pub <pem>]     # 直接校验 asar 里的 integrity.json 与被覆盖的文件
 *
 * 退出码: 验签失败 / 任一文件哈希不符 → 3
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const lib = require('./asarlib');

const DEFAULT_PUB = 'D:\\MalLab\\07-keys\\integrity-public.pem';

function main() {
  const argv = process.argv.slice(2);
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dir') o.dir = argv[++i];
    else if (argv[i] === '--asar') o.asar = argv[++i];
    else if (argv[i] === '--pub') o.pub = argv[++i];
    else if (argv[i] === '--ij') o.ij = argv[++i];
  }
  if (!o.dir && !o.asar) { console.log('用法: node integrity-check.js --dir <app目录> | --asar <a.asar> [--pub <pem>]'); process.exitCode = 2; return; }

  const pubPath = o.pub || DEFAULT_PUB;
  const lines = [];
  const say = (s) => { lines.push(s); console.log(s); };
  const problems = [];

  let ijText, getBuf;
  if (o.asar) {
    const doc = lib.readHeader(o.asar);
    const e = lib.readEntry(doc, 'integrity.json');
    if (!e || !e.buf) { say('FAIL  asar 里没有 integrity.json'); process.exitCode = 3; return; }
    ijText = e.buf.toString('utf8');
    getBuf = (rel) => { const x = lib.readEntry(doc, rel); return x && x.buf ? x.buf : null; };
    say('source      = ' + o.asar + ' (asar)');
  } else {
    const p = o.ij || path.join(o.dir, 'integrity.json');
    if (!fs.existsSync(p)) { say('FAIL  找不到 integrity.json: ' + p); process.exitCode = 3; return; }
    ijText = fs.readFileSync(p, 'utf8');
    getBuf = (rel) => { const fp = path.join(o.dir, ...rel.split('/')); return fs.existsSync(fp) ? fs.readFileSync(fp) : null; };
    say('source      = ' + o.dir + ' (dir)');
  }

  let ij;
  try { ij = JSON.parse(ijText); } catch (e) { say('FAIL  integrity.json 不是合法 JSON: ' + e.message); process.exitCode = 3; return; }

  say('publicKey   = ' + pubPath + (fs.existsSync(pubPath) ? '' : '  (缺失!)'));
  say('version     = ' + ij.version + '   generatedAt = ' + ij.generatedAt);
  say('files       = ' + Object.keys(ij.files || {}).length);
  say('');

  // 1) 验签
  const raw = JSON.stringify({ version: ij.version, generatedAt: ij.generatedAt, files: ij.files });
  let sigOk = false;
  if (!fs.existsSync(pubPath)) problems.push('公钥缺失，无法验签');
  else {
    try { sigOk = crypto.verify('sha256', Buffer.from(raw, 'utf8'), fs.readFileSync(pubPath), Buffer.from(ij.sig || '', 'base64')); }
    catch (e) { problems.push('验签异常: ' + e.message); }
  }
  say((sigOk ? 'PASS  ' : 'FAIL  ') + '签名校验（sha256 over JSON.stringify({version,generatedAt,files})）');
  if (!sigOk) problems.push('integrity.json 签名不通过');

  // 2) 逐文件哈希
  say('');
  for (const rel of Object.keys(ij.files || {})) {
    const want = String(ij.files[rel]).toLowerCase();
    const buf = getBuf(rel);
    if (!buf) { say('FAIL  ' + rel.padEnd(34) + ' 文件不存在'); problems.push(rel + ' 缺失'); continue; }
    const got = crypto.createHash('sha256').update(buf).digest('hex');
    const ok = got === want;
    say((ok ? 'PASS  ' : 'FAIL  ') + rel.padEnd(34) + ' size=' + String(buf.length).padStart(8) + ' sha256=' + got.slice(0, 16) + (ok ? '' : ' 期望=' + want.slice(0, 16)));
    if (!ok) problems.push(rel + ' 哈希不符');
  }

  // 3) 提示：integrity.json 没覆盖的文件（改它们不会破坏完整性校验）
  const covered = Object.keys(ij.files || {});
  say('');
  say('未纳入完整性校验的常见可替换文件: ' +
    ['core-remote.js', 'rev-guard.js'].filter((x) => !covered.includes(x)).join(', ') || '(无)');

  say('');
  say('结论: ' + (problems.length === 0 ? 'PASS' : 'FAIL —— ' + problems.join('; ')));

  const outDir = path.join(__dirname, 'evidence');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'integrity-check.txt'), lines.join('\r\n') + '\r\n', 'utf8');
  if (problems.length) process.exitCode = 3;
}

if (require.main === module) main();
