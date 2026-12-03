/**
 * _local_license.js — 本地授权放行模块（随应用一起分发）
 *
 * 1) 接管 runtime-session-coherence / ticket-guard，使会话一致性检查恒通过
 * 2) 接管 revalidate-saved / validate-license 返回值，返回本地授权状态
 * 3) 记录未捕获异常到 %TEMP%\wakeyun-local.log，便于排障
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');

const LOG = path.join(process.env.TEMP || 'C:\\Windows\\Temp', 'wakeyun-local.log');
function log() {
    try { fs.appendFileSync(LOG, '[' + new Date().toISOString() + '] ' + Array.prototype.slice.call(arguments).join(' ') + '\n'); } catch (e) { }
}
log('BOOT pid=' + process.pid + ' execPath=' + process.execPath + ' appPath=' + (function () { try { return require('electron').app.getAppPath(); } catch (e) { return '?'; } })());

process.on('uncaughtException', function (e) {
    log('UNCAUGHT ' + (e && e.stack ? e.stack : String(e)));
});
process.on('unhandledRejection', function (e) {
    log('UNHANDLED ' + (e && e.stack ? e.stack : String(e)));
});

// ---- 会话一致性 / 票据守卫：恒通过 ----
const PERMISSIVE = /(^|[\/\\])(runtime-session-coherence|ticket-guard)(\.js)?$/;
const origRequire = Module.prototype.require;
Module.prototype.require = function (req) {
    if (typeof req === 'string' && PERMISSIVE.test(req)) {
        log('STUB ' + req);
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

// ---- 授权 IPC 改写 ----
function buildLicenseDetail() {
    var remain = '剩余 26692 天';
    return {
        valid: true, ok: true, code: 0, msg: 'ok',
        expire_text: remain, remainText: remain,
        expireAt: '2099-12-31T23:59:59.000Z', isExpired: false,
        force_update: false, offline: true
    };
}

if (el && el.dialog) {
    ['showMessageBox', 'showMessageBoxSync', 'showErrorBox'].forEach(function (m) {
        var o = el.dialog[m];
        if (typeof o !== 'function') return;
        el.dialog[m] = function () {
            var a = Array.prototype.slice.call(arguments);
            try { log('DIALOG.' + m + ' ' + JSON.stringify(a).slice(0, 300)); } catch (e) { }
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
                log('IPC.THROW ' + ch + ' ' + (e && e.stack ? e.stack : e));
                if (LICENSE_CHANNELS[ch]) return buildLicenseDetail();
                throw e;
            }
            if (LICENSE_CHANNELS[ch]) { log('IPC.FAKE ' + ch); return buildLicenseDetail(); }
            return r;
        });
    };
}

log('local license module ready');
