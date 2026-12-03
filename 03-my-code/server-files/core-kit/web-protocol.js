'use strict';
/**
 * server-files/core-kit/web-protocol.js —— 本地补件（替代原厂「直连接口只向服务器要拼好的请求」）
 *
 * 对应 protocol-client.js 的 14 个方法。返回完整 URL（app 自己带 cookie 去请求）。
 * 所有调用写 C:\wk\kit.log，便于按真实参数对齐。
 */
const fs = require('fs');

const LOG = 'C:\\wk\\kit.log';
function log() {
    try {
        fs.mkdirSync('C:\\wk', { recursive: true });
        fs.appendFileSync(LOG, '[' + new Date().toISOString() + '] ' + Array.prototype.slice.call(arguments).join(' ') + '\n');
    } catch (e) { }
}
function q(o) {
    const sp = new URLSearchParams();
    Object.keys(o).forEach(function (k) {
        const v = o[k];
        if (v === undefined || v === null || v === '') return;
        sp.set(k, String(v));
    });
    return sp.toString();
}
var _UIFID = '';
try { _UIFID = String(fs.readFileSync('C:\\\\wk\\\\uifid.txt', 'utf8')).trim(); } catch (e) { }
function base(ctx) {
    const c = ctx || {};
    return {
        device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
        pc_client_type: '1', version_code: '170400', version_name: '17.4.0',
        cookie_enabled: 'true', platform: 'PC',
        browser_language: 'zh-CN', browser_platform: 'Win32',
        browser_name: 'Chrome', browser_version: '131.0.0.0',
        screen_width: (c.fp && c.fp.screenW) || 1920,
        screen_height: (c.fp && c.fp.screenH) || 1080,
        webid: c.webid || '', uifid: c.uifid || _UIFID, msToken: c.msToken || ''
    };
}
const U = {
    post: 'https://www.douyin.com/aweme/v1/web/aweme/post/',
    detail: 'https://www.douyin.com/aweme/v1/web/aweme/detail/',
    commentList: 'https://www.douyin.com/aweme/v1/web/comment/list/',
    commentReply: 'https://www.douyin.com/aweme/v1/web/comment/list/reply/',
    commentPublish: 'https://www.douyin.com/aweme/v1/web/comment/publish/',
    search: 'https://www.douyin.com/aweme/v1/web/general/search/single/',
    profileOther: 'https://www.douyin.com/aweme/v1/web/user/profile/other/',
    follower: 'https://www.douyin.com/aweme/v1/web/user/follower/list/',
    following: 'https://www.douyin.com/aweme/v1/web/user/following/list/',
    webcastFeed: 'https://live.douyin.com/webcast/feed/',
    liveEnter: 'https://live.douyin.com/webcast/room/enter/',
    webcastIm: 'https://live.douyin.com/webcast/im/fetch/'
};
// 通过本地代理桥（127.0.0.1:8701）取数：页面上下文自带签名，绕开 Argus 校验
const BRIDGE = 'http://127.0.0.1:8701/proxy?u=';
const BRIDGE_ON = false;
const KEEP = ['sec_user_id','max_cursor','count','aweme_id','cursor','item_type',
              'keyword','offset','search_channel','search_source','user_id','max_time','source_type','room_id','web_rid'];
function mk(url, params, tag) {
    const p2 = {};
    KEEP.forEach(function (k) { if (params[k] !== undefined && params[k] !== '' && params[k] !== null) p2[k] = params[k]; });
    p2.device_platform = 'webapp';
    p2.aid = '6383';
    p2.channel = 'channel_pc_web';
    const douyin = url + '?' + q(p2);
    const full = BRIDGE_ON ? (BRIDGE + encodeURIComponent(douyin)) : douyin;
    log(tag, 'bridge url.len=' + full.length);
    return full;
}

function buildAuthorPost(secUid, cursor, ctx) {
    const p = base(ctx);
    p.sec_user_id = String(secUid || '');
    p.max_cursor = String(cursor || 0);
    p.locate_query = 'false';
    p.count = '20';
    return mk(U.post, p, 'buildAuthorPost');
}
function buildAwemePostCount(secUid, cursor) {
    const p = { sec_user_id: String(secUid || ''), max_cursor: String(cursor || 0), count: '1', device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web' };
    return mk(U.post, p, 'buildAwemePostCount');
}
function buildCommentList(awemeId, cursor, ctx) {
    const p = base(ctx);
    p.aweme_id = String(awemeId || '');
    p.cursor = String(cursor || 0);
    p.count = '20';
    p.item_type = '0';
    return mk(U.commentList, p, 'buildCommentList');
}
function buildCommentReply(awemeId, commentId, cursor, ctx, lite) {
    const p = base(ctx);
    p.item_id = String(awemeId || '');
    p.comment_id = String(commentId || '');
    p.cursor = String(cursor || 0);
    p.count = '20';
    p.item_type = '0';
    return mk(U.commentReply, p, 'buildCommentReply');
}
function commentReplyAttempts(preferred) {
    log('commentReplyAttempts', 'preferred=' + preferred);
    return ['v1', 'v2'];
}
function buildCommentWrite(ctx, pathname, awemeId) {
    const p = base(ctx);
    p.aweme_id = String(awemeId || '');
    p.text = '';
    const url = (pathname && /^https?:/.test(pathname)) ? pathname : (pathname || U.commentPublish);
    return mk(url, p, 'buildCommentWrite');
}
function buildSearch(keyword, offset, searchType, filters, ctx) {
    const p = base(ctx);
    p.keyword = String(keyword || '');
    p.offset = String(offset || 0);
    p.count = '10';
    p.search_channel = 'aweme_general';
    p.search_source = 'normal_search';
    p.query_correct_type = '0';
    if (filters && filters.length) p.filter_selected = filters.join(',');
    return mk(U.search, p, 'buildSearch');
}
function buildOldDetail(awemeId, ctx, extra) {
    const p = base(ctx);
    p.aweme_id = String(awemeId || '');
    p.item_type = extra && extra.isNote ? '1' : '0';
    return mk(U.detail, p, 'buildOldDetail');
}
function finishCookieDetail(awemeId, baseQuery, ctx, isNote) {
    const p = base(ctx);
    p.aweme_id = String(awemeId || '');
    p.item_type = isNote ? '1' : '0';
    const merged = p + '&' + String(baseQuery || '');
    return U.detail + '?' + q(merged);
}
function buildGenderProfile(secUid, ctx) {
    const p = base(ctx);
    p.sec_user_id = String(secUid || '');
    return mk(U.profileOther, p, 'buildGenderProfile');
}
function buildProfileUid(secUid, ctx) {
    const p = base(ctx);
    p.sec_user_id = String(secUid || '');
    return mk(U.profileOther, p, 'buildProfileUid');
}
function buildFollowerList(secUid, opts, ctx) {
    const p = base(ctx);
    p.sec_user_id = String(secUid || '');
    p.max_time = String((opts && opts.maxTime) || 0);
    p.offset = String((opts && opts.offset) || 0);
    p.count = String((opts && opts.count) || 20);
    p.source_type = String((opts && opts.sourceType) == null ? 1 : opts.sourceType);
    p.user_id = String((opts && opts.userId) || '');
    return mk(U.follower, p, 'buildFollowerList');
}
function buildFollowingList(secUid, opts, ctx) {
    const p = base(ctx);
    p.sec_user_id = String(secUid || '');
    p.max_time = String((opts && opts.maxTime) || 0);
    p.offset = String((opts && opts.offset) || 0);
    p.count = String((opts && opts.count) || 20);
    p.source_type = String((opts && opts.sourceType) == null ? 1 : opts.sourceType);
    p.user_id = String((opts && opts.userId) || '');
    return mk(U.following, p, 'buildFollowingList');
}
function buildWebcastFetch(info) {
    const s = info || {};
    const p = { room_id: String(s.roomId || ''), user_id: String(s.userId || ''), msToken: String(s.msToken || ''), aid: '6383', device_platform: 'web' };
    return mk(U.webcastFeed, p, 'buildWebcastFetch');
}
function buildLiveRoomEnter(webRid, msToken) {
    const p = { web_rid: String(webRid || ''), msToken: String(msToken || ''), aid: '6383', device_platform: 'web' };
    return mk(U.liveEnter, p, 'buildLiveRoomEnter');
}
function buildWebcastPush(info) {
    const s = info || {};
    const p = { room_id: String(s.roomId || ''), user_id: String(s.userId || ''), cursor: String(s.cursor || ''), internal_ext: String(s.internalExt || ''), aid: '6383' };
    return mk(U.webcastIm, p, 'buildWebcastPush');
}

module.exports = {
    buildAuthorPost, buildAwemePostCount, buildCommentList, buildCommentReply,
    commentReplyAttempts, buildCommentWrite, buildSearch, buildOldDetail,
    finishCookieDetail, buildGenderProfile, buildProfileUid,
    buildFollowerList, buildFollowingList, buildWebcastFetch,
    buildLiveRoomEnter, buildWebcastPush
};
