#!/usr/bin/env node
/**
 * resolve-kouling.js —— 把抖音分享口令解析成人能用的链接
 *
 * 用法：
 *   node resolve-kouling.js "整段抖音分享口令（可以带一堆废话和表情）"
 *   node resolve-kouling.js --file kouling.txt        # 每行一条口令
 *
 * 输出：
 *   类型（作品 / 作者主页）、作者昵称、secUid、作品ID
 *   以及三种可直接使用的形式：
 *     · 作者主页链接   → 粘到「指定作者采集」或「采集主播关注」
 *     · 采集命令       → 一条命令直接入库
 *     · 作品链接       → 粘到「批量添加链接」
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const BRIDGE = 'http://127.0.0.1:8701/proxy?u=';

/* 只取 Location 头，不跟随，速度快且不需要浏览器 */
function followRedirectOnce(url) {
    return new Promise((resolve) => {
        const mod = url.startsWith('https') ? https : http;
        const req = mod.request(url, {
            method: 'GET',
            headers: {
                'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
                'Accept': 'text/html,application/xhtml+xml'
            }
        }, (res) => {
            res.resume();
            resolve({ status: res.statusCode, location: res.headers.location || '' });
        });
        req.on('error', (e) => resolve({ status: 0, location: '', error: e.message }));
        req.setTimeout(15000, () => { req.destroy(); resolve({ status: 0, location: '', error: 'timeout' }); });
        req.end();
    });
}

async function resolveUrl(url, depth) {
    depth = depth || 0;
    if (depth > 5) return url;
    const r = await followRedirectOnce(url);
    if (r.location) {
        const next = r.location.startsWith('http') ? r.location : new URL(r.location, url).href;
        return resolveUrl(next, depth + 1);
    }
    return url;
}

function extractLink(text) {
    const m = String(text || '').match(/https?:\/\/[^\s，。、【】()（）]+/g);
    if (!m) return '';
    return m.find(u => /v\.douyin\.com|douyin\.com|iesdouyin\.com/.test(u)) || m[0];
}

function bridgeGet(innerUrl, timeoutMs) {
    return new Promise((resolve) => {
        const u = BRIDGE + encodeURIComponent(innerUrl);
        const req = http.get(u, { timeout: timeoutMs || 40000 }, (res) => {
            let buf = '';
            res.setEncoding('utf8');
            res.on('data', (c) => { buf += c; });
            res.on('end', () => {
                try { resolve(JSON.parse(buf)); } catch (e) { resolve({ __raw: buf.slice(0, 300) }); }
            });
        });
        req.on('error', (e) => resolve({ __error: e.message }));
        req.on('timeout', () => { req.destroy(); resolve({ __error: 'timeout' }); });
    });
}

async function resolveOne(raw) {
    const out = { raw: String(raw).slice(0, 80), link: '', kind: '', awemeId: '', secUid: '', nickname: '', error: '' };
    const link = extractLink(raw);
    if (!link) { out.error = '没找到链接'; return out; }
    out.link = link;

    // 已经是明文链接的情况
    let finalUrl = link;
    const direct = link.match(/\/(?:video|note)\/(\d{15,})/) || link.match(/\/user\/(MS4w[^\/?#]+)/);
    if (!direct) {
        finalUrl = await resolveUrl(link);
    }
    out.finalUrl = finalUrl;

    let m = finalUrl.match(/\/(?:video|note)\/(\d{15,})/);
    if (m) { out.kind = 'video'; out.awemeId = m[1]; }
    if (!out.kind) {
        m = finalUrl.match(/\/user\/(MS4w[^\/?#]+)/);
        if (m) { out.kind = 'author'; out.secUid = m[1]; }
    }

    // 作品 → 查作者
    if (out.kind === 'video' && out.awemeId) {
        const api = 'https://www.douyin.com/aweme/v1/web/aweme/detail/?aweme_id=' + out.awemeId +
            '&device_platform=webapp&aid=6383&channel=channel_pc_web';
        const d = await bridgeGet(api);
        const ad = d && d.aweme_detail;
        if (ad && ad.author) {
            out.nickname = ad.author.nickname || '';
            out.secUid = ad.author.sec_uid || '';
            out.desc = (ad.desc || '').slice(0, 40);
        } else if (d && d.__error) {
            out.error = '查作者失败: ' + d.__error + '（桥没开？）';
        } else {
            out.error = '查作者失败: ' + JSON.stringify(d).slice(0, 120);
        }
    }

    if (out.kind === 'author' && out.secUid) {
        const api = 'https://www.douyin.com/aweme/v1/web/user/profile/other/?sec_user_id=' + out.secUid +
            '&device_platform=webapp&aid=6383&channel=channel_pc_web';
        const d = await bridgeGet(api);
        const u = d && d.user;
        if (u) { out.nickname = u.nickname || ''; out.followerCount = u.follower_count; out.awemeCount = u.aweme_count; }
    }
    return out;
}

(async function () {
    let inputs = process.argv.slice(2);
    if (inputs[0] === '--file') {
        inputs = fs.readFileSync(inputs[1], 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    }
    if (!inputs.length) {
        console.error('用法: node resolve-kouling.js "<粘贴整段口令>"');
        console.error('   或: node resolve-kouling.js --file kouling.txt');
        process.exit(2);
    }

    for (let i = 0; i < inputs.length; i++) {
        const r = await resolveOne(inputs[i]);
        console.log('');
        console.log('──────── 第 ' + (i + 1) + ' 条 ────────');
        console.log('原口令 :', r.raw + '…');
        console.log('短链   :', r.link);
        console.log('跳转到 :', r.finalUrl || '(解析失败)');
        if (r.kind === 'video') {
            console.log('类型   : 作品（单个视频）');
            console.log('作品ID :', r.awemeId);
            console.log('作者   :', r.nickname || '(取不到)');
            if (r.desc) console.log('标题   :', r.desc);
        } else if (r.kind === 'author') {
            console.log('类型   : 作者主页');
            console.log('作者   :', r.nickname || '(取不到)');
            if (r.followerCount != null) console.log('粉丝   :', r.followerCount, '| 作品:', r.awemeCount);
        } else {
            console.log('类型   : 无法判断', r.error ? '(' + r.error + ')' : '');
        }
        if (r.secUid) {
            const home = 'https://www.douyin.com/user/' + r.secUid;
            console.log('');
            console.log('👉 粘到「指定作者采集 / 采集主播关注 / 用户留痕」用这个：');
            console.log('   ' + home);
            console.log('👉 或者直接一条命令采集入库：');
            console.log('   node collect-via-bridge.js "' + home + '" "' + (r.nickname || '口令采集') + '"');
        }
        if (r.awemeId) {
            console.log('👉 粘到「批量添加链接」用这个：');
            console.log('   https://www.douyin.com/video/' + r.awemeId);
        }
    }
    console.log('');
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
