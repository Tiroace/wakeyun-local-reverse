#!/usr/bin/env node
/**
 * cdp-enter.js —— 通过 CDP 进入客户端并读取账号卡片状态
 *   1) 连接 9333
 *   2) 若有授权页 → 点「一键进入」
 *   3) 打开「账号聚合」，抓账号卡片文本（看 ticket✓ / 缺ticket）
 *   4) 截图存档
 */
'use strict';
const fs = require('fs');
const path = require('path');
const APP = 'C:\\Users\\Administrator\\Desktop\\新建文件夹 (3)\\wakelab\\dist\\package\\resources\\app';
const OUT = 'C:\\Users\\Administrator\\Desktop\\新建文件夹 (3)\\wakelab\\gui-test';
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async function () {
    const { chromium } = require(path.join(APP, 'node_modules', 'playwright-core'));
    const browser = await chromium.connectOverCDP('http://127.0.0.1:9333', { timeout: 20000 });
    const ctx = browser.contexts()[0];
    const pages = ctx.pages();
    console.log('pages =', pages.length);
    for (const p of pages) console.log('  -', await p.title(), '|', p.url());

    // 找授权页并点「一键进入」
    for (const p of pages) {
        const t = await p.title().catch(() => '');
        if (/卡密验证|授权/.test(t)) {
            console.log('授权页:', t, '→ 点 一键进入');
            const clicked = await p.evaluate(function () {
                const cands = Array.from(document.querySelectorAll('button,div,a,span'));
                const btn = cands.find(function (e) {
                    const tx = (e.innerText || '').trim();
                    return /一键进入|激活并进入/.test(tx) && e.offsetParent !== null;
                });
                if (btn) { btn.click(); return btn.innerText.trim(); }
                return '';
            });
            console.log('  点击结果:', clicked || '(没找到按钮)');
            await sleep(6000);
            break;
        }
    }

    // 刷新页面列表
    await sleep(2000);
    const pages2 = ctx.pages();
    for (const p of pages2) console.log('  after -', await p.title().catch(() => ''), '|', p.url());

    // 找工具面板页，切到「账号聚合」，读账号卡片
    const main = pages2.find(pp => /抖音工具面板/.test(pp.url()) || /抖音工具面板/.test(pp === null ? '' : '')) || pages2[pages2.length - 1];
    if (main) {
        console.log('主页面:', await main.title().catch(() => ''), main.url());
        const clickedAgg = await main.evaluate(function () {
            const items = Array.from(document.querySelectorAll('a,li,div,span,button'));
            const el = items.find(function (e) { const t = (e.innerText || '').trim(); return t === '账号聚合' && e.offsetParent !== null; });
            if (el) { el.click(); return true; }
            return false;
        });
        console.log('切到账号聚合:', clickedAgg);
        await sleep(3000);
        const card = await main.evaluate(function () {
            const body = document.body ? document.body.innerText : '';
            const idx = body.indexOf('账号');
            return body.slice(Math.max(0, idx - 50), idx + 800);
        });
        console.log('--- 页面文本片段 ---');
        console.log(card);
        const shot = path.join(OUT, 'cdp-account-' + Date.now() + '.png');
        await main.screenshot({ path: shot, fullPage: false }).catch(e => console.log('shot fail', e.message));
        console.log('截图:', shot);
    }
    await browser.close().catch(() => { });
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
