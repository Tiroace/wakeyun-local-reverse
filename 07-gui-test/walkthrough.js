#!/usr/bin/env node
/**
 * walkthrough.js —— 逐个点击左侧导航，抓取每个功能页的截图，产出功能清单与证据。
 * 用法：node walkthrough.js [--only 名称片段]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const GT = 'C:\\Users\\Administrator\\Desktop\\新建文件夹 (3)\\wakelab\\gui-test';
const OUT = path.join(GT, 'walkthrough');
const PROBE = path.join(GT, 'probe2.ps1');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const NAV = [
    { name: '首页概览', y: 124 },
    { name: '账号聚合', y: 170 },
    { name: '评论区获客', y: 225 },
    { name: '粉丝群获客', y: 272 },
    { name: '直播间获客', y: 320 },
    { name: '采集主播粉丝', y: 367 },
    { name: '采集主播关注', y: 415 },
    { name: '卡片管理', y: 462 },
    { name: '打关注', y: 510 },
    { name: '线索私信', y: 558 },
    { name: '评论点赞评论', y: 605 },
    { name: '用户留痕', y: 653 },
    { name: '大表情触达', y: 700 },
    { name: '自动回复', y: 748 },
    { name: '自动养号引流', y: 795 },
    { name: '敏感词处理', y: 842 }
];
const NAV_X = 68;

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
function sha(file) {
    try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16); }
    catch (e) { return 'ERR'; }
}

(async function () {
    fs.mkdirSync(OUT, { recursive: true });
    const only = (process.argv.indexOf('--only') > 0) ? process.argv[process.argv.indexOf('--only') + 1] : '';
    const items = NAV.filter(n => !only || n.name.indexOf(only) >= 0);
    const report = { at: new Date().toISOString(), pid: appPid(), pages: [] };

    if (!report.pid) { console.error('客户端没在运行'); process.exit(2); }
    console.log('PID =', report.pid, '| 页面数 =', items.length);

    let prev = '';
    for (const it of items) {
        const file = path.join(OUT, String(report.pages.length + 1).padStart(2, '0') + '-' + it.name + '.png');
        let err = '', changed = false, h = '';
        try {
            probe('click:' + NAV_X + ',' + it.y, file);
            await sleep(2200);
            probe('status', file);
            h = sha(file);
            changed = h !== prev && h !== 'ERR';
        } catch (e) { err = e.message.slice(0, 120); }
        report.pages.push({ name: it.name, y: it.y, file, sha: h, changed, err });
        console.log((changed ? 'CHANGED ' : 'SAME    ') + it.name + '  ' + h + (err ? '  ERR ' + err : ''));
        prev = h;
        await sleep(400);
    }

    fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
    const okCount = report.pages.filter(p => p.changed && !p.err).length;
    console.log('');
    console.log('===== ' + okCount + '/' + report.pages.length + ' 个页面成功切换并出图 =====');
    console.log('目录:', OUT);
    process.exit(okCount === report.pages.length ? 0 : 1);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
