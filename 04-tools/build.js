'use strict';
/**
 * build.js —— 生成三个候选 asar 并静态校验（P3）
 *
 *   build-A.asar  离线可启动优先：补丁 app 目录 + core-remote.local.js(本地路由) + 现行 integrity.json + 2 个 unpacked
 *   build-B.asar  抓真实契约优先：同 A，但 core-remote.js 用原厂 5370 字节版（只打包，不发请求）
 *   build-C.asar  最小可运行基准：原厂解包内容，只把 core-fetch-worker.js 换成插桩版（验打包器本身）
 *
 * 打包时用 --override 把外部文件映射进指定相对路径，不复制 60MB 源目录。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const lib = require('./asarlib');

const PACK = __dirname;
const OUT = path.join(PACK, 'build');
const EVID = path.join(PACK, 'evidence');

const APP_PATCHED = 'D:\\MalLab\\09-deploy\\WakeYunPortable\\resources\\app';
const APP_ORIG_EXTRACT = 'D:\\MalLab\\09-deploy\\orig-extract';
const UNPACKED_SRC = 'D:\\MalLab\\08-patched\\resources\\app';           // 含 core-fetch-worker.js / guard.node
const CORE_REMOTE_ORIG = 'D:\\MalLab\\01-extract\\asar\\core-remote.js';  // 原厂 5370B
const CORE_REMOTE_LOCAL = path.join(PACK, 'core', 'core-remote.local.js'); // 本地路由版
const WORKER_INSTR = 'C:\\Users\\Administrator\\Desktop\\新建文件夹 (3)\\wakelab\\core-fetch-worker.instrumented.js';

const UNPACK = ['core-fetch-worker.js', 'guard.node'];

const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

const BUILDS = [
  {
    name: 'build-A.asar',
    purpose: '离线可启动优先（本地路由版 core-remote）',
    src: APP_PATCHED,
    exclude: ['_manifest.txt'],
    unpack: UNPACK,
    overrides: {
      'core-remote.js': CORE_REMOTE_LOCAL,
      'core-fetch-worker.js': path.join(UNPACKED_SRC, 'core-fetch-worker.js'),
      'guard.node': path.join(UNPACKED_SRC, 'guard.node'),
    },
    mustComeFrom: {
      'core-remote.js': CORE_REMOTE_LOCAL,
      'rev-guard.js': path.join(APP_PATCHED, 'rev-guard.js'),
      'guard-keys.js': path.join(APP_PATCHED, 'guard-keys.js'),
      'integrity.json': path.join(APP_PATCHED, 'integrity.json'),
      'main.js': path.join(APP_PATCHED, 'main.js'),
      'core-fetch-worker.js': path.join(UNPACKED_SRC, 'core-fetch-worker.js'),
      'guard.node': path.join(UNPACKED_SRC, 'guard.node'),
    },
  },
  {
    name: 'build-B.asar',
    purpose: '抓真实契约优先（原厂 core-remote 5370B，仅打包不联网）',
    src: APP_PATCHED,
    exclude: ['_manifest.txt'],
    unpack: UNPACK,
    overrides: {
      'core-remote.js': CORE_REMOTE_ORIG,
      'core-fetch-worker.js': path.join(UNPACKED_SRC, 'core-fetch-worker.js'),
      'guard.node': path.join(UNPACKED_SRC, 'guard.node'),
    },
    mustComeFrom: {
      'core-remote.js': CORE_REMOTE_ORIG,
      'rev-guard.js': path.join(APP_PATCHED, 'rev-guard.js'),
      'guard-keys.js': path.join(APP_PATCHED, 'guard-keys.js'),
      'integrity.json': path.join(APP_PATCHED, 'integrity.json'),
      'main.js': path.join(APP_PATCHED, 'main.js'),
    },
  },
  {
    name: 'build-C.asar',
    purpose: '最小可运行基准（原厂解包内容 + 插桩 worker，用来判定打包器本身是否正确）',
    src: APP_ORIG_EXTRACT,
    exclude: [],
    unpack: UNPACK,
    overrides: {
      'core-fetch-worker.js': WORKER_INSTR,
      'guard.node': path.join(UNPACKED_SRC, 'guard.node'),
    },
    mustComeFrom: {
      'core-fetch-worker.js': WORKER_INSTR,
      'guard.node': path.join(UNPACKED_SRC, 'guard.node'),
      'rev-guard.js': path.join(APP_ORIG_EXTRACT, 'rev-guard.js'),
      'core-remote.js': path.join(APP_ORIG_EXTRACT, 'core-remote.js'),
    },
  },
];

function main() {
  const lines = [];
  const out = (s) => { lines.push(s); console.log(s); };
  fs.mkdirSync(EVID, { recursive: true });

  out('=== 三份候选 asar 构建 + 静态校验 ===');
  out('time = ' + new Date().toISOString());

  // 前置：输入文件存在性 + sha256
  out('');
  out('[0] 输入文件');
  const inputs = [
    ['补丁 app 目录', APP_PATCHED], ['原厂解包目录', APP_ORIG_EXTRACT],
    ['unpacked 原件', UNPACKED_SRC], ['原厂 core-remote', CORE_REMOTE_ORIG],
    ['本地路由 core-remote', CORE_REMOTE_LOCAL], ['插桩 worker', WORKER_INSTR],
  ];
  for (const [label, p] of inputs) {
    const exists = fs.existsSync(p);
    out('    ' + (exists ? 'OK  ' : 'MISS') + ' ' + label.padEnd(22) + ' ' + p + (exists && fs.statSync(p).isFile() ? '  size=' + fs.statSync(p).size + ' sha256=' + sha256(p).slice(0, 16) : ''));
  }
  const appFiles = lib.listSource(APP_PATCHED, {}).length;
  const origFiles = lib.listSource(APP_ORIG_EXTRACT, {}).length;
  out('    app 目录文件数(含 _manifest.txt) = ' + appFiles + '；原厂解包目录文件数 = ' + origFiles);

  const results = [];
  for (const b of BUILDS) {
    const outFile = path.join(OUT, b.name);
    out('');
    out('[' + b.name + '] ' + b.purpose);
    out('    src     = ' + b.src);
    out('    unpack  = ' + b.unpack.join(', '));
    out('    exclude = ' + (b.exclude.length ? b.exclude.join(', ') : '(无)'));
    out('    override: ' + Object.keys(b.overrides).map((k) => k + ' <- ' + path.basename(b.overrides[k])).join(' | '));
    const pk = lib.pack(b.src, outFile, { unpack: b.unpack, exclude: b.exclude, overrides: b.overrides, log: (s) => out('    ' + s) });
    const v = lib.verify(outFile);
    const doc = lib.readHeader(outFile);

    // 内容断言：关键条目必须来自预期源文件
    const contentChecks = [];
    for (const rel of Object.keys(b.mustComeFrom || {})) {
      const srcFile = b.mustComeFrom[rel];
      const e = lib.readEntry(doc, rel, { unpackedDir: null });
      const wantSha = sha256(srcFile);
      if (e && e.unpacked) {
        contentChecks.push({ rel, ok: e.size === fs.statSync(srcFile).size, detail: 'unpacked size=' + e.size + ' 期望=' + fs.statSync(srcFile).size + ' src=' + path.basename(srcFile) });
      } else if (e && e.buf) {
        const got = crypto.createHash('sha256').update(e.buf).digest('hex');
        contentChecks.push({ rel, ok: got === wantSha, detail: 'sha256=' + got.slice(0, 16) + ' src=' + path.basename(srcFile) + (got === wantSha ? '' : ' 期望=' + wantSha.slice(0, 16)) });
      } else {
        contentChecks.push({ rel, ok: false, detail: '条目不存在' });
      }
    }
    // rev-guard 语义检查（口径见 evidence/revguard-check.txt）：
    //   补丁版没有删除原混淆体，而是在文件末尾用 module.exports = __safeExports 全覆盖，
    //   所以 "shutdown 字样" 仍在文件里但属于死代码；判定以 __safeExports 覆盖 + 实测 require 结果为准。
    const rg = lib.readEntry(doc, 'rev-guard.js');
    const rgTxt = rg && rg.buf ? rg.buf.toString('utf8') : '';
    const rgChecks = {
      size36619: v.revguard_size === 36619,
      safeExportsPresent: rgTxt.indexOf('__safeExports') >= 0,
      moduleExportsOverridden: /module\.exports\s*=\s*__safeExports/.test(rgTxt),
      patchMarker: rgTxt.indexOf('__MALLAB_REVGUARD_PATCHED__') >= 0,
      bombTextInFile: /shutdown\.exe/.test(rgTxt),           // 死代码，信息项
      removeInstallersText: rgTxt.indexOf('removeDownloadedInstallers') >= 0, // 死代码，信息项
    };

    // 附带产出 <name>.unpacked\ —— 部署时必须与 asar 同目录并列（Electron 从 app.asar.unpacked 读 unpacked 文件）
    const unpackDir = outFile.replace(/\.asar$/i, '') + '.unpacked';
    fs.rmSync(unpackDir, { recursive: true, force: true });
    const unpackedPlaced = [];
    for (const rel of b.unpack) {
      const srcFile = b.overrides[rel] || path.join(b.src, ...rel.split('/'));
      const dst = path.join(unpackDir, ...rel.split('/'));
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(srcFile, dst);
      const hdr = lib.walk(doc.header).files.find((x) => x.path === rel);
      unpackedPlaced.push({ rel, src: srcFile, size: fs.statSync(dst).size, headerSize: hdr ? Number(hdr.node.size) : null, isUnpacked: !!(hdr && hdr.node.unpacked) });
    }

    out('    --- 回读 ---');
    out('    size=' + v.fileSize + '  entries=' + v.entries + '  dirNodes=' + v.dirNodes + '  packed=' + v.packed + '  unpacked=' + v.unpacked_count + ' [' + v.unpacked_paths.join(', ') + ']');
    out('    main=' + v.main + '  name=' + v.name + '  version=' + v.version);
    out('    rev-guard=' + v.revguard_size + '  core-remote=' + v.core_remote_size + '  guard-keys=' + v.guard_keys_size + '  integrity=' + v.integrity_size + '  main.js=' + v.main_size);
    out('    header: jsonLen=' + v.header.jsonLen + ' dataStart=' + v.header.dataStart + ' dataBytes=' + pk.dataBytes + '  空洞/越界=' + v.offset_error_count + '  覆盖=' + v.coverage.covered + '/' + v.coverage.dataLen + '  共享偏移=' + v.overlap_bytes + '  offsetIsString=' + v.offset_type_is_string + '  verify.ok=' + v.ok);
    out('    rev-guard: size36619=' + rgChecks.size36619 + ' __safeExports=' + rgChecks.safeExportsPresent + ' exports覆盖=' + rgChecks.moduleExportsOverridden + ' PATCHED标记=' + rgChecks.patchMarker + ' | shutdown字样(死代码)=' + rgChecks.bombTextInFile);
    out('    unpacked 落盘: ' + unpackDir);
    for (const u of unpackedPlaced) out('      ' + (u.isUnpacked && u.size === u.headerSize ? 'OK  ' : 'BAD ') + u.rel.padEnd(22) + ' size=' + u.size + ' header=' + u.headerSize + ' unpacked标记=' + u.isUnpacked);
    out('    --- 内容来源断言 ---');
    for (const c of contentChecks) out('    ' + (c.ok ? 'PASS  ' : 'FAIL  ') + c.rel.padEnd(22) + ' ' + c.detail);

    const gates = [
      ['main === main.js', v.main === 'main.js'],
      ['unpacked_count === 2', v.unpacked_count === 2],
      ['offset 链合法', v.offset_error_count === 0 && v.offset_null === 0 && v.data_len_errors.length === 0],
      ['verify.ok', v.ok],
      ['内容来源断言全过', contentChecks.every((c) => c.ok)],
      ['rev-guard === 36619(补丁版)', v.revguard_size === 36619],
      ['rev-guard __safeExports 生效', rgChecks.moduleExportsOverridden && rgChecks.patchMarker],
      ['unpacked 落盘且 size 与 header 一致', unpackedPlaced.every((u) => u.isUnpacked && u.size === u.headerSize)],
    ];
    out('    --- 闸门 ---');
    for (const [n, ok] of gates) out('    ' + (ok ? 'PASS  ' : 'FAIL  ') + n);

    results.push({ b, v, pk, doc, contentChecks, rgChecks, gates, pass: gates.every((g) => g[1]) });
  }

  // ---- 汇总表 ----
  out('');
  out('=== 汇总表（file / size / entries / main / rev-guard / core-remote / unpacked / 闸门） ===');
  const hdr = ['file', 'size', 'entries', 'main', 'rev-guard', 'core-remote', 'guard-keys', 'unpacked', 'gate'];
  out(hdr.join('\t'));
  for (const r of results) {
    out([r.b.name, r.v.fileSize, r.v.entries, r.v.main, r.v.revguard_size, r.v.core_remote_size, r.v.guard_keys_size, r.v.unpacked_count, r.pass ? 'PASS' : 'FAIL'].join('\t'));
  }
  out('');
  out('=== 对照基准 ===');
  for (const [label, p] of [['orig-app.asar(原厂)', 'D:\\MalLab\\09-deploy\\orig-app.asar'], ['app-patched.asar(旧补丁)', 'D:\\MalLab\\09-deploy\\app-patched.asar'], ['app-t1\\app-min\\app-clean.asar(旧基准)', 'D:\\MalLab\\09-deploy\\app-t1\\app-min\\app-clean.asar']]) {
    if (!fs.existsSync(p)) { out('  ' + label + ' 不存在，跳过'); continue; }
    try {
      const vv = lib.verify(p);
      out('  ' + label.padEnd(36) + ' size=' + String(vv.fileSize).padStart(9) + ' entries=' + String(vv.entries).padStart(5) + ' main=' + vv.main + ' rev-guard=' + vv.revguard_size + ' core-remote=' + vv.core_remote_size + ' unpacked=' + vv.unpacked_count + ' offsetErr=' + vv.offset_error_count);
    } catch (e) { out('  ' + label + ' 解析失败: ' + e.message); }
  }

  fs.writeFileSync(path.join(EVID, 'builds.txt'), lines.join('\r\n') + '\r\n', 'utf8');
  console.log('\n写入证据: ' + path.join(EVID, 'builds.txt'));

  const allPass = results.every((r) => r.pass);
  if (!allPass) process.exitCode = 5;
  return results;
}

if (require.main === module) main();
module.exports = { main, BUILDS };
