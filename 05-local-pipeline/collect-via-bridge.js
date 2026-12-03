#!/usr/bin/env node
/**
 * collect-via-bridge.js —— 通过「本地桥 + 应用自身解析/入库」采集某作者的全部作品
 *
 * 依赖：
 *   - 客户端正在运行并已进入主界面
 *   - local\bridge.js 正在运行（127.0.0.1:8701）
 *
 * 用法：
 *   node collect-via-bridge.js "https://www.douyin.com/user/MS4w..." [关键词]
 *   node collect-via-bridge.js "https://v.douyin.com/xxxx/"        # 短链需先解析成 secUid
 */
'use strict';
const fs = require('fs');
const path = require('path');

const CMD = 'C:\\wk\\cmd.json';
const RLOG = 'C:\\wk\\renderer.log';

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function readTail(n) {
    try { return fs.readFileSync(RLOG, 'utf8').split(/\r?\n/).slice(-n).join('\n'); } catch (e) { return ''; }
}

(async function () {
    const input = (process.argv[2] || '').trim();
    const keyword = (process.argv[3] || '指定作者').trim();
    if (!input) {
        console.error('用法: node collect-via-bridge.js "<作者主页URL或secUid>" [关键词]');
        process.exit(2);
    }
    const before = readTail(4000);
    const cmd = { collect: input, keyword: keyword };
    fs.writeFileSync(CMD, JSON.stringify(cmd), 'utf8');
    console.log('已下发采集命令，等待结果…');

    const deadline = Date.now() + 180000;
    while (Date.now() < deadline) {
        await sleep(2000);
        const tail = readTail(4000);
        const m = /COLLECT RESULT (\{.*?\})/.exec(tail.split(before).pop() || tail);
        if (m) {
            const r = JSON.parse(m[1]);
            console.log('');
            console.log('===== 采集完成 =====');
            console.log('作者 secUid :', r.secUid);
            console.log('关键词      :', r.keyword);
            console.log('新增作品    :', r.added, '条 /', r.pages, '页');
            console.log('作品库总数  :', r.storeSize);
            process.exit(r.ok ? 0 : 1);
        }
        const e = /COLLECT ERR (.*)/.exec(tail.split(before).pop() || tail);
        if (e) { console.error('采集失败:', e[1]); process.exit(1); }
    }
    console.error('超时：没等到结果，检查客户端是否在前台、bridge 是否在跑');
    process.exit(1);
})();
