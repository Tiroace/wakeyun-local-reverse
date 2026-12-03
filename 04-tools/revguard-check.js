'use strict';
/**
 * revguard-check.js —— 核对被打进 asar 的 rev-guard.js 是不是"补丁版且安全面生效"
 *
 * 补丁版的实现方式（重要）：原混淆体**没有删除**，而是在文件末尾用
 *   module.exports = __safeExports;  globalThis.__MALLAB_REVGUARD_PATCHED__ = true;
 * 把整个模块导出覆盖掉。所以：
 *   · "文件里还有 shutdown.exe 字样" ≠ 炸弹还能触发（那是死代码）
 *   · 判定要看：size==36619 + module.exports 被覆盖 + PATCHED 标记 + 实测 require 结果
 *
 * 用法:
 *   node revguard-check.js --asar build\build-A.asar        # 从 asar 取文件检查（推荐）
 *   node revguard-check.js --file <rev-guard.js> [--require]  # 直接查文件；--require 会真的 require 它
 *
 * 退出码: 不安全/不是补丁版 → 4
 */
const fs = require('fs');
const path = require('path');
const lib = require('./asarlib');

async function analyze(label, buf, doRequire) {
  const txt = buf.toString('utf8');
  const r = {
    label,
    size: buf.length,
    isPatchedSize: buf.length === 36619,
    originalSize: buf.length === 35200,
    hasSafeExports: txt.indexOf('__safeExports') >= 0,
    exportsOverridden: /module\.exports\s*=\s*__safeExports/.test(txt),
    patchMarker: txt.indexOf('__MALLAB_REVGUARD_PATCHED__') >= 0,
    // 死代码标记（信息项，不是失败项）
    deadCode_shutdown: /shutdown\.exe/.test(txt),
    deadCode_removeInstallers: /function\s+removeDownloadedInstallers/.test(txt),
    deadCode_scheduleCleanup: /function\s+scheduleProductCleanup/.test(txt),
    exports: null,
    calls: null,
    required: false,
  };
  if (doRequire) {
    const tmp = path.join(__dirname, 'build', '_revguard_under_test.js');
    fs.mkdirSync(path.join(__dirname, 'build'), { recursive: true });
    fs.writeFileSync(tmp, buf);
    delete require.cache[require.resolve(tmp)];
    try {
      const m = require(tmp);
      r.required = true;
      r.exports = Object.keys(m);
      r.calls = {};
      for (const k of Object.keys(m)) {
        try { r.calls[k] = await m[k](); } catch (e) { r.calls[k] = 'THREW:' + e.message; }
      }
      r.patchedGlobal = globalThis.__MALLAB_REVGUARD_PATCHED__ === true;
    } catch (e) {
      r.requireError = e.message;
    } finally {
      try { fs.unlinkSync(tmp); } catch (e) { }
    }
  }
  r.safe = r.isPatchedSize && r.exportsOverridden && r.patchMarker && (!doRequire || (r.required && r.patchedGlobal));
  return r;
}

async function main() {
  const argv = process.argv.slice(2);
  const out = [];
  const say = (s) => { out.push(s); console.log(s); };
  let results = [];

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--asar') {
      const asar = argv[++i];
      const d = lib.readHeader(asar);
      const e = lib.readEntry(d, 'rev-guard.js');
      if (!e || !e.buf) { say('ERROR: ' + asar + ' 里没有 rev-guard.js'); process.exitCode = 4; continue; }
      results.push(await analyze(path.basename(asar) + ':rev-guard.js', e.buf, true));
    } else if (argv[i] === '--file') {
      const f = argv[++i];
      const buf = fs.readFileSync(f);
      const doReq = argv.indexOf('--require') >= 0;
      results.push(await analyze(f, buf, doReq));
    }
  }
  if (!results.length) { console.log('用法: node revguard-check.js --asar <a.asar> [--file <rev-guard.js> [--require]]'); process.exitCode = 2; return; }

  say('=== rev-guard 安全性核对 ===');
  say('判定口径: size==36619 && module.exports=__safeExports && __MALLAB_REVGUARD_PATCHED__' +
    '（"shutdown.exe 字样"是原混淆体留下的死代码，只作信息项）');
  say('');
  for (const r of results) {
    say('--- ' + r.label + ' ---');
    say('  size                = ' + r.size + '  (补丁版=' + r.isPatchedSize + ' / 原厂版=' + r.originalSize + ')');
    say('  __safeExports       = ' + r.hasSafeExports);
    say('  module.exports 覆盖 = ' + r.exportsOverridden);
    say('  PATCHED 标记        = ' + r.patchMarker);
    say('  死代码 shutdown.exe = ' + r.deadCode_shutdown + '（信息项，不参与判定）');
    if (r.required) {
      say('  实测 require        = 成功，__MALLAB_REVGUARD_PATCHED__=' + r.patchedGlobal);
      say('  导出                = ' + JSON.stringify(r.exports));
      say('  逐个调用结果        = ' + JSON.stringify(r.calls));
    } else if (r.requireError) {
      say('  实测 require        = 失败: ' + r.requireError);
    } else {
      say('  实测 require        = 跳过（未给 --require）');
    }
    say('  判定                = ' + (r.safe ? 'SAFE' : 'UNSAFE') + (r.originalSize ? '（这是原厂版，含未置空的炸弹）' : ''));
    say('');
  }
  const allSafe = results.every((r) => r.safe);
  say('总结: ' + (allSafe ? '全部为补丁版且导出已覆盖' : '存在非补丁版/未生效的产物'));

  const ev = path.join(__dirname, 'evidence', 'revguard-check.txt');
  fs.mkdirSync(path.dirname(ev), { recursive: true });
  fs.writeFileSync(ev, out.join('\r\n') + '\r\n', 'utf8');
  console.log('证据: ' + ev);
  if (!allSafe) process.exitCode = 4;
}

if (require.main === module) main();
