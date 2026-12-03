'use strict';
/**
 * content-check.js —— 逐条目内容对照：asar 里每个文件的字节 vs 参照目录里的同名文件
 *
 * 用法:
 *   node content-check.js <asar> <参照目录> [--extra rel=path]... [--allow rel]...
 *     --extra  参照目录里没有的条目（如 unpacked 原件）从外部文件取
 *     --allow  允许不一致的条目（如本次故意覆盖的 core-remote.js），只报 ALLOW 不报 FAIL
 *
 * 退出码: 有非 allow 的不一致 → 3
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const lib = require('./asarlib');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function main() {
  const argv = process.argv.slice(2);
  const pos = [], extras = {}, allow = new Set();
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--extra') { const kv = argv[++i]; const j = kv.indexOf('='); extras[kv.slice(0, j)] = kv.slice(j + 1); }
    else if (argv[i] === '--allow') allow.add(argv[++i].replace(/\\/g, '/'));
    else pos.push(argv[i]);
  }
  const [asar, refDir] = pos;
  if (!asar || !refDir) { console.log('用法: node content-check.js <asar> <参照目录> [--extra rel=path] [--allow rel]'); process.exitCode = 2; return; }

  const d = lib.readHeader(asar);
  const w = lib.walk(d.header);
  const fd = fs.openSync(asar, 'r');
  const lines = [];
  const say = (s) => { lines.push(s); console.log(s); };

  let ok = 0, mismatch = [], allowed = [], missingRef = [], truncated = 0, unpackedSkipped = 0;
  for (const it of w.files) {
    const rel = it.path;
    if (it.node.unpacked) {
      unpackedSkipped++;
      const src = extras[rel];
      if (!src) continue;
      const hdrSize = Number(it.node.size);
      const srcSize = fs.existsSync(src) ? fs.statSync(src).size : -1;
      if (srcSize !== hdrSize) mismatch.push(rel + ' (unpacked) header=' + hdrSize + ' src=' + srcSize);
      else if (allow.has(rel)) allowed.push(rel + ' (unpacked) 与参照不同但已 allow');
      else ok++;
      continue;
    }
    const fp = path.join(refDir, ...rel.split('/'));
    let refBuf = null;
    if (fs.existsSync(fp)) refBuf = fs.readFileSync(fp);
    else if (extras[rel] && fs.existsSync(extras[rel])) refBuf = fs.readFileSync(extras[rel]);
    if (!refBuf) { missingRef.push(rel); continue; }
    const size = Number(it.node.size);
    const start = d.dataStart + Number(it.node.offset);
    const avail = Math.max(0, Math.min(size, d.fileSize - start));
    if (avail < size) truncated++;
    const buf = Buffer.alloc(avail);
    if (avail > 0) fs.readSync(fd, buf, 0, avail, start);
    if (sha(buf) === sha(refBuf)) ok++;
    else if (allow.has(rel)) allowed.push(rel + ' 内容与参照不同（已 allow，预期覆盖）');
    else mismatch.push(rel + ' asar=' + sha(buf).slice(0, 12) + ' ref=' + sha(refBuf).slice(0, 12));
  }
  fs.closeSync(fd);

  say('asar        = ' + asar);
  say('参照目录    = ' + refDir);
  say('条目总数    = ' + w.files.length + '（unpacked ' + unpackedSkipped + '）');
  say('内容一致    = ' + ok);
  say('结构截断    = ' + truncated);
  say('无参照      = ' + missingRef.length + (missingRef.length ? ' → ' + missingRef.slice(0, 5).join(', ') : ''));
  say('已 allow    = ' + allowed.length);
  allowed.forEach((a) => say('  ALLOW ' + a));
  say('内容不一致  = ' + mismatch.length);
  mismatch.slice(0, 15).forEach((m) => say('  FAIL  ' + m));
  if (mismatch.length > 15) say('  … 其余 ' + (mismatch.length - 15) + ' 条省略');
  const pass = mismatch.length === 0 && truncated === 0;
  say('判定        = ' + (pass ? 'PASS' : 'FAIL'));

  const outDir = path.join(__dirname, 'evidence');
  fs.mkdirSync(outDir, { recursive: true });
  const tag = path.basename(asar).replace(/\.asar$/i, '');
  fs.writeFileSync(path.join(outDir, 'content-check-' + tag + '.txt'), lines.join('\r\n') + '\r\n', 'utf8');
  if (!pass) process.exitCode = 3;
}

if (require.main === module) main();
