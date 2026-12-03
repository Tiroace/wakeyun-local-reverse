#!/usr/bin/env node
/**
 * probe-links.js —— 批量解析抖音分享文本/短链，输出每条的结构化信息
 * 用法：node probe-links.js "分享文本1" "分享文本2" ...
 *       node probe-links.js --file links.txt
 */
'use strict';
const fs = require('fs');
const path = require('path');
const B = require('./lib/browser');

function extractUrl(text) {
    const m = String(text || '').match(/https?:\/\/[^\s，。【】]+/g);
    if (!m) return '';
    return m.find(u => /douyin\.com|iesdouyin\.com/.test(u)) || m[0];
}
function ts() { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; }

(async function () {
    let inputs = process.argv.slice(2);
    if (inputs[0] === '--file') {
        inputs = fs.readFileSync(inputs[1], 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    }
    if (!inputs.length) { console.error('用法: node probe-links.js "<分享文本或链接>" ...'); process.exit(2); }

    const holder = await B.launch({ profile: 'p1' });
    const page = await holder.page();
    const out = [];

    for (const raw of inputs) {
        const url = extractUrl(raw);
        const rec = { raw: String(raw).slice(0, 120), url, kind: '', awemeId: '', desc: '', author: '', secUid: '', error: '' };
        try {
            if (!url) throw new Error('没提取到链接');
            await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => { });
            await page.waitForTimeout(3500);
            const finalUrl = page.url();
            rec.finalUrl = finalUrl;

            let m = finalUrl.match(/\/(?:video|note)\/(\d{15,})/);
            if (m) { rec.kind = 'video'; rec.awemeId = m[1]; }
            if (!rec.kind) {
                m = finalUrl.match(/\/user\/(MS4w[^\/?#]+)/);
                if (m) { rec.kind = 'author'; rec.secUid = m[1]; }
            }
            if (!rec.kind) {
                // 短链可能停在中间页，尝试从页面里找
                const found = await page.evaluate(function () {
                    const a = Array.from(document.querySelectorAll('a[href*="/video/"],a[href*="/user/"]')).map(x => x.href);
                    return a.slice(0, 5);
                }).catch(() => []);
                const fv = (found || []).find(h => /\/video\/\d+/.test(h));
                const fu = (found || []).find(h => /\/user\/MS4w/.test(h));
                if (fv) { rec.kind = 'video'; rec.awemeId = (fv.match(/\/video\/(\d+)/) || [])[1]; }
                else if (fu) { rec.kind = 'author'; rec.secUid = (fu.match(/\/user\/(MS4w[^\/?#]+)/) || [])[1]; }
            }

            if (rec.kind === 'video' && rec.awemeId) {
                await page.goto('https://www.douyin.com/', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => { });
                await page.waitForTimeout(1500);
                const detail = await page.evaluate(async function (id) {
                    const qs = new URLSearchParams({ device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web', aweme_id: id });
                    try {
                        const r = await fetch('/aweme/v1/web/aweme/detail/?' + qs.toString(), { credentials: 'include' });
                        const t = await r.text();
                        try { return JSON.parse(t); } catch (e) { return { __raw: t.slice(0, 200) }; }
                    } catch (e) { return { __error: e.message }; }
                }, rec.awemeId);
                const ad = detail && detail.aweme_detail;
                if (ad) {
                    rec.desc = ad.desc || '';
                    rec.author = ad.author && ad.author.nickname;
                    rec.secUid = ad.author && ad.author.sec_uid;
                    rec.statistics = {
                        digg: ad.statistics && ad.statistics.digg_count,
                        comment: ad.statistics && ad.statistics.comment_count,
                        share: ad.statistics && ad.statistics.share_count
                    };
                } else {
                    rec.error = 'detail 无数据: ' + JSON.stringify(detail).slice(0, 120);
                }
            } else if (rec.kind === 'author' && rec.secUid) {
                const prof = await page.evaluate(async function (sec) {
                    const qs = new URLSearchParams({ device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web', sec_user_id: sec });
                    try {
                        const r = await fetch('/aweme/v1/web/user/profile/other/?' + qs.toString(), { credentials: 'include' });
                        const t = await r.text();
                        try { return JSON.parse(t); } catch (e) { return { __raw: t.slice(0, 200) }; }
                    } catch (e) { return { __error: e.message }; }
                }, rec.secUid);
                const u = prof && prof.user;
                if (u) {
                    rec.author = u.nickname;
                    rec.uniqueId = u.unique_id || u.short_id;
                    rec.followerCount = u.follower_count;
                    rec.awemeCount = u.aweme_count;
                } else {
                    rec.error = 'profile 无数据: ' + JSON.stringify(prof).slice(0, 120);
                }
            }
        } catch (e) {
            rec.error = e.message;
        }
        out.push(rec);
        console.log(`${rec.kind || '?'} | ${rec.awemeId || rec.secUid || '-'} | ${rec.author || '-'} | ${(rec.desc || '').slice(0, 36)} ${rec.error ? '| ERR ' + rec.error : ''}`);
    }

    const dir = path.join(__dirname, 'evidence');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'probe-links-' + ts() + '.json');
    fs.writeFileSync(file, JSON.stringify(out, null, 2), 'utf8');
    console.log('\n结果:', file);
    try { await holder.close(); } catch (e) { }
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
