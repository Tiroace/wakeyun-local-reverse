'use strict';

/**
 * 直连接口的参数和签名不在安装包里。
 * 开发时读服务器目录里的组件；正式包只向授权服务器要拼好的请求。
 */

const fs = require('fs');
const path = require('path');

let diskMod = null;

function isPackagedApp() {
    try {
        const electron = require('electron');
        if (electron && electron.app && electron.app.isPackaged) return true;
    } catch (e) {}
    if (__dirname.includes('app.asar')) return true;
    // npm start：本地没有 server-files 组件时，走授权服务器，和打包版同一条路径
    try { return !fs.existsSync(diskFile()); } catch (e) { return true; }
}

function diskFile() {
    return path.join(__dirname, '..', 'server-files', 'core-kit', 'web-protocol.js');
}

function loadDisk() {
    if (diskMod) return diskMod;
    const file = diskFile();
    if (!fs.existsSync(file)) {
        const err = new Error('授权组件未就绪');
        err.code = 'LICENSE_RUNTIME';
        throw err;
    }
    diskMod = require(file);
    return diskMod;
}

function slimCtx(ctx) {
    const src = ctx || {};
    const fp = src.fp || {};
    return {
        ua: src.ua || '',
        webid: src.webid || '',
        uifid: src.uifid || '',
        verifyFp: src.verifyFp || '',
        msToken: src.msToken || '',
        signVariant: src.signVariant || '',
        authorPageUrl: src.authorPageUrl || '',
        fp: {
            cores: fp.cores || 0,
            memory: fp.memory || 0,
            screenW: fp.screenW || 0,
            screenH: fp.screenH || 0,
        },
    };
}

function callRemote(method, args) {
    return require('./core-remote').callAsync('feature-ops', method, args);
}

function run(method, args, local) {
    if (!isPackagedApp()) return Promise.resolve(local(loadDisk()));
    return callRemote(method, args);
}

function buildCommentList(awemeId, cursor, ctx) {
    const slim = slimCtx(ctx);
    return run('buildCommentList', [String(awemeId || ''), String(cursor || 0), slim], (mod) => mod.buildCommentList(awemeId, cursor, slim));
}

function buildCommentReply(awemeId, commentId, cursor, ctx, lite) {
    const slim = slimCtx(ctx);
    return run('buildCommentReply', [String(awemeId || ''), String(commentId || ''), String(cursor || 0), slim, !!lite], (mod) => mod.buildCommentReply(awemeId, commentId, cursor, slim, !!lite));
}

function commentReplyAttempts(preferred) {
    const sign = String(preferred || 'v1');
    return run('commentReplyAttempts', [sign], (mod) => mod.commentReplyAttempts(sign));
}

function buildCommentWrite(ctx, pathname, awemeId) {
    const slim = slimCtx(ctx);
    return run('buildCommentWrite', [slim, String(pathname || ''), String(awemeId || '')], (mod) => mod.buildCommentWrite(slim, pathname, awemeId));
}

function buildAwemePostCount(secUid, cursor) {
    return run('buildAwemePostCount', [String(secUid || ''), String(cursor || 0)], (mod) => mod.buildAwemePostCount(secUid, cursor));
}

function buildAuthorPost(secUid, cursor, ctx) {
    const slim = slimCtx(ctx);
    return run('buildAuthorPost', [String(secUid || ''), String(cursor || 0), slim], (mod) => mod.buildAuthorPost(secUid, cursor, slim));
}

function buildSearch(keyword, offset, searchType, filters, ctx) {
    const slim = slimCtx(ctx);
    const filt = Array.isArray(filters) ? filters : null;
    return run('buildSearch', [String(keyword || ''), String(offset || 0), String(searchType || ''), filt, slim], (mod) => mod.buildSearch(keyword, offset, searchType, filt, slim));
}

function buildOldDetail(awemeId, ctx, opts) {
    const slim = slimCtx(ctx);
    const extra = {
        quick: !!(opts && opts.quick),
        isNote: !!(opts && opts.isNote),
    };
    return run('buildOldDetail', [String(awemeId || ''), slim, extra], (mod) => mod.buildOldDetail(awemeId, slim, extra));
}

function finishCookieDetail(awemeId, baseQuery, ctx, isNote) {
    const slim = slimCtx(ctx);
    return run('finishCookieDetail', [String(awemeId || ''), String(baseQuery || ''), slim, !!isNote], (mod) => mod.finishCookieDetail(awemeId, baseQuery, slim, !!isNote));
}

function buildGenderProfile(secUid, ctx) {
    const slim = slimCtx(ctx);
    return run('buildGenderProfile', [String(secUid || ''), slim], (mod) => mod.buildGenderProfile(secUid, slim));
}

function buildProfileUid(secUid, ctx) {
    const slim = slimCtx(ctx);
    return run('buildProfileUid', [String(secUid || ''), slim], (mod) => mod.buildProfileUid(secUid, slim));
}

function slimOpts(opts) {
    const src = opts || {};
    return {
        maxTime: Number(src.maxTime) || 0,
        offset: Number(src.offset) || 0,
        count: Number(src.count) || 0,
        sourceType: src.sourceType == null ? 1 : src.sourceType,
        userId: String(src.userId || ''),
    };
}

function buildFollowerList(secUid, opts, ctx) {
    const slim = slimCtx(ctx);
    const plain = slimOpts(opts);
    return run('buildFollowerList', [String(secUid || ''), plain, slim], (mod) => mod.buildFollowerList(secUid, plain, slim));
}

function buildFollowingList(secUid, opts, ctx) {
    const slim = slimCtx(ctx);
    const plain = slimOpts(opts);
    return run('buildFollowingList', [String(secUid || ''), plain, slim], (mod) => mod.buildFollowingList(secUid, plain, slim));
}

function buildWebcastFetch(info) {
    const src = info || {};
    const plain = {
        roomId: String(src.roomId || ''),
        userId: String(src.userId || ''),
        msToken: String(src.msToken || ''),
    };
    return run('buildWebcastFetch', [plain], (mod) => mod.buildWebcastFetch(plain));
}

function buildLiveRoomEnter(webRid, msToken) {
    const rid = String(webRid || '');
    const token = String(msToken || '');
    return run('buildLiveRoomEnter', [rid, token], (mod) => mod.buildLiveRoomEnter(rid, token));
}

function buildWebcastPush(info) {
    const src = info || {};
    const plain = {
        roomId: String(src.roomId || ''),
        userId: String(src.userId || ''),
        cursor: String(src.cursor || ''),
        internalExt: String(src.internalExt || ''),
    };
    return run('buildWebcastPush', [plain], (mod) => mod.buildWebcastPush(plain));
}

function signConvFields(priPem, fields) {
    const pem = String(priPem || '');
    const src = fields || {};
    const plain = {
        content: src.content == null ? undefined : String(src.content),
        conversation_id: src.conversation_id == null ? undefined : String(src.conversation_id),
        conversation_short_id: src.conversation_short_id == null ? undefined : String(src.conversation_short_id),
    };
    return run('signConvFields', [pem, plain], () => require(path.join(__dirname, '..', 'server-files', 'core-kit', 'ticket-guard')).signConvFields(pem, plain));
}

module.exports = {
    buildCommentList,
    buildCommentReply,
    commentReplyAttempts,
    buildCommentWrite,
    buildAwemePostCount,
    buildAuthorPost,
    buildSearch,
    buildOldDetail,
    finishCookieDetail,
    buildGenderProfile,
    buildProfileUid,
    buildFollowerList,
    buildFollowingList,
    buildWebcastFetch,
    buildWebcastPush,
    buildLiveRoomEnter,
    signConvFields,
};
