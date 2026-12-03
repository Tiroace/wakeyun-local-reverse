'use strict';
/**
 * server-files/core-kit/new-api.js —— 本地补件（替代原厂「只向授权服务器要结果」的组件）
 *
 * 原厂 aweme-detail-new.js 的逻辑：
 *   isPackagedApp() 为 true 时 → 调 core-remote（服务器）
 *   为 false（即本文件存在）时 → 直接调用本模块的本地实现
 *
 * 本文件负责「拼请求参数/URL」，不负责签名。所有调用都会记进 C:\wk\kit.log，
 * 方便根据真实调用参数逐步对齐返回结构。
 */
const fs = require('fs');
const path = require('path');

const LOG = 'C:\\wk\\kit.log';
function log() {
    try {
        fs.mkdirSync('C:\\wk', { recursive: true });
        fs.appendFileSync(LOG, '[' + new Date().toISOString() + '] ' + Array.prototype.slice.call(arguments).join(' ') + '\n');
    } catch (e) { }
}

function q(obj) {
    const sp = new URLSearchParams();
    Object.keys(obj).forEach(function (k) {
        const v = obj[k];
        if (v === undefined || v === null || v === '') return;
        sp.set(k, String(v));
    });
    return sp.toString();
}

function baseParams(ctx) {
    const c = ctx || {};
    return {
        device_platform: 'webapp',
        aid: '6383',
        channel: 'channel_pc_web',
        pc_client_type: '1',
        version_code: '170400',
        version_name: '17.4.0',
        cookie_enabled: 'true',
        screen_width: (c.fp && c.fp.screenW) || 1920,
        screen_height: (c.fp && c.fp.screenH) || 1080,
        browser_language: 'zh-CN',
        browser_platform: 'Win32',
        browser_name: 'Chrome',
        browser_version: '131.0.0.0',
        browser_online: 'true',
        platform: 'PC',
        downlink: '10',
        effective_type: '4g',
        round_trip_time: '50',
        webid: c.webid || '',
        uifid: c.uifid || '',
        msToken: c.msToken || ''
    };
}

/* ---------- aweme-detail-new.js 需要的 4 个 ---------- */

function buildAwemeDetailQuery(awemeId, ctx) {
    const p = baseParams(ctx);
    p.aweme_id = String(awemeId || '');
    const out = q(p);
    log('buildAwemeDetailQuery', 'awemeId=' + awemeId, 'ctx.msToken=' + !!p.msToken, 'len=' + out.length);
    return out;
}

const BRIDGE = 'http://127.0.0.1:8701/proxy?u=';
function signAwemeDetailUrl(query, uifid, ts) {
    const base = 'https://www.douyin.com/aweme/v1/web/aweme/detail/';
    const url = base + '?' + String(query || '');
    const out = BRIDGE + encodeURIComponent(url);
    log('signAwemeDetailUrl', 'bridge url.len=' + out.length);
    return out;
}

function buildLiveSearchQuery(keyword, offset, count, ctx) {
    const p = baseParams(ctx);
    p.keyword = String(keyword || '');
    p.offset = String(offset == null ? 0 : offset);
    p.count = String(count || 15);
    p.search_channel = 'aweme_general';
    p.search_source = 'normal_search';
    const out = q(p);
    log('buildLiveSearchQuery', 'keyword=' + keyword, 'offset=' + p.offset, 'count=' + p.count);
    return out;
}

function parseLiveRoomPageHtml(html) {
    const s = String(html || '');
    log('parseLiveRoomPageHtml', 'html.len=' + s.length);
    const rooms = [];
    const re = /"roomId"\s*:\s*"?(\d{6,})"?[\s\S]{0,200}?"title"\s*:\s*"([^"]{0,80})"/g;
    let m;
    while ((m = re.exec(s)) !== null && rooms.length < 50) {
        rooms.push({ roomId: m[1], title: m[2] });
    }
    return rooms;
}

module.exports = {
    buildAwemeDetailQuery,
    signAwemeDetailUrl,
    buildLiveSearchQuery,
    parseLiveRoomPageHtml
};
