/**
 * core-remote.js — 原厂"远程执行"通道的本地替代实现
 *
 * 原厂行为：core_call(kit, fn, args) → Worker + TLS pin → 授权服务器执行 → 回传 core_result
 * 本实现：同样的调用契约，改为路由到本地实现（./local-kits），零网络。
 *
 * 兼容原模块导出的 { configure, call, callAsync }。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const LOG_PATH = (function () {
    const tmp = process.env.TEMP || process.env.TMP || 'C:\\Windows\\Temp';
    const preferred = 'C:\\wk\\corecall.log';
    try {
        fs.mkdirSync('C:\\wk', { recursive: true });
        fs.appendFileSync(preferred, '');
        return preferred;
    } catch (e) {
        return path.join(tmp, 'wakeyun-corecall.log');
    }
})();

function log() {
    const line = '[' + new Date().toISOString() + '] ' + Array.prototype.slice.call(arguments).join(' ') + '\n';
    try { fs.appendFileSync(LOG_PATH, line); } catch (e) { }
}

let localKits = null;
function getKits() {
    if (localKits) return localKits;
    localKits = require('./local-kits');
    return localKits;
}

function configure(opts) {
    const o = opts || {};
    log('CONFIGURE url=' + String(o.url || '').slice(0, 80) + ' pins=' + ((o.pins || []).length) +
        ' tlsName=' + String(o.tlsName || '') + ' → 本地路由，不建立任何网络通道');
}

async function callAsync(kit, method, args) {
    let brief;
    try { brief = JSON.stringify(args); } catch (e) { brief = String(args); }
    log('CORE_CALL ' + kit + '.' + method + ' args=' + String(brief).slice(0, 300));
    try {
        const r = await getKits().invoke(kit, method, args);
        let out; try { out = JSON.stringify(r); } catch (e) { out = String(r); }
        log('LOCAL_OK ' + kit + '.' + method + ' => ' + String(out).slice(0, 300));
        return probe(kit + '.' + method, r);
    } catch (e) {
        log('LOCAL_ERR ' + kit + '.' + method + ' ' + (e && e.code ? e.code : '') + ' ' + (e && e.message));
        throw e;
    }
}

/* ---------------- 结果形状探针（WK_PROBE=1 时启用） ----------------
 * 目的：记录 UI 到底读返回值的哪些字段，用来把本地实现的返回结构对齐。
 * 只记录路径，不改变行为：读到的属性若不存在，返回一个可继续链式访问的占位对象。
 */
const PROBE = String(process.env.WK_PROBE || '') === '1';
const PROBE_LOG = 'C:\\wk\\shape.log';
const seenPaths = Object.create(null);
let probeDepthGuard = 0;

function probeLog(msg) {
    try { fs.appendFileSync(PROBE_LOG, '[' + new Date().toISOString() + '] ' + msg + '\n'); } catch (e) { }
}

function probe(tag, value) {
    if (!PROBE || value === null || value === undefined) return value;
    if (typeof value !== 'object') return value;
    return makeProxy(tag, '', value, 0);
}

function makeProxy(tag, path, target, depth) {
    if (depth > 6) return target;
    return new Proxy(target, {
        get: function (t, k) {
            if (typeof k === 'symbol') return t[k];
            const p = path ? path + '.' + String(k) : String(k);
            const key = tag + ' :: ' + p;
            if (!seenPaths[key]) {
                seenPaths[key] = 1;
                probeLog('READ ' + key + ' exists=' + (k in t));
            }
            const v = t[k];
            if (v !== undefined && v !== null && typeof v === 'object') return makeProxy(tag, p, v, depth + 1);
            if (v !== undefined) return v;
            // 不存在的属性：给个可继续访问的占位，避免 UI 抛错中断观察
            return makeProxy(tag, p, {}, depth + 1);
        }
    });
}

function call(kit, method, args) { return callAsync(kit, method, args); }

log('MODULE LOAD core-remote.local pid=' + process.pid + ' log=' + LOG_PATH);

module.exports = { configure, call, callAsync, __local: true, __logPath: LOG_PATH };
