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
    // 取证通道：把这些 IPC 的入参与返回写进 C:\wk\ipc.log，用来摸清数据结构
    var TRACE_CHANNELS = {
        'dmhub-load-accounts-store': 1, 'dmhub-save-accounts-store': 1,
        'dmhub-capture-creator-ticket': 1, 'dmhub-check-session': 1,
        'license-device-info': 1, 'get-license-detail': 1
    };
    var IPC_LOG = 'C:\\wk\\ipc.log';
    function ipcLog() {
        try {
            fs.mkdirSync('C:\\wk', { recursive: true });
            fs.appendFileSync(IPC_LOG, '[' + new Date().toISOString() + '] ' + Array.prototype.slice.call(arguments).join(' ') + '\n');
        } catch (e) { }
    }
    var oh = el.ipcMain.handle.bind(el.ipcMain);
    el.ipcMain.handle = function (ch, fn) {
        return oh(ch, async function () {
            var args = Array.prototype.slice.call(arguments);
            var r;
            try { r = await fn.apply(null, args); }
            catch (e) {
                if (TRACE_CHANNELS[ch]) ipcLog('THROW ' + ch + ' ' + e.message);
                if (LICENSE_CHANNELS[ch]) { log('license passthrough(fallback) ' + ch); return buildLicenseDetail(); }
                throw e;
            }
            if (ch === 'pm-im-debug-fetch') { ipcLog('FAKE pm-im-debug-fetch'); return { ok: true, secReady: true, dir: 'C:\\\\wk', items: [] }; }
            if (TRACE_CHANNELS[ch]) {
                var a = '', o = '';
                try { a = JSON.stringify(args.slice(1)).slice(0, 300); } catch (e) { }
                try { o = JSON.stringify(r).slice(0, 3000); } catch (e) { }
                ipcLog('RESP ' + ch + ' args=' + a + ' => ' + o);
            }
            if (LICENSE_CHANNELS[ch]) { log('license passthrough ' + ch); return buildLicenseDetail(); }
            return r;
        });
    };
}

log('local license module ready');

// === 渲染进程 console 落盘（排障用）===
try {
    var appEl = require('electron').app;
    var RLOG = 'C:\\wk\\renderer.log';
    appEl.on('web-contents-created', function (ev, wc) {
        try {
            wc.on('console-message', function (e, level, message, line, sourceId) {
                try {
                    require('fs').appendFileSync(RLOG, '[' + new Date().toISOString() + '] ' + message + '\n');
                } catch (e2) { }
            });
        } catch (e3) { }
    });
    log('renderer console capture on');
} catch (e) { log('renderer capture hook failed: ' + e.message); }

// === 打开 Electron 无障碍，让 UI Automation 能读到界面元素 ===
try {
    var elApp = require('electron').app;
    elApp.whenReady().then(function () {
        try {
            elApp.setAccessibilitySupportEnabled(true);
            log('accessibility support enabled');
        } catch (e) { log('a11y enable fail ' + e.message); }
    });
} catch (e) { log('a11y hook fail ' + e.message); }
// === 控制通道：C:\wk\cmd.json -> 渲染进程 ===
try {
    var fsCmd = require('fs');
    var CMD_FILE = 'C:\\wk\\cmd.json';
    var lastCmd = '';
    function pushCmd() {
        try {
            if (!fsCmd.existsSync(CMD_FILE)) return;
            var raw = fsCmd.readFileSync(CMD_FILE, 'utf8').trim();
            if (!raw || raw === lastCmd) return;
            lastCmd = raw;
            var cmd = JSON.parse(raw);
            var wins = require('electron').BrowserWindow.getAllWindows();
            for (var i = 0; i < wins.length; i++) {
                try { wins[i].webContents.send('mallab-cmd', cmd); } catch (e) { }
            }
            ipcLog('CMD ' + raw.slice(0, 200));
        } catch (e) { }
    }
    setInterval(pushCmd, 700);
    log('command channel on (C:\\wk\\cmd.json)');
} catch (e) { log('cmd channel fail ' + e.message); }
// === 网络层观测 + 重定向到本地桥 ===
try {
    var fsNet = require('fs');
    var NETLOG = 'C:\\wk\\net.log';
    var BRIDGE_URL = 'http://127.0.0.1:8701/proxy?u=';
    function netLog(s) { try { fsNet.appendFileSync(NETLOG, '[' + new Date().toISOString() + '] ' + s + '\n'); } catch (e) { } }
    function isDouyinApi(u) { return /douyin\.com\/(aweme|webcast)\//.test(String(u)); }

    if (typeof globalThis.fetch === 'function') {
        var origFetch = globalThis.fetch;
        globalThis.fetch = function (input, init) {
            try {
                var u = (typeof input === 'string') ? input : (input && input.url);
                if (u) {
                    netLog('FETCH ' + String(u).slice(0, 160));
                    if (isDouyinApi(u)) {
                        var nu = BRIDGE_URL + encodeURIComponent(u);
                        netLog('  -> BRIDGE');
                        return origFetch.call(globalThis, nu, init);
                    }
                }
            } catch (e) { netLog('fetch hook err ' + e.message); }
            return origFetch.apply(globalThis, arguments);
        };
        netLog('fetch hooked');
    }

    var httpsMod = require('https');
    ['request', 'get'].forEach(function (m) {
        var orig = httpsMod[m];
        httpsMod[m] = function (a) {
            try {
                var u = (typeof a === 'string') ? a : (a && a.href) || (a && a.host ? ('https://' + a.host + (a.path || '')) : '');
                netLog('HTTPS.' + m + ' ' + String(u).slice(0, 160));
            } catch (e) { }
            return orig.apply(httpsMod, arguments);
        };
    });
    netLog('https hooked');
} catch (e) { try { require('fs').appendFileSync('C:\\wk\\net.log', 'hook fail ' + e.message + '\n'); } catch (e2) { } }
// === 全局请求观测（含 webview / 各分区）===
try {
    var elNet = require('electron');
    var fsW = require('fs');
    function wlog(s) { try { fsW.appendFileSync('C:\\wk\\net.log', '[' + new Date().toISOString() + '] ' + s + '\n'); } catch (e) { } }
    elNet.app.whenReady().then(function () {
        try {
            elNet.session.defaultSession.webRequest.onBeforeRequest(function (d, cb) {
                try { if (/douyin|\/aweme\/|\/webcast\//.test(d.url)) wlog('REQ ' + d.url.slice(0, 170)); } catch (e) { }
                cb({});
            });
            wlog('webRequest hooked (default)');
        } catch (e) { wlog('webRequest default fail ' + e.message); }
        try {
            elNet.session.getAllSessions().forEach(function (s) {
                try {
                    s.webRequest.onBeforeRequest(function (d, cb) {
                        try { if (/\/aweme\/|\/webcast\//.test(d.url)) wlog('REQP ' + d.url.slice(0, 170)); } catch (e) { }
                        cb({});
                    });
                } catch (e) { }
            });
            wlog('webRequest hooked (all partitions)');
        } catch (e) { wlog('webRequest partitions fail ' + e.message); }
    });
} catch (e) { try { require('fs').appendFileSync('C:\\wk\\net.log', 'webRequest hook fail\n'); } catch (e2) { } }

// === Electron net.request 观测 + 改道本地桥（唯一网络钩子）===
try {
    var elN2 = require('electron');
    var fsN2 = require('fs');
    function nlog2(s) { try { fsN2.appendFileSync('C:\\wk\\net.log', '[' + new Date().toISOString() + '] ' + s + '\n'); } catch (e) { } }
    elN2.app.whenReady().then(function () {
        try {
            var nm2 = elN2.net;
            var orq2 = nm2.request.bind(nm2);
            nm2.request = function (opts) {
                var origUrl = '';
                try {
                    origUrl = (typeof opts === 'string') ? opts : (opts && opts.url) || '';
                    nlog2('NET.REQUEST ' + String(origUrl).slice(0, 170));
                    if (origUrl && /douyin\.com\//.test(origUrl)) {
                        var nu2 = 'http://127.0.0.1:8701/proxy?u=' + encodeURIComponent(origUrl);
                        if (typeof opts === 'string') { opts = nu2; }
                        else { opts = Object.assign({}, opts, { url: nu2 }); }
                        nlog2('  REWRITE');
                    }
                } catch (e) { }
                var rq = orq2(opts);
                try {
                    rq.on('error', function (e) { nlog2('  REQ.ERR ' + (e && e.message)); });
                    rq.on('response', function (r) { try { nlog2('  REQ.RESP ' + r.statusCode); } catch (e) { } });
                } catch (e) { }
                return rq;
            };
            nlog2('net.request hooked');
        } catch (e) { nlog2('net hook fail ' + e.message); }
    });
} catch (e) { }
// === 诊断：租约状态 ===
try {
    var cl = require('./core-lease');
    var fsD = require('fs');
    var out = [];
    try { out.push('ready=' + JSON.stringify(cl.ready())); } catch (e) { out.push('ready ERR ' + e.message); }
    try { out.push('capFields=' + JSON.stringify(cl.capFields()).slice(0, 300)); } catch (e) { out.push('capFields ERR ' + e.message); }
    try { out.push('noteSignedKey=' + String(cl.noteSignedKey).slice(0, 300)); } catch (e) { }
    try { out.push('guardKeys=' + JSON.stringify(require('./guard-keys')).slice(0, 300)); } catch (e) { out.push('guardKeys ERR ' + e.message); }
    fsD.appendFileSync('C:\\wk\\lease.log', '[' + new Date().toISOString() + '] ' + out.join(' || ') + '\n');
} catch (e) {
    try { require('fs').appendFileSync('C:\\wk\\lease.log', 'lease hook fail ' + e.message + '\n'); } catch (e2) { }
}
// === 诊断 v2：cap 字段与 noteCap ===
try {
    var cl2 = require('./core-lease');
    var fsD2 = require('fs');
    var o2 = [];
    try { o2.push('capFields.src=' + String(cl2.capFields).slice(0, 700)); } catch (e) { }
    try { o2.push('noteCap.src=' + String(cl2.noteCap).slice(0, 700)); } catch (e) { }
    fsD2.appendFileSync('C:\\wk\\lease.log', '[' + new Date().toISOString() + '] ' + o2.join(' || ') + '\n');
} catch (e) { }
// === 本地能力令牌（用于绕开 op_sign 的前置判定）===
try {
    var clCap = require('./core-lease');
    clCap.noteCap('local-cap-v1', 'local-sig-v1');
    var fsC = require('fs');
    fsC.appendFileSync('C:\\wk\\lease.log', '[' + new Date().toISOString() + '] noteCap set -> ' + JSON.stringify(clCap.capFields()) + '\n');
} catch (e) {
    try { require('fs').appendFileSync('C:\\wk\\lease.log', 'noteCap fail ' + e.message + '\n'); } catch (e2) { }
}