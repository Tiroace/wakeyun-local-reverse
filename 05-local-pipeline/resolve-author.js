#!/usr/bin/env node
/**
 * resolve-author.js — 用已登录的 profile 打开抖音作者短链，解析出 sec_uid 并抓主页 + 作品
 *
 * 用法：node resolve-author.js --url "https://v.douyin.com/xxxx/" [--limit 20]
 * 输出：evidence/author-<ts>.json
 */
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('./lib/paths');
const B = require('./lib/browser');
const D = require('./lib/douyin');

function arg(name, def) {
    const i = process.argv.indexOf('--' + name);
    return i >= 0 ? process.argv[i + 1] : def;
}

const URL_IN = arg('url', '');
const LIMIT = Number(arg('limit', 20));
if (!URL_IN) { console.error('need --url'); process.exit(2); }

(async function () {
    const out = { at: new Date().toISOString(), input: URL_IN, steps: [] };
    let browser = null;
    try {
        const started = await B.launch({ profile: 'p1' });
        browser = started;
        const page = await started.page();
        out.steps.push('browser ready');

        const logged = await D.checkLogin(page).catch(e => ({ ok: false, error: e.message }));
        out.login = logged;
        out.steps.push('login checked: ' + JSON.stringify(logged).slice(0, 160));

        await page.goto(URL_IN, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(3500);
        // 等短链跳转
        for (let i = 0; i < 12; i++) {
            const u = page.url();
            if (/\/user\/MS4w/.test(u)) break;
            await page.waitForTimeout(1000);
        }
        out.finalUrl = page.url();
        out.title = await page.title().catch(() => '');
        out.steps.push('final url: ' + out.finalUrl);

        let secUid = (out.finalUrl.match(/\/user\/(MS4wLjABAAAA[A-Za-z0-9_\-]+)/) || [])[1] || '';
        if (!secUid) {
            const html = await page.content().catch(() => '');
            secUid = (html.match(/MS4wLjABAAAA[A-Za-z0-9_\-]{10,}/) || [])[0] || '';
        }
        out.secUid = secUid;
        out.steps.push('secUid: ' + (secUid || '(not found)'));

        if (secUid) {
            const profile = await D.fetchProfile(page, secUid).catch(e => ({ error: e.message }));
            out.profile = profile;
            out.steps.push('profile fetched');

            const awemes = await D.fetchRecentAwemes(page, secUid, LIMIT).catch(e => ({ error: e.message }));
            out.awemes = awemes;
            out.steps.push('awemes fetched');
        }

        const ev = path.join(P.ROOT || path.join(__dirname, '.'), 'evidence');
        fs.mkdirSync(ev, { recursive: true });
        const file = path.join(ev, 'author-' + Date.now() + '.json');
        fs.writeFileSync(file, JSON.stringify(out, null, 2), 'utf8');
        console.log(JSON.stringify({ finalUrl: out.finalUrl, title: out.title, secUid: out.secUid, profile: out.profile, awemeCount: (out.awemes && (out.awemes.items || out.awemes.list || [])).length, evidence: file }, null, 2));
    } catch (e) {
        out.error = e.message;
        console.error('ERR ' + e.message);
        try {
            const ev = path.join(__dirname, 'evidence');
            fs.mkdirSync(ev, { recursive: true });
            fs.writeFileSync(path.join(ev, 'author-err-' + Date.now() + '.json'), JSON.stringify(out, null, 2), 'utf8');
        } catch (e2) { }
        process.exitCode = 1;
    } finally {
        try { if (browser && browser.close) await browser.close(); } catch (e) { }
    }
})();
