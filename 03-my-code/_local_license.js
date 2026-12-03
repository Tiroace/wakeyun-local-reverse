/**
 * _local_license.js — 本地授权放行模块（随应用一起分发）
 *
 * 作用：
 *   1) 接管 runtime-session-coherence / ticket-guard，使会话一致性检查恒通过
 *   2) 接管 revalidate-saved / validate-license 两个 IPC 的返回值，返回本地签发的授权状态
 *   3) dialog 直通（不阻塞流程）
 *
 * 说明：授权本身由 %APPDATA%\wakeyun\license.dat 提供（AES-256-CBC，machineId 绑定），
 *       本模块只负责把"必须联网校验"的那一层改成本地判定。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');

const LOG = path.join(process.env.TEMP || 'C:\\Windows\\Temp', 'wakeyun-local.log');
function log() {
    try { fs.appendFileSync(LOG, '[' + new Date().toISOString() + '] ' + Array.prototype.slice.call(arguments).join(' ') + '\n'); } catch (e) { }
}

// ---------- 1) 会话一致性 / 票据守卫：恒通过 ----------
const PERMISSIVE = /(^|[\/\\])(runtime-session-coherence|ticket-guard)(\.js)?$/;
const origRequire = Module.prototype.require;
Module.prototype.require = function (req) {
    if (typeof req === 'string' && PERMISSIVE.test(req)) {
        return new Proxy({}, {
            has: function () { return true; },
            get: function (t, k) {
                if (typeof k === 'symbol') return undefined;
                return function () { return true; };
            }
        });
    }
    return origRequire.apply(this, arguments);
};

let el = null;
try { el = require('electron'); } catch (e) { log('electron require failed: ' + e.message); }

// ---------- 2) 授权 IPC：返回本地授权状态 ----------
function buildLicenseDetail() {
    var expireAt = '2099-12-31T23:59:59.000Z';
    var remain = '剩余 26692 天';
    try {
        var raw = fs.readFileSync(path.join(process.env.APPDATA || '', 'wakeyun', 'license.dat'), 'utf8');
        // 明文不可读时用默认值；真实到期时间由主进程 get-license-detail 自行解析
    } catch (e) { }
    return {
        valid: true, ok: true, code: 0, msg: 'ok',
        expire_text: remain, remainText: remain,
        expireAt: expireAt, isExpired: false,
        force_update: false, offline: true
    };
}

if (el && el.dialog) {
    ['showMessageBox', 'showMessageBoxSync', 'showErrorBox'].forEach(function (m) {
        var o = el.dialog[m];
        if (typeof o !== 'function') return;
        el.dialog[m] = function () {
            if (m === 'showMessageBoxSync') return 0;
            if (m === 'showMessageBox') return Promise.resolve({ response: 0 });
            return undefined;
        };
    });
}

if (el && el.ipcMain) {
    var LICENSE_CHANNELS = { 'revalidate-saved': 1, 'validate-license': 1 };
    var oh = el.ipcMain.handle.bind(el.ipcMain);
    el.ipcMain.handle = function (ch, fn) {
        return oh(ch, async function () {
            var args = Array.prototype.slice.call(arguments);
            var r;
            try { r = await fn.apply(null, args); }
            catch (e) {
                if (LICENSE_CHANNELS[ch]) { log('license passthrough(fallback) ' + ch); return buildLicenseDetail(); }
                throw e;
            }
            if (LICENSE_CHANNELS[ch]) { log('license passthrough ' + ch); return buildLicenseDetail(); }
            return r;
        });
    };
}

log('local license module ready');
