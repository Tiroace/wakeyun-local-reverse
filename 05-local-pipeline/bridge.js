#!/usr/bin/env node
/**
 * bridge.js —— 本地代理桥：给应用提供「带签名」的抖音接口数据
 *
 * 原理：应用自己发请求会被 ArgusSecurityPlugin 拦（缺 a_bogus 签名）。
 *       这里用已登录的 Playwright 页面上下文去请求（页面自己带签名），
 *       把 JSON 原样回给应用。
 *
 * 用法：node bridge.js [--port 8701]
 * 接口：
 *   GET /proxy?u=<base64url(完整抖音URL)>   代理任意抖音接口
 *   GET /health                             健康检查
 *   GET /stats                              调用统计
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const B = require('./lib/browser');

function arg(name, def) { const i = process.argv.indexOf('--' + name); return i >= 0 ? process.argv[i + 1] : def; }
const PORT = Number(arg('port', 8701));
const LOG = 'C:\\wk\\bridge.log';
const stats = { ok: 0, err: 0, byHost: {} };

function log(s) {
    try { fs.mkdirSync('C:\\wk', { recursive: true }); fs.appendFileSync(LOG, '[' + new Date().toISOString() + '] ' + s + '\n'); } catch (e) { }
}
function b64d(s) { return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); }
function b64e(s) { return Buffer.from(String(s), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

let holder = null, page = null, ready = false;

async function ensurePage() {
    if (ready && page && !page.isClosed()) return page;
    holder = await B.launch({ profile: 'p1' });
    page = await holder.page();
    await page.goto('https://www.douyin.com/', { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => { });
    await page.waitForTimeout(2000);
    ready = true;
    log('page ready');
    return page;
}

async function proxyFetch(targetUrl) {
    const p = await ensurePage();
    const host = (() => { try { return new URL(targetUrl).host; } catch (e) { return '?'; } })();
    const res = await p.evaluate(async function (u) {
        try {
            const r = await fetch(u, { credentials: 'include' });
            const t = await r.text();
            return { status: r.status, text: t };
        } catch (e) { return { status: 0, text: '', error: e.message }; }
    }, targetUrl);
    stats.byHost[host] = (stats.byHost[host] || 0) + 1;
    if (res.status === 200) stats.ok++; else stats.err++;
    return res;
}

const server = http.createServer(async function (req, res) {
    const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
    };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }

    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/health') {
        res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors));
        res.end(JSON.stringify({ ok: true, ready: ready, stats: stats }));
        return;
    }
    if (u.pathname === '/stats') {
        res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, cors));
        res.end(JSON.stringify(stats));
        return;
    }
    if (u.pathname === '/proxy') {
        const raw = u.searchParams.get('u') || '';
        let target = '';
        try { target = raw.startsWith('http') ? raw : b64d(raw); } catch (e) { }
        if (!target) {
            res.writeHead(400, Object.assign({ 'Content-Type': 'application/json' }, cors));
            res.end(JSON.stringify({ error: 'missing u' }));
            return;
        }
        try {
            const r = await proxyFetch(target);
            log('proxy ' + target.slice(0, 100) + ' -> ' + r.status + ' len=' + (r.text || '').length);
            res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, cors));
            res.end(r.text || '{}');
        } catch (e) {
            log('proxy ERR ' + e.message);
            res.writeHead(502, Object.assign({ 'Content-Type': 'application/json' }, cors));
            res.end(JSON.stringify({ error: e.message }));
        }
        return;
    }
    res.writeHead(404, cors);
    res.end('not found');
});

server.listen(PORT, '127.0.0.1', async function () {
    log('bridge listening on ' + PORT);
    console.log('bridge listening on http://127.0.0.1:' + PORT);
    try { await ensurePage(); console.log('browser page ready'); } catch (e) { console.error('page init fail:', e.message); }
});

process.on('SIGINT', async function () { try { await holder.close(); } catch (e) { } process.exit(0); });
