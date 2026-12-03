'use strict';

/**
 * 新接口采集的参数和签名不在安装包里。
 * 开发时读服务器目录里的组件；正式包只向授权服务器要结果。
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
    return path.join(__dirname, '..', 'server-files', 'core-kit', 'new-api.js');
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
        fp: {
            cores: fp.cores || 0,
            memory: fp.memory || 0,
            screenW: fp.screenW || 0,
            screenH: fp.screenH || 0,
        },
    };
}

function roomPageSlice(html) {
    const raw = String(html || '');
    const scripts = raw.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || [];
    const hit = scripts.filter((tag) => tag.indexOf('roomId') >= 0);
    const text = (hit.length ? hit : [raw.slice(0, 400000)]).join('\n');
    return text.length > 1200000 ? text.slice(0, 1200000) : text;
}

function callRemote(method, args) {
    return require('./core-remote').callAsync('feature-ops', method, args);
}

function run(method, args, local) {
    if (!isPackagedApp()) return Promise.resolve(local(loadDisk()));
    return callRemote(method, args);
}

function buildAwemeDetailQuery(awemeId, ctx) {
    const slim = slimCtx(ctx);
    return run('buildAwemeDetailQuery', [String(awemeId || ''), slim], (mod) => mod.buildAwemeDetailQuery(awemeId, slim));
}

function signAwemeDetailUrl(query, uifid, ts) {
    return run('signAwemeDetailUrl', [String(query || ''), String(uifid || ''), ts == null ? null : Number(ts)], (mod) => mod.signAwemeDetailUrl(query, uifid, ts));
}

function buildLiveSearchQuery(keyword, offset, count, ctx) {
    const slim = slimCtx(ctx);
    return run('buildLiveSearchQuery', [String(keyword || ''), String(offset == null ? '0' : offset), Number(count) || 15, slim], (mod) => mod.buildLiveSearchQuery(keyword, offset, count, slim));
}

function parseLiveRoomPageHtml(html) {
    const slice = roomPageSlice(html);
    return run('parseLiveRoomPageHtml', [slice], (mod) => mod.parseLiveRoomPageHtml(slice));
}

module.exports = {
    buildAwemeDetailQuery,
    signAwemeDetailUrl,
    buildLiveSearchQuery,
    parseLiveRoomPageHtml,
};
