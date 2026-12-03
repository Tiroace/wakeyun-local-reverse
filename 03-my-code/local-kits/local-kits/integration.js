#!/usr/bin/env node
/**
 * local-kits/integration.js — 端到端集成自检
 *
 * 直接加载 app 目录里的 core-remote.js（本地路由版），走它真正的 callAsync 入口，
 * 验证 (kit, fn, args) → 本地实现 → 结果 这条路是通的，并核对 corecall.log 里
 * 出现 CORE_CALL / LOCAL_OK，而不是 LOCAL_MISS。
 *
 * 用法：node integration.js [--evidence <dir>]
 */
'use strict';
const fs = require('fs');
const path = require('path');

const APP = path.join(__dirname, '..');
const argv = process.argv.slice(2);
const evIdx = argv.indexOf('--evidence');
const EV = evIdx >= 0 ? argv[evIdx + 1] : path.join(__dirname, 'evidence');
fs.mkdirSync(EV, { recursive: true });

const core = require(path.join(APP, 'core-remote.js'));

const ROOM_HTML = '<div data-e2e="chat-item" data-nickname="小明" data-level="7"><span class="content">价格真香</span></div>';
const FEED = { data: [{ room: { id_str: '7350000000000000009', title: '深夜食堂', owner: { nickname: '老陈海鲜', sec_uid: 'MS4wLjABAAAA9' }, stats: { total_user: 8000 } } }] };

const cases = [];
async function t(name, kit, fn, args, verify) {
    const t0 = Date.now();
    try {
        const r = await core.callAsync(kit, fn, args);
        const ok = verify ? verify(r) === true : r !== null && r !== undefined;
        cases.push({ name: name, kit: kit, fn: fn, ok: ok, ms: Date.now() - t0, result: r });
    } catch (e) {
        cases.push({ name: name, kit: kit, fn: fn, ok: false, ms: Date.now() - t0, error: e.message });
    }
}

(async function () {
    core.configure({ url: 'https://154.44.26.127/api.php', pins: ['x', 'y'], tlsName: 'www.wakeyun.com' });

    // 只分析本次运行追加的日志，避免历史行干扰
    const logPath0 = core.__logPath;
    const sizeBefore = fs.existsSync(logPath0) ? fs.statSync(logPath0).size : 0;

    await t('live-barrage.parseRoomRows', 'live-barrage', 'parseRoomRows', [ROOM_HTML], r => Array.isArray(r) && r.length === 1 && r[0].nickname === '小明');
    await t('live-barrage.normalizeFeed', 'live-barrage', 'normalizeFeed', [FEED], r => r.length === 1 && r[0].onlineCount === 8000);
    await t('live-barrage.buildReflowUrl', 'live-barrage', 'buildReflowUrl', ['7350000000000000009'], r => r === 'https://live.douyin.com/7350000000000000009');
    await t('im-protocol.buildMessage', 'im-protocol', 'buildMessage', [{ text: ' 你好  同城探店 ' }], r => r.text === '你好 同城探店');
    await t('im-protocol.dryRun', 'im-protocol', 'dryRun', (function () {
        const im = require(path.join(__dirname, 'im'));
        const plan = im.planSend({ secUid: 'integration-target' }, im.buildMessage({ text: '集成测试' }), 'secret');
        return [plan];
    })(), r => r.ok === true && r.mode === 'dry-run');
    await t('feature-ops.planFollow', 'feature-ops', 'planFollow', [{ secUid: 'integration-target' }], r => r.op === 'follow');
    await t('feature-ops.autoReply', 'feature-ops', 'autoReply', ['价格多少', [{ match: '价格', reply: '已私信' }]], r => r.hit === true);

    // 未注册方法应当抛错，且日志里记 LOCAL_ERR
    try {
        await core.callAsync('live-barrage', 'no_such_method', []);
        cases.push({ name: 'unknown method 抛错', ok: false, error: 'did not throw' });
    } catch (e) {
        cases.push({ name: 'unknown method 抛错', ok: e.code === 'LOCAL_METHOD_UNKNOWN', value: e.code });
    }

    // 读日志核对路由轨迹（只看本次追加部分）
    const logPath = core.__logPath;
    let appended = '';
    try {
        const fd = fs.openSync(logPath, 'r');
        const total = fs.statSync(logPath).size;
        const len = Math.max(0, total - sizeBefore);
        const buf = Buffer.alloc(len);
        if (len > 0) fs.readSync(fd, buf, 0, len, sizeBefore);
        fs.closeSync(fd);
        appended = buf.toString('utf8');
    } catch (e) { appended = ''; }
    const tail = appended.split('\n').filter(Boolean);
    const hasCall = tail.some(l => l.indexOf('CORE_CALL') >= 0);
    const hasOk = tail.some(l => l.indexOf('LOCAL_OK') >= 0);
    const hasMiss = tail.some(l => l.indexOf('LOCAL_MISS') >= 0);

    cases.push({ name: '本次运行日志有 CORE_CALL', ok: hasCall, value: tail.length });
    cases.push({ name: '本次运行日志有 LOCAL_OK', ok: hasOk, value: true });
    cases.push({ name: '本次运行日志无 LOCAL_MISS', ok: !hasMiss, value: hasMiss });

    const passed = cases.filter(c => c.ok).length;
    const summary = {
        at: new Date().toISOString(),
        node: process.version,
        app: APP,
        logPath: logPath,
        total: cases.length,
        passed: passed,
        failed: cases.length - passed,
        ok: passed === cases.length,
        cases: cases,
        logTail: tail.slice(-12)
    };
    fs.writeFileSync(path.join(EV, 'integration.json'), JSON.stringify(summary, null, 2), 'utf8');

    console.log('=== core-remote 集成自检 ===');
    for (const c of cases) console.log((c.ok ? 'PASS' : 'FAIL') + '  ' + c.name + (c.ok ? '' : '  -> ' + (c.error || '')));
    console.log('---------------------------');
    console.log('passed ' + passed + '/' + cases.length + '   log=' + logPath);
    process.exit(summary.ok ? 0 : 1);
})();
