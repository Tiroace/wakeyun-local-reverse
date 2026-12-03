#!/usr/bin/env node
/**
 * patch-ticket.js —— 把账号的 IM 票证补齐到 %APPDATA%\wakeyun\pm-silent-sec\acc_<id>.json
 *
 * 背景：app 里 dmHubSecMaterialHint() 逐个字段判空，缺哪个界面就显示 ×。
 * 实测该文件只有 selfUid + identityToken，缺 ticket。
 *
 * 做法：用已登录的 Playwright profile(p1) 读 douyin cookie bd_ticket_guard_ticket，
 *       连同页面里的 selfUid 一起写回该文件（先备份）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const P = require('./lib/paths');
const B = require('./lib/browser');

function arg(name, def) {
    const i = process.argv.indexOf('--' + name);
    return i >= 0 ? process.argv[i + 1] : def;
}

(async function () {
    const secDir = path.join(process.env.APPDATA || '', 'wakeyun', 'pm-silent-sec');
    if (!fs.existsSync(secDir)) { console.error('目录不存在:', secDir); process.exit(2); }
    const target = arg('file', '') || path.join(secDir, fs.readdirSync(secDir).filter(f => /^acc_.*\.json$/.test(f))[0] || '');
    if (!target || !fs.existsSync(target)) { console.error('没找到票证文件'); process.exit(2); }

    const before = JSON.parse(fs.readFileSync(target, 'utf8'));
    console.log('原内容:', JSON.stringify(before));

    // 备份
    const bak = target + '.bak-' + Date.now();
    fs.copyFileSync(target, bak);
    console.log('已备份 ->', bak);

    console.log('启动浏览器（p1）读 cookie…');
    const holder = await B.launch({ profile: 'p1' });
    let cookies = [];
    try {
        cookies = await holder.cookies();
    } finally { /* 不关，后面可能还要用 */ }

    const pick = {};
    for (const c of cookies) {
        const n = String(c.name || '');
        if (/^(bd_ticket_guard_ticket|bd_ticket_guard_tssign|bd_ticket_guard_pubKey|ttwid|uid_tt|sessionid|sid_tt|odin_tt)$/i.test(n)) {
            pick[n] = c.value;
        }
    }
    console.log('命中 cookie:', Object.keys(pick).join(', ') || '(无)');

    const merged = Object.assign({}, before);
    if (pick['bd_ticket_guard_ticket']) merged.ticket = pick['bd_ticket_guard_ticket'];
    if (pick['bd_ticket_guard_tssign']) merged.tssign = pick['bd_ticket_guard_tssign'];
    if (pick['bd_ticket_guard_pubKey']) merged.pubKey = pick['bd_ticket_guard_pubKey'];
    if (pick['ttwid']) merged.ttwid = pick['ttwid'];
    if (pick['uid_tt'] && !merged.selfUid) merged.selfUid = pick['uid_tt'];

    fs.writeFileSync(target, JSON.stringify(merged), 'utf8');
    console.log('写入后:', JSON.stringify(merged).slice(0, 300));
    console.log('文件:', target, fs.statSync(target).size, 'bytes');

    try { await holder.close(); } catch (e) { }
    console.log('DONE');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
