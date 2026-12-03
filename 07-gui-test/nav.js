#!/usr/bin/env node
/**
 * nav.js —— 按页面名导航 + 抓图 + 导出页面文本
 * 用法: node nav.js "卡片管理" [--shot name.png]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const GT = 'C:\\Users\\Administrator\\Desktop\\新建文件夹 (3)\\wakelab\\gui-test';
const PROBE = path.join(GT, 'probe2.ps1');
const CMD = 'C:\\wk\\cmd.json';
const RLOG = 'C:\\wk\\renderer.log';

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function appPid() {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command',
        "(Get-Process | Where-Object { $_.ProcessName -like '*醒云*' -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1).Id"
    ], { encoding: 'utf8' }).trim();
    return Number(out) || 0;
}
function probe(action, out) {
    return execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PROBE,
        '-Action', action, '-TargetPid', String(appPid()), '-Out', out
    ], { encoding: 'utf8', timeout: 90000 });
}
function evalJs(code) {
    fs.writeFileSync(CMD, JSON.stringify({ eval: code }), 'utf8');
}
function logTail(n) {
    try { return fs.readFileSync(RLOG, 'utf8').split(/\r?\n/).slice(-n).join('\n'); } catch (e) { return ''; }
}

(async function () {
    const page = process.argv[2];
    if (!page) { console.error('用法: node nav.js "<页面名>"'); process.exit(2); }
    const shot = path.join(GT, 'nav-' + page.replace(/[\\/:*?"<>|]/g, '_') + '.png');

    const before = logTail(200);
    evalJs('(function(){var els=Array.prototype.slice.call(document.querySelectorAll("a,li,div,span"));var hit=els.filter(function(e){var t=(e.innerText||"").trim();return t==="' + page + '" && e.getBoundingClientRect().width>40;})[0];if(!hit)return "NAV_NOTFOUND";hit.click();return "NAV_OK";})()');
    await sleep(3000);
    const navRes = logTail(50).split(before).pop() || '';
    const ok = /NAV_OK/.test(navRes);
    console.log(ok ? '✔ 导航成功: ' + page : '✘ 未找到页面: ' + page);

    probe('status', shot);
    console.log('截图:', shot);

    // 页面文本
    const before2 = logTail(200);
    evalJs('(function(){var t=(document.body.innerText||"").split("\\n").map(function(s){return s.trim()}).filter(Boolean);return t.slice(0,60).join(" | ");})()');
    await sleep(2500);
    const txt = logTail(50).split(before2).pop() || '';
    const m = /EVAL => "([\s\S]*?)"\s*$/m.exec(txt.trim());
    console.log('--- 页面文本 ---');
    console.log((m ? m[1] : txt).slice(0, 1200));
    process.exit(ok ? 0 : 1);
})();
