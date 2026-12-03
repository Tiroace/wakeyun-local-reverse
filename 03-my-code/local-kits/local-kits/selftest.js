#!/usr/bin/env node
/**
 * local-kits/selftest.js — 三个本地 kit 的自检
 *
 * 每个断言有名字；任一失败则退出码 1。结果写入 evidence/<kit>.json 与 evidence/summary.json。
 * 用法：node selftest.js [--evidence <dir>]
 */
'use strict';
const fs = require('fs');
const path = require('path');

const kits = require('./index');
const barrage = require('./barrage');
const im = require('./im');
const ops = require('./ops');

const argv = process.argv.slice(2);
const evIdx = argv.indexOf('--evidence');
const EV = evIdx >= 0 ? argv[evIdx + 1] : path.join(__dirname, 'evidence');
fs.mkdirSync(EV, { recursive: true });

const results = [];
function check(kit, name, fn) {
    const t0 = Date.now();
    try {
        const value = fn();
        results.push({ kit: kit, name: name, ok: true, ms: Date.now() - t0, value: value });
    } catch (e) {
        results.push({ kit: kit, name: name, ok: false, ms: Date.now() - t0, error: e.message });
    }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

/* ---------------- live-barrage ---------------- */
const ROOM_HTML = [
    '<html><head><title>直播间 - 老陈海鲜</title></head><body>',
    '<div class="webcast-chatroom___item" data-nickname="小明"><span class="content">这个价格真香</span></div>',
    '<div data-e2e="chat-item" data-nickname="阿珍" data-level="12"><span class="content">主播在哪发货</span></div>',
    '<div class="barrage-item"><span class="nickname">老铁</span><span class="content">已经拍了</span></div>',
    '<div>在线 1.2万 人</div>',
    '<script>var roomId="7351234567890123456"</script>',
    '</body></html>'
].join('\n');

check('live-barrage', 'parseRoomRows 抽出 >=3 行弹幕', () => {
    const rows = barrage.parseRoomRows(ROOM_HTML);
    assert(rows.length >= 3, 'rows=' + rows.length);
    assert(rows[0].content && rows[0].nickname, 'row0 缺字段: ' + JSON.stringify(rows[0]));
    return rows;
});

check('live-barrage', 'parseRoomRows 忽略无内容块', () => {
    const rows = barrage.parseRoomRows('<div class="chat-item"><span class="content">   </span></div>');
    assert(rows.length === 0, 'should be empty, got ' + rows.length);
    return rows.length;
});

const FEED = {
    data: [
        { room: { id_str: '7350000000000000001', title: '深夜食堂', owner: { nickname: '老陈海鲜', sec_uid: 'MS4wLjABAAAA1' }, stats: { total_user: 12000 }, cover: { url_list: ['https://x/1.jpg'] } } },
        { room: { id_str: '7350000000000000002', title: '海边赶海', owner: { nickname: '南澳岛辉哥', sec_uid: 'MS4wLjABAAAA2' }, stats: { total_user: 3400 } } }
    ]
};

check('live-barrage', 'normalizeFeed 归一化 2 个主播', () => {
    const rooms = barrage.normalizeFeed(FEED);
    assert(rooms.length === 2, 'rooms=' + rooms.length);
    assert(rooms[0].nickname === '老陈海鲜' && rooms[0].onlineCount === 12000, 'room0=' + JSON.stringify(rooms[0]));
    assert(rooms[1].secUid === 'MS4wLjABAAAA2', 'room1=' + JSON.stringify(rooms[1]));
    return rooms;
});

check('live-barrage', 'extractRoomInfo 抽标题/在线/roomId', () => {
    const info = barrage.extractRoomInfo(ROOM_HTML);
    assert(info.title.indexOf('老陈海鲜') >= 0, 'title=' + info.title);
    assert(/1\.2万/.test(info.onlineText) || info.onlineText === '', 'online=' + info.onlineText);
    assert(/^\d{6,}$/.test(info.roomId), 'roomId=' + info.roomId);
    return info;
});

check('live-barrage', 'buildReflowUrl 合法/非法', () => {
    const u = barrage.buildReflowUrl('7351234567890123456');
    assert(u === 'https://live.douyin.com/7351234567890123456', u);
    let threw = false;
    try { barrage.buildReflowUrl('abc'); } catch (e) { threw = true; }
    assert(threw, 'should reject invalid roomId');
    return u;
});

/* ---------------- im-protocol ---------------- */
check('im-protocol', 'buildMessage 规整文本并带 clientMsgId', () => {
    const m = im.buildMessage({ text: '  你好，  看到你在找同城海鲜  \r\n' });
    assert(m.text === '你好， 看到你在找同城海鲜', JSON.stringify(m));
    assert(/^[0-9a-f-]{36}$/.test(m.clientMsgId), 'clientMsgId=' + m.clientMsgId);
    return m;
});

check('im-protocol', 'buildMessage 超长拒绝 / 空拒绝', () => {
    let a = false, b = false;
    try { im.buildMessage({ text: 'x'.repeat(im.MAX_TEXT + 1) }); } catch (e) { a = true; }
    try { im.buildMessage({ text: '   ' }); } catch (e) { b = true; }
    assert(a && b, 'empty=' + b + ' long=' + a);
    return { empty: b, tooLong: a };
});

check('im-protocol', 'signMessage 确定性 + 32 hex', () => {
    const msg = { type: 'text', text: 'hi', clientMsgId: 'c1', createdAt: 1700000000000 };
    const s1 = im.signMessage(msg, 'secret-key');
    const s2 = im.signMessage(msg, 'secret-key');
    const s3 = im.signMessage(msg, 'other-key');
    assert(s1 === s2, 'signature not deterministic');
    assert(s1 !== s3, 'signature should differ by key');
    assert(/^[0-9a-f]{32}$/.test(s1), 'sig=' + s1);
    return s1;
});

check('im-protocol', 'planSend 生成 6 步点击序列', () => {
    const t = 'target-' + Date.now();
    const msg = im.buildMessage({ text: '你好，同城探店合作' });
    const plan = im.planSend({ secUid: t }, msg, 'secret-key');
    assert(plan.steps.length === 6, 'steps=' + plan.steps.length);
    assert(plan.steps[5].selector.indexOf('msg-send-btn') >= 0, 'last step=' + JSON.stringify(plan.steps[5]));
    return plan;
});

check('im-protocol', 'dryRun 通过且 5 秒内重复发送被拦', () => {
    const t = 'target-dup-' + Date.now();
    const msg = im.buildMessage({ text: '第二次' });
    const plan = im.planSend({ secUid: t }, msg, 'secret-key');
    const r = im.dryRun(plan);
    assert(r.ok === true && r.mode === 'dry-run', JSON.stringify(r));
    let blocked = false;
    try { im.planSend({ secUid: t }, im.buildMessage({ text: '紧接着' }), 'secret-key'); } catch (e) { blocked = true; }
    assert(blocked, 'duplicate should be blocked');
    return { first: r, duplicateBlocked: blocked };
});

/* ---------------- feature-ops ---------------- */
check('feature-ops', 'planLike/planFollow/planComment 生成动作计划', () => {
    const like = ops.planLike({ awemeId: '7350' });
    const follow = ops.planFollow({ secUid: 'MS4w' });
    const comment = ops.planComment({ awemeId: '7350' }, '看起来不错');
    assert(like.op === 'like' && like.steps.length === 3, JSON.stringify(like));
    assert(follow.op === 'follow', JSON.stringify(follow));
    assert(comment.op === 'comment' && comment.text === '看起来不错', JSON.stringify(comment));
    return { like: like, follow: follow, comment: comment };
});

check('feature-ops', 'rateGate 到上限即拒绝', () => {
    const key = 'test-' + Date.now();
    let allowed = 0, denied = 0;
    for (let i = 0; i < 5; i++) {
        const r = ops.rateGate(key, { perHour: 3, perDay: 100 });
        if (r.allowed) allowed++; else denied++;
    }
    assert(allowed === 3 && denied === 2, 'allowed=' + allowed + ' denied=' + denied);
    return { allowed: allowed, denied: denied };
});

check('feature-ops', 'autoReply 关键词/正则命中', () => {
    const rules = [
        { match: '价格', reply: '价格表已私信你' },
        { match: '^\\d+$', mode: 'regex', reply: '收到数字' }
    ];
    const a = ops.autoReply('你们价格多少', rules);
    const b = ops.autoReply('12345', rules);
    const c = ops.autoReply('随便聊聊', rules);
    assert(a.hit && a.reply === '价格表已私信你', JSON.stringify(a));
    assert(b.hit && b.reply === '收到数字', JSON.stringify(b));
    assert(c.hit === false, JSON.stringify(c));
    return { keyword: a, regex: b, miss: c };
});

check('feature-ops', 'planComment 空文本拒绝', () => {
    let threw = false;
    try { ops.planComment({ awemeId: '1' }, '   '); } catch (e) { threw = true; }
    assert(threw, 'should reject empty comment');
    return true;
});

/* ---------------- 注册表 ---------------- */
/* ---------------- im-protocol / protobuf 解析 ---------------- */
const pbuf = require('./im-pb');
function buildPb() {
    // 1:varint 150 | 2:string "hi" | 3:message{1:varint 1} | 4:string "0:1:abc123"
    const parts = [
        Buffer.from([0x08, 0x96, 0x01]),
        Buffer.from([0x12, 0x02, 0x68, 0x69]),
        Buffer.from([0x1a, 0x02, 0x08, 0x01]),
        Buffer.concat([Buffer.from([0x22, 0x0a]), Buffer.from('0:1:abc123', 'utf8')])
    ];
    return Buffer.concat(parts);
}

check('im-protocol', 'pbParse 解出 varint/string/嵌套 message', () => {
    const t = pbuf.pbParse(buildPb());
    assert(t.fields.length === 4, 'fields=' + t.fields.length);
    assert(t.map[1] === 150, 'f1=' + t.map[1]);
    assert(t.map[2] === 'hi', 'f2=' + t.map[2]);
    assert(t.fields[2].kind === 'message' && t.fields[2].value.map[1] === 1, 'nested=' + JSON.stringify(t.fields[2]));
    return { fields: t.fields.length, f1: t.map[1], f2: t.map[2] };
});

check('im-protocol', 'scanImMessagesFromBuffer 抽出会话 id 与文本', () => {
    const r = pbuf.scanImMessagesFromBuffer(buildPb());
    assert(r.ok === true, 'ok');
    assert(r.conversationIds.indexOf('0:1:abc123') >= 0, 'conv=' + JSON.stringify(r.conversationIds));
    assert(r.messages.some(m => m.text === 'hi'), 'messages=' + JSON.stringify(r.messages));
    return { conversations: r.conversationIds, messages: r.messages.length };
});

check('im-protocol', 'parseConversationListResponse 解出会话列表', () => {
    const r = pbuf.parseConversationListResponse(buildPb());
    assert(r.count >= 1, 'count=' + r.count);
    assert(r.conversations[0].conversationId === '0:1:abc123', JSON.stringify(r.conversations[0]));
    assert(r.conversations[0].conversationType === 1, 'type=' + r.conversations[0].conversationType);
    return r.conversations;
});

check('im-protocol', '解析非法 buffer 不抛错', () => {
    const r = pbuf.pbParse(Buffer.from([0xff, 0xff, 0xff]));
    assert(r && Array.isArray(r.fields), 'should return empty tree');
    return { fields: r.fields.length };
});

check('registry', 'describe() 覆盖三个 kit', () => {
    const d = kits.describe();
    ['live-barrage', 'im-protocol', 'feature-ops'].forEach(function (k) {
        assert(Array.isArray(d[k]) && d[k].length >= 3, k + ' methods=' + JSON.stringify(d[k]));
    });
    return d;
});

(async function () {
    // invoke 走异步通道
    const r = await kits.invoke('live-barrage', 'normalizeFeed', [FEED]);
    results.push({ kit: 'registry', name: 'invoke(live-barrage.normalizeFeed)', ok: r.length === 2, value: { count: r.length } });

    const unknownKit = await kits.invoke('no-such-kit', 'x', []).then(() => false).catch(e => e.code === 'LOCAL_KIT_UNKNOWN');
    results.push({ kit: 'registry', name: '未注册 kit 返回 LOCAL_KIT_UNKNOWN', ok: unknownKit, value: unknownKit });

    // 分 kit 落盘
    const byKit = {};
    for (const r2 of results) (byKit[r2.kit] = byKit[r2.kit] || []).push(r2);
    for (const [kit, list] of Object.entries(byKit)) {
        fs.writeFileSync(path.join(EV, kit + '.json'), JSON.stringify({ kit: kit, at: new Date().toISOString(), total: list.length, passed: list.filter(x => x.ok).length, cases: list }, null, 2), 'utf8');
    }

    const total = results.length;
    const passed = results.filter(x => x.ok).length;
    const summary = {
        at: new Date().toISOString(),
        node: process.version,
        total: total,
        passed: passed,
        failed: total - passed,
        ok: total === passed,
        kits: kits.describe(),
        failures: results.filter(x => !x.ok).map(x => x.kit + ' :: ' + x.name + ' -> ' + x.error)
    };
    fs.writeFileSync(path.join(EV, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');

    console.log('=== local-kits selftest ===');
    for (const r2 of results) {
        console.log((r2.ok ? 'PASS' : 'FAIL') + '  [' + r2.kit + '] ' + r2.name + (r2.ok ? '' : '  -> ' + r2.error));
    }
    console.log('---------------------------');
    console.log('passed ' + passed + '/' + total + '   evidence: ' + EV);
    process.exit(total === passed ? 0 : 1);
})();
