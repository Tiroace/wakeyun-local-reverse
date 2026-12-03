'use strict';
/**
 * mkasar.js —— 按实测头部布局把目录打包成 asar，并立即回读校验
 *
 * 用法：
 *   node mkasar.js --src <目录> --out <输出.asar> [--unpack a.js,b.node] [--exclude x.txt]
 *                  [--order-asar <参考.asar>]   # 按参考 asar 的 offset 顺序写数据区（1:1 复现偏移）
 *                  [--expect-main main.js] [--expect <rel>=<size>]... [--json]
 *
 * 布局：[@0]=4 [@4]=pickleSize=4+payloadSize [@8]=payloadSize=4+align4(jsonLen)
 *       [@12]=jsonLen [@16..]=JSON（0x00 补齐到 4 字节） dataStart=16+align4(jsonLen)
 * 节点：目录 {files:{...}}；打包文件 {size, offset:"字符串"}；unpacked 文件 {size, unpacked:true}（无 offset，不写数据区）
 * 不写 integrity 字段。
 */
const fs = require('fs');
const path = require('path');
const lib = require('./asarlib');

function parseArgv(argv) {
  const o = { unpack: [], exclude: [], expect: {}, overrides: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nxt = () => argv[++i];
    if (a === '--src') o.src = nxt();
    else if (a === '--out') o.out = nxt();
    else if (a === '--unpack') o.unpack = String(nxt()).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--exclude') o.exclude = String(nxt()).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--override') { const kv = String(nxt()); const i2 = kv.indexOf('='); o.overrides[kv.slice(0, i2)] = kv.slice(i2 + 1); }
    else if (a === '--order-asar') o.orderAsar = nxt();
    else if (a === '--expect-main') o.expectMain = nxt();
    else if (a === '--expect') { const kv = String(nxt()); const i2 = kv.lastIndexOf('='); o.expect[kv.slice(0, i2)] = Number(kv.slice(i2 + 1)); }
    else if (a === '--json') o.json = true;
    else if (a === '--quiet') o.quiet = true;
    else throw new Error('未知参数: ' + a);
  }
  if (!o.src || !o.out) throw new Error('必须给 --src 与 --out');
  return o;
}

function main() {
  const o = parseArgv(process.argv.slice(2));
  const t0 = Date.now();
  const src = path.resolve(o.src);
  const out = path.resolve(o.out);
  if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) throw new Error('源目录不存在: ' + src);
  fs.mkdirSync(path.dirname(out), { recursive: true });

  const lines = [];
  const log = (s) => { lines.push(s); if (!o.json && !o.quiet) console.log(s); };

  const pk = lib.pack(src, out, { unpack: o.unpack, exclude: o.exclude, overrides: o.overrides, orderAsar: o.orderAsar, log });

  // ---- 立即回读校验 ----
  const v = lib.verify(out);
  const checks = [];
  const chk = (name, ok, detail) => { checks.push({ name, ok, detail }); };

  chk('header.selfConsistent', v.header.pickleSize === 4 + v.header.payloadSize && v.header.payloadSize === 4 + lib.align4(v.header.jsonLen), JSON.stringify(v.header));
  chk('entries.count', v.entries === pk.files.length, '读回 ' + v.entries + ' / 源 ' + pk.files.length);
  chk('unpacked.count', v.unpacked_count === pk.unpacked.length, '读回 ' + v.unpacked_count + ' / 期望 ' + pk.unpacked.length + ' [' + v.unpacked_paths.join(',') + ']');
  chk('unpacked.noOffset', v.unpacked_with_offset.length === 0, v.unpacked_with_offset.join(',') || 'none');
  chk('offset.chain', v.offset_error_count === 0 && v.offset_null === 0, '空洞/越界 ' + v.offset_error_count + ' 处, 缺 offset ' + v.offset_null + ' 个');
  chk('data.coverage', v.coverage.complete, '覆盖 ' + v.coverage.covered + ' / dataLen ' + v.coverage.dataLen + '（共享偏移 ' + v.overlap_bytes + ' B）');
  chk('offset.typeString', v.offset_type_is_string, 'offset 全部为字符串');
  chk('data.length', v.data_len_errors.length === 0, JSON.stringify(v.data_len_errors));
  chk('file.size', v.fileSize === pk.totalSize, v.fileSize + ' / 期望 ' + pk.totalSize);
  chk('package.json', !!v.main, 'main=' + v.main + ' name=' + v.name + ' version=' + v.version);
  if (o.expectMain) chk('main.value', v.main === o.expectMain, 'main=' + v.main + ' 期望 ' + o.expectMain);
  for (const rel of Object.keys(o.expect)) {
    const got = lib.walk(lib.readHeader(out).header).files.find((x) => x.path === rel);
    const gs = got ? Number(got.node.size) : null;
    chk('size:' + rel, gs === o.expect[rel], '实际 ' + gs + ' 期望 ' + o.expect[rel]);
  }
  chk('no.integrity', v.integrity_field_count === 0, 'integrity 字段 ' + v.integrity_field_count + ' 个');

  const failed = checks.filter((c) => !c.ok);
  if (o.json) {
    console.log(JSON.stringify({
      src, out, size: v.fileSize, entries: v.entries, dirNodes: v.dirNodes, packed: v.packed,
      unpacked_count: v.unpacked_count, unpacked_paths: v.unpacked_paths,
      main: v.main, revguard_size: v.revguard_size, core_remote_size: v.core_remote_size, guard_keys_size: v.guard_keys_size,
      jsonLen: v.header.jsonLen, dataStart: v.header.dataStart, dataBytes: pk.dataBytes,
      checks, ok: failed.length === 0, ms: Date.now() - t0,
    }, null, 2));
  } else {
    console.log('--- 回读校验 ---');
    for (const c of checks) console.log((c.ok ? 'PASS  ' : 'FAIL  ') + c.name.padEnd(24) + ' ' + c.detail);
    console.log('--- 汇总 ---');
    console.log('out=' + out);
    console.log('size=' + v.fileSize + ' entries=' + v.entries + ' dirNodes=' + v.dirNodes + ' unpacked=' + v.unpacked_count + ' main=' + v.main);
    console.log('rev-guard=' + v.revguard_size + ' core-remote=' + v.core_remote_size + ' guard-keys=' + v.guard_keys_size);
    console.log('checks: ' + (checks.length - failed.length) + '/' + checks.length + ' PASS, ms=' + (Date.now() - t0));
  }
  if (failed.length) { console.error('回读校验失败: ' + failed.map((f) => f.name).join(', ')); process.exitCode = 3; }
  return { pk, v, checks };
}

if (require.main === module) main();
module.exports = { main, parseArgv };
