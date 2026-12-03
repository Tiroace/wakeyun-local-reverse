'use strict';
/**
 * asarlib.js —— asar 打包/回读库（纯字节处理，绝不 require 样本代码）
 *
 * 头部布局（对 D:\MalLab\09-deploy\orig-app.asar 实测复核通过）：
 *   [@0 ] u32le = 4                （Chromium Pickle 的第一个 uint32 字段长度常量）
 *   [@4 ] u32le = pickleSize       = 4 + payloadSize
 *   [@8 ] u32le = payloadSize      = 4 + align4(jsonLen)
 *   [@12] u32le = jsonLen          header JSON 的 UTF-8 字节数
 *   [@16] .. json 本体，尾部用 0x00 补齐到 4 字节边界
 *   dataStart = 16 + align4(jsonLen) = 8 + pickleSize
 *   header 里每个非 unpacked 文件的 offset 是相对 dataStart 的字节偏移（原厂写成字符串）
 *
 * 目录节点: { files: { ... } }
 * 文件节点: { size, offset }            打包文件
 *           { size, unpacked: true }    unpacked 文件（不写数据区、不含 offset）
 * 不写 integrity 字段（原厂逐块 SHA256；省略后 Electron 不做块校验，避免偏移基准不一致）
 */
const fs = require('fs');
const path = require('path');

const align4 = (n) => (n + 3) & ~3;

/* ---------------------------------------------------------------- 读取 */

function readHeader(asarPath) {
  const fd = fs.openSync(asarPath, 'r');
  try {
    const st = fs.fstatSync(fd);
    const h = Buffer.alloc(16);
    if (fs.readSync(fd, h, 0, 16, 0) !== 16) throw new Error('头部不足 16 字节');
    const magic = h.readUInt32LE(0);
    if (magic !== 4) throw new Error('不是 asar：@0=' + magic + '（应为 4）');
    const pickleSize = h.readUInt32LE(4);
    const payloadSize = h.readUInt32LE(8);
    const jsonLen = h.readUInt32LE(12);
    if (pickleSize !== 4 + payloadSize) {
      throw new Error('头部不自洽：pickleSize(' + pickleSize + ') != 4+payloadSize(' + (4 + payloadSize) + ')');
    }
    if (payloadSize !== 4 + align4(jsonLen)) {
      throw new Error('头部不自洽：payloadSize(' + payloadSize + ') != 4+align4(jsonLen)(' + (4 + align4(jsonLen)) + ')');
    }
    const dataStart = 16 + align4(jsonLen);
    if (8 + pickleSize !== dataStart) throw new Error('dataStart 两算法不一致');
    const jb = Buffer.alloc(jsonLen);
    if (fs.readSync(fd, jb, 0, jsonLen, 16) !== jsonLen) throw new Error('JSON 读取不足');
    const jsonStr = jb.toString('utf8');
    let header;
    try { header = JSON.parse(jsonStr); } catch (e) { throw new Error('header JSON 解析失败：' + e.message); }
    return { asarPath, fileSize: st.size, magic, pickleSize, payloadSize, jsonLen, dataStart, jsonStr, header, dataLen: st.size - dataStart };
  } finally { fs.closeSync(fd); }
}

const isDirNode = (n) => !!(n && n.files && typeof n.files === 'object');

/** 展平：返回所有文件节点 + 目录节点（路径用 / 分隔） */
function walk(header) {
  const files = [], dirs = [];
  (function rec(node, prefix) {
    for (const name of Object.keys(node.files || {})) {
      const v = node.files[name];
      const p = prefix ? prefix + '/' + name : name;
      if (isDirNode(v)) { dirs.push(p); rec(v, p); }
      else files.push({ path: p, node: v });
    }
  })(header, '');
  return { files, dirs };
}

/** 读 asar 内某个文件的字节（unpacked 需给 unpackedDir） */
function readEntry(doc, rel, opts = {}) {
  const parts = rel.split('/');
  let node = doc.header;
  for (const p of parts) { node = (node.files || {})[p]; if (!node) return null; }
  if (isDirNode(node)) return null;
  if (node.unpacked) {
    if (!opts.unpackedDir) return { unpacked: true, size: node.size, buf: null };
    const fp = path.join(opts.unpackedDir, ...parts);
    return { unpacked: true, size: node.size, buf: fs.existsSync(fp) ? fs.readFileSync(fp) : null, path: fp };
  }
  const buf = Buffer.alloc(Number(node.size));
  const fd = fs.openSync(doc.asarPath, 'r');
  try { fs.readSync(fd, buf, 0, buf.length, doc.dataStart + Number(node.offset)); } finally { fs.closeSync(fd); }
  return { unpacked: false, size: node.size, buf };
}

/* ---------------------------------------------------------------- 校验 */

function verify(asarPath, opts = {}) {
  const doc = readHeader(asarPath);
  const { files, dirs } = walk(doc.header);
  const packed = files.filter((x) => !x.node.unpacked);
  const unpacked = files.filter((x) => !!x.node.unpacked);

  // 1) 数据区覆盖自洽：
  //    · 每个条目必须满足 offset>=0 且 offset+size<=dataLen（越界=读不到字节）
  //    · 允许"去重式共享偏移"（多个字节相同的文件指向同一段），但并集必须无空洞地铺满 [0,dataLen)
  const byOff = packed.slice().sort((a, b) => Number(a.node.offset) - Number(b.node.offset));
  const gaps = [], overflow = [];
  let nullOff = 0, badType = 0, covered = 0, overlapBytes = 0;
  for (const it of byOff) {
    if (it.node.offset === undefined || it.node.offset === null) { nullOff++; continue; }
    if (typeof it.node.offset !== 'string') badType++;
    const off = Number(it.node.offset);
    const size = Number(it.node.size || 0);
    if (off > covered) gaps.push({ path: it.path, expectedAtMost: covered, got: off, gap: off - covered });
    if (off + size > doc.dataLen) overflow.push({ path: it.path, end: off + size, dataLen: doc.dataLen });
    if (off < covered) overlapBytes += Math.min(covered - off, size);
    if (off + size > covered) covered = off + size;
  }
  const coverageErrors = [];
  if (covered !== doc.dataLen) coverageErrors.push({ covered, dataLen: doc.dataLen, diff: doc.dataLen - covered });

  // 2) unpacked 节点不应带 offset
  const unpackedWithOffset = unpacked.filter((x) => x.node.offset !== undefined).map((x) => x.path);

  // 3) 关键条目
  const size = (p) => { const x = files.find((e) => e.path === p); return x ? Number(x.node.size) : null; };
  let pkg = null, pkgErr = null;
  try {
    const r = readEntry(doc, 'package.json');
    if (r && r.buf) pkg = JSON.parse(r.buf.toString('utf8'));
  } catch (e) { pkgErr = e.message; }

  return {
    file: asarPath,
    fileSize: doc.fileSize,
    header: { magic: doc.magic, pickleSize: doc.pickleSize, payloadSize: doc.payloadSize, jsonLen: doc.jsonLen, dataStart: doc.dataStart },
    entries: files.length,
    dirNodes: dirs.length,
    packed: packed.length,
    unpacked_count: unpacked.length,
    unpacked_paths: unpacked.map((x) => x.path),
    main: pkg && pkg.main,
    name: pkg && pkg.name,
    version: pkg && pkg.version,
    package_json_error: pkgErr,
    revguard_size: size('rev-guard.js'),
    core_remote_size: size('core-remote.js'),
    guard_keys_size: size('guard-keys.js'),
    integrity_size: size('integrity.json'),
    main_size: size('main.js'),
    integrity_field_count: files.filter((x) => x.node.integrity).length,
    offset_type_is_string: badType === 0,
    offset_null: nullOff,
    gap_count: gaps.length,
    gaps: gaps.slice(0, 5),
    overflow_count: overflow.length,
    overflow: overflow.slice(0, 5),
    overlap_bytes: overlapBytes,
    coverage: { covered, dataLen: doc.dataLen, complete: covered === doc.dataLen },
    coverage_errors: coverageErrors,
    // 兼容旧字段名（早期版本用 offset_error_count / data_len_errors）
    offset_error_count: gaps.length + overflow.length,
    data_len_errors: coverageErrors,
    unpacked_with_offset: unpackedWithOffset,
    ok: gaps.length === 0 && overflow.length === 0 && coverageErrors.length === 0 && nullOff === 0 && unpackedWithOffset.length === 0 && !!pkg,
  };
}

/* ---------------------------------------------------------------- 打包 */

function listSource(srcDir, opts = {}) {
  const exclude = new Set((opts.exclude || []).map((s) => s.replace(/\\/g, '/')));
  const out = [];
  (function rec(abs, rel) {
    const ents = fs.readdirSync(abs, { withFileTypes: true });
    for (const e of ents) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (exclude.has(r)) continue;
      const a = path.join(abs, e.name);
      if (e.isDirectory()) rec(a, r);
      else if (e.isSymbolicLink()) out.push({ rel: r, abs: null, link: fs.readlinkSync(a), size: 0 });
      else if (e.isFile()) out.push({ rel: r, abs: a, size: fs.statSync(a).size });
    }
  })(srcDir, '');
  return out;
}

/** 由文件清单构建 header 树（键序 = 排序后的顺序；原厂也是排序无关的插入序，不影响有效性） */
function buildHeader(files, unpackSet) {
  const root = { files: {} };
  const sorted = files.slice().sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  for (const f of sorted) {
    const parts = f.rel.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const d = parts[i];
      if (!node.files[d]) node.files[d] = { files: {} };
      node = node.files[d];
    }
    const leaf = parts[parts.length - 1];
    if (f.link) node.files[leaf] = { link: f.link };
    else if (unpackSet.has(f.rel)) node.files[leaf] = { size: f.size, unpacked: true };
    else node.files[leaf] = { size: f.size, offset: '0' };
  }
  return root;
}

/** 决定数据区写入顺序 */
function writeOrder(header, files, opts = {}) {
  const packed = files.filter((f) => !f.link && !opts.unpackSet.has(f.rel));
  if (opts.orderMap) {
    // 按给定 offset 表排序（selftest 用来 1:1 复现原厂偏移）
    const rank = new Map();
    packed.forEach((f) => rank.set(f.rel, opts.orderMap.has(f.rel) ? Number(opts.orderMap.get(f.rel)) : Number.MAX_SAFE_INTEGER));
    return packed.slice().sort((a, b) => rank.get(a.rel) - rank.get(b.rel));
  }
  // 默认：DFS 前序 + 码元排序（确定性）
  const ordered = [];
  (function rec(node, rel) {
    const names = Object.keys(node.files).slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const n of names) {
      const child = node.files[n];
      const p = rel ? rel + '/' + n : n;
      if (isDirNode(child)) rec(child, p);
      else if (!child.unpacked && child.link === undefined) ordered.push(p);
    }
  })(header, '');
  const byRel = new Map(packed.map((f) => [f.rel, f]));
  return ordered.map((p) => byRel.get(p)).filter(Boolean);
}

function orderMapFrom(asarPath) {
  const doc = readHeader(asarPath);
  const { files } = walk(doc.header);
  const m = new Map();
  files.filter((x) => !x.node.unpacked && x.node.offset !== undefined).forEach((x) => m.set(x.path, Number(x.node.offset)));
  return m;
}

/**
 * pack(srcDir, outFile, opts)
 *   opts.unpack     : string[]  必须 unpack 的源相对路径（/ 分隔）
 *   opts.exclude    : string[]  排除的源相对路径
 *   opts.overrides  : { '<相对路径>': '<本机文件绝对路径>' }  用外部文件替换/新增某个条目
 *   opts.orderAsar  : string    按该 asar 的 offset 顺序写数据区（复现偏移）
 *   opts.log        : (s)=>void
 */
function pack(srcDir, outFile, opts = {}) {
  const log = opts.log || (() => {});
  const unpackSet = new Set((opts.unpack || []).map((s) => s.replace(/\\/g, '/')));
  const files = listSource(srcDir, { exclude: opts.exclude });

  // overrides：替换已有条目，或新增源目录里没有的条目
  const ov = opts.overrides || {};
  for (const relRaw of Object.keys(ov)) {
    const rel = relRaw.replace(/\\/g, '/');
    const abs = ov[relRaw];
    if (!fs.existsSync(abs)) throw new Error('override 源文件不存在: ' + abs + '（目标 ' + rel + '）');
    const size = fs.statSync(abs).size;
    const hit = files.find((f) => f.rel === rel);
    if (hit) { hit.abs = abs; hit.size = size; hit.link = undefined; }
    else files.push({ rel, abs, size });
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true });

  const missing = [...unpackSet].filter((u) => !files.some((f) => f.rel === u));
  if (missing.length) throw new Error('unpack 清单里的文件在源目录中不存在：' + missing.join(', '));

  const header = buildHeader(files, unpackSet);
  const order = writeOrder(header, files, { unpackSet, orderMap: opts.orderAsar ? orderMapFrom(opts.orderAsar) : null });

  // 填 offset（字符串，从 0 累加，只对非 unpacked）
  let cursor = 0;
  const seq = [];
  for (const f of order) {
    const parts = f.rel.split('/');
    let node = header;
    for (const p of parts) node = node.files[p];
    node.offset = String(cursor);
    seq.push({ f, offset: cursor });
    cursor += f.size;
  }

  const jsonStr = JSON.stringify(header);
  const jsonBuf = Buffer.from(jsonStr, 'utf8');
  const jsonLen = jsonBuf.length;
  const payloadSize = 4 + align4(jsonLen);
  const pickleSize = 4 + payloadSize;
  const dataStart = 16 + align4(jsonLen);

  const head = Buffer.alloc(dataStart); // 已零初始化，含尾部 4 字节对齐填充
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(pickleSize, 4);
  head.writeUInt32LE(payloadSize, 8);
  head.writeUInt32LE(jsonLen, 12);
  jsonBuf.copy(head, 16);

  const out = fs.openSync(outFile, 'w');
  try {
    fs.writeSync(out, head, 0, head.length, 0);
    let pos = dataStart;
    const CHUNK = 4 * 1024 * 1024;
    const buf = Buffer.alloc(CHUNK);
    for (const it of seq) {
      let left = it.f.size;
      const fdIn = fs.openSync(it.f.abs, 'r');
      try {
        while (left > 0) {
          const n = fs.readSync(fdIn, buf, 0, Math.min(CHUNK, left), null);
          if (n <= 0) throw new Error('短读：' + it.f.rel);
          fs.writeSync(out, buf, 0, n, pos);
          pos += n; left -= n;
        }
      } finally { fs.closeSync(fdIn); }
    }
    // 截断到实际长度（防止残留）
    fs.ftruncateSync(out, pos);
  } finally { fs.closeSync(out); }

  log('packed ' + files.length + ' files (' + (files.length - unpackSet.size) + ' packed / ' + unpackSet.size + ' unpacked), data=' + cursor + 'B jsonLen=' + jsonLen + ' dataStart=' + dataStart + ' total=' + (dataStart + cursor) + 'B');
  return { files, header, jsonLen, dataStart, dataBytes: cursor, unpacked: [...unpackSet], totalSize: dataStart + cursor, outFile };
}

/** 解包到目录（可用于 selftest 的"解包原厂 → 重打"闭环） */
function extract(asarPath, destDir, opts = {}) {
  const doc = readHeader(asarPath);
  const { files, dirs } = walk(doc.header);
  for (const d of dirs) fs.mkdirSync(path.join(destDir, ...d.split('/')), { recursive: true });
  const fd = fs.openSync(asarPath, 'r');
  const buf = Buffer.alloc(4 * 1024 * 1024);
  const written = { packed: 0, unpacked: 0, skippedUnpacked: 0, links: 0 };
  try {
    for (const it of files) {
      const fp = path.join(destDir, ...it.path.split('/'));
      fs.mkdirSync(path.dirname(fp), { recursive: true });
      if (it.node.link !== undefined) { written.links++; continue; }
      if (it.node.unpacked) {
        const src = opts.unpackedDir ? path.join(opts.unpackedDir, ...it.path.split('/')) : null;
        if (src && fs.existsSync(src)) { fs.copyFileSync(src, fp); written.unpacked++; }
        else { written.skippedUnpacked++; }
        continue;
      }
      let left = Number(it.node.size), pos = doc.dataStart + Number(it.node.offset);
      const out = fs.openSync(fp, 'w');
      try {
        while (left > 0) {
          const n = Math.min(left, buf.length);
          const got = fs.readSync(fd, buf, 0, n, pos);
          if (got <= 0) throw new Error('短读：' + it.path);
          fs.writeSync(out, buf, 0, got, null);
          pos += got; left -= got;
        }
        fs.ftruncateSync(out, Number(it.node.size));
      } finally { fs.closeSync(out); }
      written.packed++;
    }
  } finally { fs.closeSync(fd); }
  return { doc, files: files.length, dirs: dirs.length, ...written };
}

module.exports = { align4, readHeader, walk, isDirNode, readEntry, verify, listSource, buildHeader, writeOrder, orderMapFrom, pack, extract };

/* ---------------------------------------------------------------- CLI */
if (require.main === module) {
  const cmd = process.argv[2];
  const a = process.argv[3], b = process.argv[4];
  if (cmd === 'verify') {
    console.log(JSON.stringify(verify(a), null, 2));
  } else if (cmd === 'extract') {
    const r = extract(a, b);
    console.log('extracted ' + r.packed + ' packed, ' + r.unpacked + ' unpacked copied, ' + r.skippedUnpacked + ' unpacked missing, dirs=' + r.dirs);
  } else if (cmd === 'header') {
    const d = readHeader(a);
    console.log(JSON.stringify({ fileSize: d.fileSize, magic: d.magic, pickleSize: d.pickleSize, payloadSize: d.payloadSize, jsonLen: d.jsonLen, dataStart: d.dataStart, dataLen: d.dataLen, reserializeEqual: JSON.stringify(d.header) === d.jsonStr }, null, 2));
  } else {
    console.log('用法: node asarlib.js verify <a.asar> | extract <a.asar> <dir> | header <a.asar>');
  }
}
