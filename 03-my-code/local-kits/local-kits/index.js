/**
 * local-kits/index.js — 三个原厂"服务器远程执行"kit 的本地实现注册表
 *
 * 原厂架构里 core_call(kit, fn, args) 是把指令发给授权服务器、由服务器执行后回传结果。
 * 本模块把同样的 (kit, fn, args) 契约在本地实现，供 core-remote.js 路由调用。
 *
 * kit：live-barrage（直播间采集/解析） / im-protocol（私信协议） / feature-ops（互动运营）
 */
'use strict';

const barrage = require('./barrage');
const im = require('./im');
const ops = require('./ops');
const proto = require('./protocol-impl');

const KITS = {
    'live-barrage': barrage,
    'im-protocol': im,
    'feature-ops': Object.assign({}, ops, proto)
};

/**
 * 调用本地实现
 * @param {string} kit   kit 名
 * @param {string} fn    方法名
 * @param {Array}  args  参数数组（与原厂 core_args 对齐）
 * @returns {Promise<any>}
 */
async function invoke(kit, fn, args) {
    const mod = KITS[kit];
    if (!mod) {
        const err = new Error('unknown kit: ' + kit);
        err.code = 'LOCAL_KIT_UNKNOWN';
        throw err;
    }
    const impl = mod[fn];
    if (typeof impl !== 'function') {
        const err = new Error('unknown method: ' + kit + '.' + fn);
        err.code = 'LOCAL_METHOD_UNKNOWN';
        throw err;
    }
    return await impl.apply(null, Array.isArray(args) ? args : []);
}

/** 列出全部 kit 与可用方法（自检与文档用） */
function describe() {
    const out = {};
    for (const [kit, mod] of Object.entries(KITS)) {
        out[kit] = Object.keys(mod).filter(function (k) {
            return typeof mod[k] === 'function' && k.charAt(0) !== '_';
        });
    }
    return out;
}

module.exports = { invoke, describe, KITS };
