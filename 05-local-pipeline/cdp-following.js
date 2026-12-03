#!/usr/bin/env node
/**
 * cdp-following.js —— 通过应用自己拉起的 Chrome（CDP 9608）抓取某个作者的关注/粉丝列表
 * 用法: node cdp-following.js <secUid> [following|follower]
 */
'use strict';
const path = require('path');
const APP = 'C:\\Users\\Administrator\\Desktop\\新建文件夹 (3)\\wakelab\\dist\\package\\resources\\app';

(async function () {
    const secUid = process.argv[2] || '';
    const kind = (process.argv[3] || 'following').toLowerCase();
    if (!secUid) { console.error('用法: node cdp-following.js <secUid> [following|follower]'); process.exit(2); }

    const { chromium } = require(path.join(APP, 'node_modules', 'playwright-core'));
    const browser = await chromium.connectOverCDP('http://127.0.0.1:9608', { timeout: 15000 });
    const ctx = browser.contexts()[0];
    const pages = ctx.pages();
    console.log('CDP 页面数 =', pages.length);
    for (const p of pages) console.log('  -', (await p.title()).slice(0, 40), '|', p.url().slice(0, 80));

    // 选一个 douyin.com 域的页面做请求（同源带 cookie）
    let page = pages.find(p => /douyin\.com/.test(p.url()));
    if (!page) { console.error('没有 douyin.com 页面'); process.exit(1); }
    console.log('使用页面:', page.url().slice(0, 90));

    const apiPath = kind === 'following'
        ? '/aweme/v1/web/user/following/list/'
        : '/aweme/v1/web/user/follower/list/';

    const res = await page.evaluate(async function (args) {
        const qs = new URLSearchParams({
            device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
            sec_user_id: args.sec, max_time: '0', offset: '0', count: '20', source_type: '1'
        });
        try {
            const r = await fetch(args.path + '?' + qs.toString(), { credentials: 'include' });
            const t = await r.text();
            return { status: r.status, len: t.length, head: t.slice(0, 400) };
        } catch (e) { return { status: 0, error: e.message }; }
    }, { path: apiPath, sec: secUid });

    console.log('HTTP', res.status, 'len=', res.len);
    console.log('前 400 字符:', res.head || res.error);

    await browser.close().catch(() => { });
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
