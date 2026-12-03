/**
 * local-kits/barrage.js — live-barrage kit 的本地实现
 *
 * 原厂把"直播间弹幕/在线观众/榜单"的采集与解析放在服务器执行；这里改为本地解析：
 *   parseRoomRows(html)      —— 从直播间页面 HTML 里抽出弹幕/榜单行
 *   normalizeFeed(json)      —— 把 webcast/feed 接口返回的 JSON 归一化成主播列表
 *   extractRoomInfo(html)    —— 抽房间基础信息（标题/在线人数/主播昵称）
 *   buildReflowUrl(roomId)   —— 生成弹幕回流页 URL
 *
 * 全部为纯函数：输入字符串 → 输出结构化数据，可离线自检（见 selftest.js）。
 */
'use strict';

const ENTITY = { '&amp': '&', '&lt': '<', '&gt': '>', '&quot': '"', '&#39': "'", '&nbsp': ' ' };

function decodeEntities(s) {
    return String(s || '').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, function (m) {
        return ENTITY[m.replace(/;$/, '')] !== undefined ? ENTITY[m.replace(/;$/, '')] : m;
    });
}

function stripTags(s) {
    return decodeEntities(String(s || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** 从 HTML 里抽弹幕行：兼容 data-e2e / class 两种常见结构 */
function parseRoomRows(html) {
    const src = String(html || '');
    const rows = [];
    const re = /<div[^>]*(?:data-e2e=["']?(?:chat-item|barrage-item)["']?[^>]*|class=["'][^"']*(?:chat-item|barrage-item|webcast-chatroom___item)[^"']*["'][^>]*)>([\s\S]*?)<\/div>/gi;
    let m;
    while ((m = re.exec(src)) !== null) {
        const outer = m[0];
        const inner = m[1];
        // data-* 属性在**外层 div** 上，内容在内层
        const nick = (outer.match(/data-nickname=["']([^"']+)["']/i) || [])[1] ||
            (inner.match(/data-nickname=["']([^"']+)["']/i) || [])[1] ||
            (inner.match(/<span[^>]*class=["'][^"']*nickname[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) || [])[1] || '';
        const content = (inner.match(/<span[^>]*class=["'][^"']*content[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) || [])[1] || inner;
        const level = (outer.match(/data-level=["'](\d+)["']/i) || [])[1] || (inner.match(/data-level=["'](\d+)["']/i) || [])[1] || '';
        const nick2 = stripTags(nick);
        const text = stripTags(content);
        if (!text) continue;
        rows.push({ nickname: nick2, content: text, level: level ? Number(level) : null });
    }
    return rows;
}

/** webcast/feed 响应归一化 */
function normalizeFeed(json) {
    const data = typeof json === 'string' ? safeParse(json) : json;
    const list = (data && (data.data || data.rooms || data.list)) || [];
    const out = [];
    for (const it of (Array.isArray(list) ? list : [])) {
        const room = it.room || it;
        const owner = room.owner || it.owner || {};
        out.push({
            roomId: String(room.id_str || room.id || it.room_id || ''),
            title: String(room.title || ''),
            nickname: String(owner.nickname || ''),
            secUid: String(owner.sec_uid || ''),
            onlineCount: Number((room.stats && room.stats.total_user) || it.user_count || 0),
            webRid: String(room.id_str || ''),
            coverUrl: String((room.cover && (room.cover.url_list || [])[0]) || '')
        });
    }
    return out;
}

/** 房间基础信息 */
function extractRoomInfo(html) {
    const src = String(html || '');
    const pick = function (re) { const m = src.match(re); return m ? stripTags(m[1]) : ''; };
    return {
        title: pick(/<title[^>]*>([\s\S]*?)<\/title>/i),
        nickname: pick(/data-nickname=["']([^"']+)["']/i),
        onlineText: pick(/([\d.]+万?)\s*(?:人)?在线/),
        roomId: (src.match(/roomId["']?\s*[:=]\s*["']?(\d{6,})/i) || [])[1] || ''
    };
}

/** 弹幕回流页 URL（与原厂 live-barrage-parser.buildReflowLiveUrl 同构） */
function buildReflowUrl(roomId) {
    const id = String(roomId || '').trim();
    if (!/^\d{3,}$/.test(id)) throw new Error('invalid roomId: ' + roomId);
    return 'https://live.douyin.com/' + id;
}

function safeParse(s) { try { return JSON.parse(s); } catch (e) { return null; } }

module.exports = {
    parseRoomRows,
    normalizeFeed,
    extractRoomInfo,
    buildReflowUrl,
    _stripTags: stripTags
};
