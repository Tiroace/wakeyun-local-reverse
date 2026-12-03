/**
 * 正式包调用五份核心时走授权服务器。这里不保存、也不接收脚本原文。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');

let url = '';
let pins = [];
let tlsName = '';
let fieldsFn = null;
let worker = null;
let seq = 0;

function configure(opts = {}) {
    url = String(opts.url || '');
    pins = Array.isArray(opts.pins) ? opts.pins.slice() : [];
    tlsName = String(opts.tlsName || '');
    fieldsFn = typeof opts.fields === 'function' ? opts.fields : null;
}

function workerFile() {
    try {
        const unpacked = path.join(process.resourcesPath || '', 'app.asar.unpacked', 'core-fetch-worker.js');
        if (fs.existsSync(unpacked)) return unpacked;
    } catch (e) {}
    return path.join(__dirname, 'core-fetch-worker.js');
}

function ensureWorker() {
    if (worker) return worker;
    worker = new Worker(workerFile(), { workerData: { pins, tlsName } });
    worker.on('error', () => { worker = null; });
    worker.on('exit', () => { worker = null; });
    return worker;
}

function encode(v) {
    if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __b64: Buffer.from(v).toString('base64') };
    if (Array.isArray(v)) return v.map(encode);
    if (v && typeof v === 'object') {
        const out = {};
        for (const k of Object.keys(v)) out[k] = encode(v[k]);
        return out;
    }
    if (typeof v === 'bigint') return v.toString();
    return v;
}

function decode(v) {
    if (Array.isArray(v)) return v.map(decode);
    if (v && typeof v === 'object') {
        const keys = Object.keys(v);
        if (keys.length === 1 && keys[0] === '__b64' && typeof v.__b64 === 'string') {
            return Buffer.from(v.__b64, 'base64');
        }
        const out = {};
        for (const k of keys) out[k] = decode(v[k]);
        return out;
    }
    return v;
}

function formBody(fields) {
    return Object.entries(fields).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v ?? '')}`).join('&');
}

const SYNC_BODY_CAP = 4 * 1024 * 1024;

function takeBody(view, sab) {
    const state = Atomics.load(view, 0);
    if (state !== 1) {
        return { valid: false, msg: state === 2 ? '响应过大' : '请求超时，请检查网络后重试', offline: true };
    }
    const len = Atomics.load(view, 1);
    const text = Buffer.from(new Uint8Array(sab, 8, len)).toString('utf8');
    try { return JSON.parse(text); }
    catch (e) { return { valid: false, msg: '响应格式错误', offline: true }; }
}

function beginPost(fields) {
    if (!url || !fieldsFn) {
        const err = new Error('授权组件未就绪');
        err.code = 'LICENSE_RUNTIME';
        throw err;
    }
    const body = formBody(fields);
    const timeoutMs = Buffer.byteLength(body) > 100000 ? 120000 : 20000;
    const id = ++seq;
    const sab = new SharedArrayBuffer(8 + SYNC_BODY_CAP);
    const view = new Int32Array(sab);
    ensureWorker().postMessage({ id, url, body, timeoutMs, sab, tlsName });
    return { view, sab, timeoutMs };
}

// 结果只在这次请求里用完就丢掉，不在客户端留一份。
function postAsync(fields) {
    let started;
    try { started = beginPost(fields); }
    catch (e) { return Promise.reject(e); }
    const { view, sab, timeoutMs } = started;
    return new Promise((resolve) => {
        let settled = false;
        const finish = (val) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(val);
        };
        const read = () => finish(takeBody(view, sab));
        const timer = setTimeout(read, timeoutMs + 2000);
        try {
            const watched = Atomics.waitAsync(view, 0, 0, timeoutMs + 2000);
            if (watched && watched.async && watched.value && typeof watched.value.then === 'function') {
                watched.value.then(read, read);
            } else {
                read();
            }
        } catch (e) {
            finish({ valid: false, msg: '授权组件未就绪', offline: true });
        }
    });
}

function unpack(res) {
    if (!res || res.valid !== true) {
        const err = new Error((res && res.msg) || '授权组件未就绪');
        err.code = res && res.code ? res.code : 'LICENSE_RUNTIME';
        throw err;
    }
    if (res.kit_mark) {
        try { require('./core-lease').noteCardMark(res.kit_mark); } catch (e) {}
    }
    return decode(res.core_result);
}

function callFields(kit, method, args) {
    if (typeof fieldsFn !== 'function') {
        const err = new Error('授权组件未就绪');
        err.code = 'LICENSE_RUNTIME';
        throw err;
    }
    return {
        action: 'core_call',
        ...fieldsFn(),
        core_kit: kit,
        core_fn: method,
        core_args: JSON.stringify(encode(Array.isArray(args) ? args : [])),
    };
}

function callAsync(kit, method, args) {
    try {
        return postAsync(callFields(kit, method, args)).then(unpack);
    } catch (e) {
        return Promise.reject(e);
    }
}

function call(kit, method, args) {
    return callAsync(kit, method, args);
}

module.exports = { configure, call, callAsync };
