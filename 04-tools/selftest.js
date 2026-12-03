'use strict';
/**
 * selftest.js —— 打包器自检：原厂 asar 解包 → 用 mkasar.js 重打 → 逐文件比对
 *
 * 判定口径（P4）：
 *   C1 条目结构：路径集合 100% 相同（文件 + 目录节点）
 *   C2 大小：每个条目 size 100% 相同
 *   C3 内容：每个条目字节 sha256 100% 相同
 *   C4 偏移：按原厂写入顺序重打时偏移 100% 相同（--order-asar）
 *   C5 头部：省略 integrity 后头部仍自洽，dataStart/dataLen 与原厂一致
 *   C6 默认顺序（不指定 --order-asar）也能产出偏移链自洽的合法 asar（偏移不同是允许的）
 *
 * 用法: node selftest.js [原厂asar] [unpackedDir]
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const lib = require('./asarlib');

const PACK = __dirname;
const BUILD = path.join(PACK, 'build');
const EVID = path.join(PACK, 'evidence');

function sha(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

function main() {
  const orig = path.resolve(process.argv[2] || 'D:\\MalLab\\09-deploy\\orig-app.asar');
  // unpacked 原件来源（原 asar 不带这两份，必须外部提供）
  const unpackCandidates = (process.argv[3] ? [process.argv[3]] : [
    'D:\\MalLab\\08-patched\\resources\\app',
    'D:\\MalLab\\02-backup\\Desktop_20261202_1747\\AI截留\\证据_20261202_1623\\wkrt_full',
    'D:\\MalLab\\09-deploy\\app-patched.asar.unpacked',
  ]);
  const lines = [];
  const out = (s) => { lines.push(s); console.log(s); };
  const ts = () => new Date().toISOString();

  out('=== asar 打包器自检 selftest ===');
  out('time   = ' + ts());
  out('orig   = ' + orig);
  out('node   = ' + process.version);

  const doc = lib.readHeader(orig);
  const w = lib.walk(doc.header);
  out('');
  out('[1] 原厂 asar 头部（客观字节）');
  out('    fileSize    = ' + doc.fileSize);
  out('    magic@0     = ' + doc.magic);
  out('    pickleSize@4= ' + doc.pickleSize + '  (4+payloadSize=' + (4 + doc.payloadSize) + ')');
  out('    payloadSize@8=' + doc.payloadSize + '  (4+align4(jsonLen)=' + (4 + lib.align4(doc.jsonLen)) + ')');
  out('    jsonLen@12  = ' + doc.jsonLen + '  align4=' + lib.align4(doc.jsonLen));
  out('    dataStart   = ' + doc.dataStart + '  (16+align4(jsonLen) / 8+pickleSize 双算法一致)');
  out('    dataLen     = ' + doc.dataLen);
  out('    entries     = ' + w.files.length + '  dirNodes=' + w.dirs.length);
  out('    unpacked    = ' + w.files.filter((x) => x.node.unpacked).map((x) => x.path + '(' + x.node.size + 'B)').join(', '));
  out('    integrity   = ' + w.files.filter((x) => x.node.integrity).length + ' 个条目带逐块 SHA256');
  out('    header JSON 重序列化一致 = ' + (JSON.stringify(doc.header) === doc.jsonStr));

  // ---- 解包 ----
  const srcDir = path.join(BUILD, 'selftest-src');
  fs.rmSync(srcDir, { recursive: true, force: true });
  out('');
  out('[2] 解包原厂 asar → ' + srcDir);
  const ex = lib.extract(orig, srcDir);
  out('    packed=' + ex.packed + ' unpacked(copied)=' + ex.unpacked + ' unpacked(缺失)=' + ex.skippedUnpacked + ' dirs=' + ex.dirs);

  // 补齐 unpacked 原件
  const unpackedRel = w.files.filter((x) => x.node.unpacked).map((x) => x.path);
  const filled = [];
  for (const rel of unpackedRel) {
    const dst = path.join(srcDir, ...rel.split('/'));
    if (fs.existsSync(dst)) continue;
    for (const cand of unpackCandidates) {
      const sp = path.join(cand, ...rel.split('/'));
      if (fs.existsSync(sp) && fs.statSync(sp).size === Number(w.files.find((x) => x.path === rel).node.size)) {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(sp, dst);
        filled.push(rel + ' <- ' + sp);
        break;
      }
    }
  }
  out('    unpacked 原件补齐: ' + (filled.length ? filled.join(' | ') : '无需补齐'));
  for (const rel of unpackedRel) {
    const dst = path.join(srcDir, ...rel.split('/'));
    const want = Number(w.files.find((x) => x.path === rel).node.size);
    const got = fs.existsSync(dst) ? fs.statSync(dst).size : -1;
    out('    check ' + rel + ' size=' + got + ' 期望=' + want + ' => ' + (got === want ? 'OK' : 'MISMATCH'));
  }

  // ---- 重打（复现偏移） ----
  const outExact = path.join(BUILD, 'selftest-exact.asar');
  out('');
  out('[3] 重打（--order-asar 复现原厂写入顺序）→ ' + outExact);
  const pkExact = lib.pack(srcDir, outExact, { unpack: unpackedRel, orderAsar: orig, log: (s) => out('    ' + s) });
  const vExact = lib.verify(outExact);

  // ---- 重打（默认顺序） ----
  const outAsc = path.join(BUILD, 'selftest-asc.asar');
  out('');
  out('[4] 重打（默认 DFS 码元顺序）→ ' + outAsc);
  const pkAsc = lib.pack(srcDir, outAsc, { unpack: unpackedRel, log: (s) => out('    ' + s) });
  const vAsc = lib.verify(outAsc);

  // ---- 逐条目比对 ----
  function compare(label, asarPath) {
    const d = lib.readHeader(asarPath);
    const ww = lib.walk(d.header);
    const origMap = new Map(w.files.map((x) => [x.path, x.node]));
    const newMap = new Map(ww.files.map((x) => [x.path, x.node]));
    const onlyOrig = [...origMap.keys()].filter((k) => !newMap.has(k));
    const onlyNew = [...newMap.keys()].filter((k) => !origMap.has(k));
    // 每个 asar 只开一次 fd，逐条目 seek 读取（避免上万次 open/close）
    const fdOrig = fs.openSync(orig, 'r');
    const fdNew = fs.openSync(asarPath, 'r');
    const buf = Buffer.alloc(4 * 1024 * 1024);
    function hashEntry(fd, doc, node) {
      const h = crypto.createHash('sha256');
      let left = Number(node.size), pos = doc.dataStart + Number(node.offset);
      while (left > 0) {
        const n = Math.min(left, buf.length);
        const got = fs.readSync(fd, buf, 0, n, pos);
        if (got <= 0) break;
        h.update(buf.slice(0, got));
        pos += got; left -= got;
      }
      return h.digest('hex');
    }
    let sizeOk = 0, sizeBad = [], offOk = 0, offBad = [], hashOk = 0, hashBad = [];
    const packedTotal = w.files.filter((x) => !x.node.unpacked).length;
    try {
      for (const [p, o] of origMap) {
        const n = newMap.get(p);
        if (!n) continue;
        if (Number(o.size) === Number(n.size)) sizeOk++;
        else sizeBad.push(p + ' orig=' + o.size + ' new=' + n.size);
        const ou = !!o.unpacked, nu = !!n.unpacked;
        if (ou !== nu) sizeBad.push(p + ' unpacked 标记不一致 orig=' + ou + ' new=' + nu);
        if (!ou && !nu) {
          if (String(o.offset) === String(n.offset)) offOk++;
          else offBad.push(p + ' orig=' + o.offset + ' new=' + n.offset);
          const ho = hashEntry(fdOrig, doc, o);
          const hn = hashEntry(fdNew, d, n);
          if (ho === hn) hashOk++;
          else hashBad.push(p);
        }
      }
    } finally { fs.closeSync(fdOrig); fs.closeSync(fdNew); }
    const dirsOrig = new Set(w.dirs), dirsNew = new Set(ww.dirs);
    const dirOnlyOrig = [...dirsOrig].filter((x) => !dirsNew.has(x));
    const dirOnlyNew = [...dirsNew].filter((x) => !dirsOrig.has(x));
    out('');
    out('    [' + label + '] 文件条目: 原厂 ' + origMap.size + ' / 新 ' + newMap.size + ' | 仅原厂 ' + onlyOrig.length + ' | 仅新 ' + onlyNew.length);
    out('    [' + label + '] size 一致: ' + sizeOk + '/' + origMap.size + (sizeBad.length ? ' | 不一致: ' + sizeBad.slice(0, 3).join('; ') : ''));
    out('    [' + label + '] offset 一致: ' + offOk + '/' + packedTotal + (offBad.length ? ' | 前3处不一致: ' + offBad.slice(0, 3).join('; ') : ''));
    out('    [' + label + '] 内容 sha256 一致: ' + hashOk + '/' + packedTotal + (hashBad.length ? ' | 不一致: ' + hashBad.slice(0, 3).join('; ') : ''));
    out('    [' + label + '] 目录节点: 原厂 ' + dirsOrig.size + ' / 新 ' + dirsNew.size + ' | 仅原厂 ' + dirOnlyOrig.length + ' | 仅新 ' + dirOnlyNew.length);
    out('    [' + label + '] 头部: dataStart=' + d.dataStart + '(原厂 ' + doc.dataStart + ') dataLen=' + d.dataLen + '(原厂 ' + doc.dataLen + ') integrity 字段=' + ww.files.filter((x) => x.node.integrity).length);
    out('    [' + label + '] verify.ok=' + lib.verify(asarPath).ok + ' 文件大小=' + d.fileSize);
    return { onlyOrig, onlyNew, sizeBad, offBad, hashBad, dirOnlyOrig, dirOnlyNew, newMap, origMap };
  }

  out('');
  out('[5] 逐条目比对');
  const cExact = compare('精确顺序', outExact);
  const cAsc = compare('默认顺序', outAsc);

  // ---- 判定 ----
  const packedCount = w.files.length - unpackedRel.length;

  // 数据区整体字节比对（精确顺序重打：dataStart 之后必须逐字节相同）
  function regionSha(file) {
    const d = lib.readHeader(file);
    const h = crypto.createHash('sha256');
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(4 * 1024 * 1024);
    let pos = d.dataStart, left = d.dataLen;
    while (left > 0) {
      const n = Math.min(left, buf.length);
      const got = fs.readSync(fd, buf, 0, n, pos);
      if (got <= 0) break;
      h.update(buf.slice(0, got));
      pos += got; left -= got;
    }
    fs.closeSync(fd);
    return { sha: h.digest('hex'), len: d.dataLen };
  }
  const regOrig = regionSha(orig), regExact = regionSha(outExact);

  // 头部语义等价：原厂 header 去掉 integrity / offset 类型归一 后与我的 header 深度比较（忽略键序）
  function normalize(node) {
    const outN = {};
    for (const k of Object.keys(node).sort()) {
      if (k === 'integrity') continue;
      const v = node[k];
      if (k === 'files' && v && typeof v === 'object') {
        const kids = {};
        for (const n of Object.keys(v).sort()) kids[n] = normalize(v[n]);
        outN[k] = kids;
      } else if (k === 'offset') outN[k] = String(v);
      else if (k === 'size') outN[k] = Number(v);
      else outN[k] = v;
    }
    return outN;
  }
  const hOrigN = JSON.stringify(normalize(doc.header));
  const hExactN = JSON.stringify(normalize(lib.readHeader(outExact).header));
  const headerSemanticEqual = hOrigN === hExactN;

  const verdict = [];
  verdict.push(['C1 条目路径集合一致(精确)', cExact.onlyOrig.length === 0 && cExact.onlyNew.length === 0]);
  verdict.push(['C1\' 条目路径集合一致(默认)', cAsc.onlyOrig.length === 0 && cAsc.onlyNew.length === 0]);
  verdict.push(['C2 全部 size 一致', cExact.sizeBad.length === 0 && cAsc.sizeBad.length === 0]);
  verdict.push(['C3 全部内容 sha256 一致', cExact.hashBad.length === 0 && cAsc.hashBad.length === 0]);
  verdict.push(['C4 偏移 100% 复现(精确顺序 ' + packedCount + '/' + packedCount + ')', cExact.offBad.length === 0]);
  verdict.push(['C5 数据区长度与整体字节一致(sha256 ' + regExact.sha.slice(0, 16) + '…)', regExact.len === regOrig.len && regExact.sha === regOrig.sha]);
  verdict.push(['C6 默认顺序产出的 asar 自身偏移链合法', vAsc.ok]);
  verdict.push(['C7 目录节点一致', cExact.dirOnlyOrig.length === 0 && cExact.dirOnlyNew.length === 0]);
  verdict.push(['C8 头部语义等价（去 integrity、忽略键序后与原厂 header 完全一致）', headerSemanticEqual]);

  out('');
  out('=== 判定 ===');
  let allPass = true;
  for (const [name, ok] of verdict) { if (!ok) allPass = false; out((ok ? 'PASS  ' : 'FAIL  ') + name); }
  out('');
  out('说明: dataStart 必然比原厂小（原厂 header 含 5221 条逐块 SHA256，占 ' + (doc.jsonLen - 273877) + ' 字节），');
  out('      这是"省略 integrity"的预期结果；数据区整体字节与原厂逐字节相同，文件内容与偏移都不受影响。');
  out('');
  out('结论: ' + (allPass
    ? '打包器能完整复现原厂 asar 的条目结构、大小、内容与偏移（仅省略 integrity 字段与头部 JSON 键序不同，二者不影响 Electron 读取）。'
    : '存在未通过项，见上。'));

  out('');
  out('=== 关键数字汇总 ===');
  out('原厂:  entries=' + w.files.length + ' packed=' + packedCount + ' unpacked=' + unpackedRel.length + ' dirs=' + w.dirs.length + ' jsonLen=' + doc.jsonLen + ' dataStart=' + doc.dataStart + ' dataLen=' + doc.dataLen + ' fileSize=' + doc.fileSize);
  out('精确:  entries=' + vExact.entries + ' packed=' + vExact.packed + ' unpacked=' + vExact.unpacked_count + ' dirs=' + vExact.dirNodes + ' jsonLen=' + vExact.header.jsonLen + ' dataStart=' + vExact.header.dataStart + ' fileSize=' + vExact.fileSize + ' offsetErr=' + vExact.offset_error_count);
  out('默认:  entries=' + vAsc.entries + ' packed=' + vAsc.packed + ' unpacked=' + vAsc.unpacked_count + ' dirs=' + vAsc.dirNodes + ' jsonLen=' + vAsc.header.jsonLen + ' dataStart=' + vAsc.header.dataStart + ' fileSize=' + vAsc.fileSize + ' offsetErr=' + vAsc.offset_error_count);

  fs.mkdirSync(EVID, { recursive: true });
  const evf = path.join(EVID, 'selftest.txt');
  fs.writeFileSync(evf, lines.join('\r\n') + '\r\n', 'utf8');
  console.log('\n写入证据: ' + evf);
  if (!allPass) process.exitCode = 4;
}

if (require.main === module) main();
