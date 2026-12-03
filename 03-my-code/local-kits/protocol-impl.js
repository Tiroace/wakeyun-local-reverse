'use strict';
/**
 * local-kits/protocol-impl.js
 *
 * 把原厂「服务器端协议 kit」的协议构建方法接到本地实现：
 *   core_call('feature-ops', 'buildAuthorPost', [...])  →  server-files/core-kit/web-protocol.js
 *   core_call('feature-ops', 'buildOldDetail',  [...])  →  server-files/core-kit/new-api.js
 *
 * 这些 shim 现在返回的是「本地代理桥」地址（127.0.0.1:8701），
 * 桥用已登录的浏览器页面上下文去请求抖音接口（页面自带签名），因此不再被 Argus 拦截。
 */
const path = require('path');
const fs = require('fs');

const SERVER_FILES = path.join(__dirname, '..', '..', 'server-files', 'core-kit');
const LOG = 'C:\\wk\\kit.log';

function log() {
    try {
        fs.mkdirSync('C:\\wk', { recursive: true });
        fs.appendFileSync(LOG, '[' + new Date().toISOString() + '] ' + Array.prototype.slice.call(arguments).join(' ') + '\n');
    } catch (e) { }
}

let wp = null, na = null;
function shims() {
    if (!wp) wp = require(path.join(SERVER_FILES, 'web-protocol.js'));
    if (!na) na = require(path.join(SERVER_FILES, 'new-api.js'));
    return { wp: wp, na: na };
}

/* ---------- 协议构建（返回 URL，供应用 fetch） ---------- */

async function buildAuthorPost(secUid, cursor, ctx) {
    const s = shims();
    const url = s.wp.buildAuthorPost(String(secUid || ''), Number(cursor) || 0, ctx || {});
    log('LOCAL buildAuthorPost', secUid, 'cursor=' + cursor, 'url.len=' + url.length);
    return url;
}

async function buildAwemePostCount(secUid, cursor) {
    const s = shims();
    return s.wp.buildAwemePostCount(String(secUid || ''), Number(cursor) || 0);
}

async function buildOldDetail(awemeId, ctx, extra) {
    const s = shims();
    const q = s.na.buildAwemeDetailQuery(String(awemeId || ''), ctx || {});
    const url = s.na.signAwemeDetailUrl(q, (ctx && ctx.uifid) || '', Date.now());
    log('LOCAL buildOldDetail', awemeId, 'url.len=' + (url || '').length);
    return url;
}

async function finishCookieDetail(awemeId, baseQuery, ctx, isNote) {
    const s = shims();
    return s.wp.finishCookieDetail(String(awemeId || ''), String(baseQuery || ''), ctx || {}, !!isNote);
}

async function buildCommentList(awemeId, cursor, ctx) {
    const s = shims();
    return s.wp.buildCommentList(String(awemeId || ''), Number(cursor) || 0, ctx || {});
}

async function buildCommentReply(awemeId, commentId, cursor, ctx, lite) {
    const s = shims();
    return s.wp.buildCommentReply(String(awemeId || ''), String(commentId || ''), Number(cursor) || 0, ctx || {}, !!lite);
}

async function buildCommentWrite(ctx, pathname, awemeId) {
    const s = shims();
    return s.wp.buildCommentWrite(ctx || {}, String(pathname || ''), String(awemeId || ''));
}

async function commentReplyAttempts(sign) {
    const s = shims();
    return s.wp.commentReplyAttempts(String(sign || 'v1'));
}

async function buildSearch(keyword, offset, searchType, filters, ctx) {
    const s = shims();
    return s.wp.buildSearch(String(keyword || ''), Number(offset) || 0, String(searchType || ''), filters, ctx || {});
}

async function buildProfileUid(secUid, ctx) {
    const s = shims();
    return s.wp.buildProfileUid(String(secUid || ''), ctx || {});
}

async function buildGenderProfile(secUid, ctx) {
    const s = shims();
    return s.wp.buildGenderProfile(String(secUid || ''), ctx || {});
}

async function buildFollowerList(secUid, opts, ctx) {
    const s = shims();
    return s.wp.buildFollowerList(String(secUid || ''), opts || {}, ctx || {});
}

async function buildFollowingList(secUid, opts, ctx) {
    const s = shims();
    return s.wp.buildFollowingList(String(secUid || ''), opts || {}, ctx || {});
}

async function buildWebcastFetch(info) {
    const s = shims();
    return s.wp.buildWebcastFetch(info || {});
}

async function buildLiveRoomEnter(webRid, msToken) {
    const s = shims();
    return s.wp.buildLiveRoomEnter(String(webRid || ''), String(msToken || ''));
}

async function buildWebcastPush(info) {
    const s = shims();
    return s.wp.buildWebcastPush(info || {});
}

async function signConvFields(priPem, fields) {
    try {
        const tg = require(path.join(SERVER_FILES, 'ticket-guard.js'));
        return tg.signConvFields(priPem, fields || {});
    } catch (e) { log('signConvFields fail', e.message); return ''; }
}

/* ---------- 新接口采集（new-api.js）---------- */

async function buildAwemeDetailQuery(awemeId, ctx) {
    const s = shims();
    const q = s.na.buildAwemeDetailQuery(String(awemeId || ''), ctx || {});
    log('LOCAL buildAwemeDetailQuery', awemeId, 'len=' + String(q || '').length);
    return q;
}

async function signAwemeDetailUrl(query, uifid, ts) {
    const s = shims();
    const url = s.na.signAwemeDetailUrl(String(query || ''), String(uifid || ''), ts);
    log('LOCAL signAwemeDetailUrl', 'len=' + String(url || '').length);
    return url;
}

async function buildLiveSearchQuery(keyword, offset, count, ctx) {
    const s = shims();
    return s.na.buildLiveSearchQuery(String(keyword || ''), Number(offset) || 0, Number(count) || 15, ctx || {});
}

async function parseLiveRoomPageHtml(html) {
    const s = shims();
    return s.na.parseLiveRoomPageHtml(String(html || ''));
}
module.exports = {
    buildAwemeDetailQuery, signAwemeDetailUrl, buildLiveSearchQuery, parseLiveRoomPageHtml,
    buildAuthorPost, buildAwemePostCount, buildOldDetail, finishCookieDetail,
    buildCommentList, buildCommentReply, buildCommentWrite, commentReplyAttempts,
    buildSearch, buildProfileUid, buildGenderProfile,
    buildFollowerList, buildFollowingList,
    buildWebcastFetch, buildLiveRoomEnter, buildWebcastPush,
    signConvFields
};
