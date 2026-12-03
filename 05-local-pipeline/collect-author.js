#!/usr/bin/env node
/**
 * collect-author.js —— 一键采集某位抖音作者的全部作品 → 生成 Excel
 *
 * 用法：
 *   node collect-author.js "https://v.douyin.com/xxxx/"        # 短链也行
 *   node collect-author.js "https://www.douyin.com/user/MS4w..." --limit 100
 *
 * 输出：
 *   <桌面>\抖音采集_<昵称>_<时间>.xlsx
 *   wakelab\local\evidence\author-<ts>.json   （原始数据）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const P = require('./lib/paths');
const B = require('./lib/browser');
const D = require('./lib/douyin');

function arg(name, def) {
    const i = process.argv.indexOf('--' + name);
    return i >= 0 ? process.argv[i + 1] : def;
}
const INPUT = (process.argv[2] || arg('url', '') || '').trim();
const LIMIT = Number(arg('limit', 100));

if (!INPUT) {
    console.error('用法: node collect-author.js "<作者主页链接或短链>" [--limit 100]');
    process.exit(2);
}

function ts() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function fmtTime(v) {
    const n = Number(v);
    if (!n) return '';
    const d = new Date(n * 1000);
    const p = x => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function safeName(s) {
    return String(s || 'author').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
}

(async function () {
    let holder = null;
    const result = { at: new Date().toISOString(), input: INPUT, ok: false };
    try {
        console.log('[1/4] 启动浏览器（使用已登录配置）…');
        holder = await B.launch({ profile: 'p1' });
        const page = await holder.page();

        console.log('[2/4] 打开链接并解析作者…');
        await page.goto(INPUT, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForTimeout(3000);
        for (let i = 0; i < 15; i++) {
            if (/\/user\/MS4w|\/(video|note)\/\d+/.test(page.url())) break;
            await page.waitForTimeout(1000);
        }
        const finalUrl = page.url();
        let secUid = (finalUrl.match(/\/user\/(MS4wLjABAAAA[A-Za-z0-9_\-]+)/) || [])[1] || '';

        // 作品/图文链接 → 用作品详情接口取作者
        if (!secUid) {
            const am = finalUrl.match(/\/(?:video|note)\/(\d+)/);
            if (am) {
                console.log('    作品链接，aweme_id =', am[1], '，查作者…');
                // 回到抖音首页保证同源
                await page.goto('https://www.douyin.com/', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => { });
                await page.waitForTimeout(2000);
                const detail = await page.evaluate(async function (awemeId) {
                    const qs = new URLSearchParams({
                        aweme_id: awemeId, device_platform: 'webapp', aid: '6383',
                        channel: 'channel_pc_web', pc_client_type: '1', cookie_enabled: 'true'
                    });
                    try {
                        const r = await fetch('/aweme/v1/web/aweme/detail/?' + qs.toString(), { credentials: 'include' });
                        const t = await r.text();
                        return JSON.parse(t);
                    } catch (e) { return { error: e.message }; }
                }, am[1]).catch(e => ({ error: e.message }));
                const au = detail && detail.aweme_detail && detail.aweme_detail.author;
                if (au && au.sec_uid) {
                    secUid = au.sec_uid;
                    console.log('    作者:', au.nickname, '| 作品:', (detail.aweme_detail.desc || '').slice(0, 40));
                } else {
                    console.log('    详情接口没拿到作者:', JSON.stringify(detail).slice(0, 160));
                }
            }
        }
        if (!secUid) {
            const html = await page.content().catch(() => '');
            secUid = (html.match(/MS4wLjABAAAA[A-Za-z0-9_\-]{10,}/) || [])[0] || '';
        }
        if (!secUid) throw new Error('没解析出作者 ID，链接可能不是作者主页。落地页: ' + finalUrl);
        console.log('    作者 ID:', secUid);

        console.log('[3/4] 抓取作者资料与作品…');
        const profRes = await D.fetchProfile(page, secUid).catch(e => ({ error: e.message }));
        const profile = (profRes && profRes.profile) || {};
        console.log('    昵称:', profile.nickname || '(未知)', '| 粉丝:', profile.followerCount, '| 作品:', profile.awemeCount);

        const aw = await D.fetchRecentAwemes(page, secUid, LIMIT).catch(e => ({ error: e.message }));
        const items = (aw && (aw.items || aw.list)) || [];
        console.log('    取到作品:', items.length, '条');

        result.ok = true;
        result.finalUrl = finalUrl;
        result.secUid = secUid;
        result.profile = profile;
        result.items = items;

        // 落盘原始 JSON
        const ev = path.join(__dirname, 'evidence');
        fs.mkdirSync(ev, { recursive: true });
        const jsonFile = path.join(ev, 'author-' + Date.now() + '.json');
        fs.writeFileSync(jsonFile, JSON.stringify(result, null, 2), 'utf8');

        // 输出 Excel 到桌面
        console.log('[4/4] 生成 Excel…');
        let XLSX;
        try { XLSX = require('xlsx'); } catch (e) {
            XLSX = require(path.join(P.ROOT || path.join(__dirname, '.'), '..', 'dist', 'package', 'resources', 'app', 'node_modules', 'xlsx'));
        }
        const rows = items.map(function (it, i) {
            return {
                '序号': i + 1,
                '作品标题': it.desc || '',
                '发布时间': fmtTime(it.createTime),
                '点赞': it.diggCount || 0,
                '评论': it.commentCount || 0,
                '收藏': it.collectCount || 0,
                '分享': it.shareCount || 0,
                '时长(秒)': it.duration ? Math.round(it.duration / 1000) : '',
                '作品链接': it.shareUrl || (it.awemeId ? 'https://www.douyin.com/video/' + it.awemeId : ''),
                '作品ID': it.awemeId || ''
            };
        });
        const meta = [
            { '项': '昵称', '值': profile.nickname || '' },
            { '项': '抖音号', '值': profile.uniqueId || '' },
            { '项': '粉丝数', '值': profile.followerCount || 0 },
            { '项': '作品总数', '值': profile.awemeCount || 0 },
            { '项': '获赞总数', '值': profile.totalFavorited || 0 },
            { '项': 'IP 属地', '值': profile.ipLocation || '' },
            { '项': '认证', '值': profile.verifyReason || '' },
            { '项': '作者主页', '值': finalUrl },
            { '项': '采集时间', '值': new Date().toLocaleString('zh-CN') },
            { '项': '作品条数', '值': items.length }
        ];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), '作品列表');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(meta), '作者资料');
        const desktop = path.join(os.homedir(), 'Desktop');
        const outFile = path.join(desktop, '抖音采集_' + safeName(profile.nickname) + '_' + ts() + '.xlsx');
        XLSX.writeFile(wb, outFile);

        console.log('');
        console.log('===== 完成 =====');
        console.log('作者  :', profile.nickname, '| 抖音号', profile.uniqueId, '| 粉丝', profile.followerCount);
        console.log('作品  :', items.length, '条');
        console.log('Excel :', outFile);
        console.log('JSON  :', jsonFile);
    } catch (e) {
        console.error('');
        console.error('失败:', e.message);
        process.exitCode = 1;
    } finally {
        try { if (holder && holder.close) await holder.close(); } catch (e) { }
    }
})();
