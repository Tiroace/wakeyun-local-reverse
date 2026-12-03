/**
 * local-kits/im-pb.js — 通用 Protocol Buffers 线格式解码 + im-protocol 缺失方法实现
 *
 * 抖音 IM 的同步帧是 protobuf 二进制，原厂把这些 buffer 发给授权服务器解析。
 * 这里用通用线格式（wire format）解码，不依赖 .proto 定义：
 *   varint / 64bit / length-delimited / 32bit 全部还原，嵌套 message 递归展开。
 *
 * 导出：
 *   decode(buf)                        → 通用树 {fields:[{no,wire,type,value}], map:{<no>: value}}
 *   pbParse(buf)                       → decode 的别名（对齐 UI 调用名）
 *   scanImMessagesFromBuffer(buf)      → 从同步帧里抽消息列表
 *   parseConversationListResponse(buf) → 抽会话列表
 */
'use strict';

/* ---------------- wire 解码 ---------------- */
function readVarint(buf, pos) {
    let result = 0, shift = 0, b;
    do {
        if (pos >= buf.length) throw new Error('varint out of range');
        b = buf[pos++];
        result += (b & 0x7f) * Math.pow(2, shift);
        shift += 7;
    } while (b & 0x80);
    return { value: result, pos: pos };
}

function isPrintable(buf) {
    if (!buf.length) return false;
    const s = buf.toString('utf8');
    // 含控制字符（除 \t \n \r）即认为不是文本
    return !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s);
}

function tryDecodeUtf8(buf) {
    try {
        if (!isPrintable(buf)) return null;
        return buf.toString('utf8');
    } catch (e) { return null; }
}

function decodeMessage(buf, depth) {
    const out = { fields: [], map: {}, consumed: 0 };
    let pos = 0;
    while (pos < buf.length) {
        const start = pos;
        let key;
        try {
            const k = readVarint(buf, pos);
            pos = k.pos; key = k.value;
        } catch (e) { break; }
        const no = Math.floor(key / 8);
        const wire = key & 7;
        if (no === 0) { pos = start; break; }
        let item = { no: no, wire: wire };
        try {
            if (wire === 0) {
                const v = readVarint(buf, pos); pos = v.pos;
                item.type = 'varint'; item.value = v.value;
            } else if (wire === 2) {
                const len = readVarint(buf, pos); pos = len.pos;
                const end = pos + len.value;
                if (end > buf.length) break;
                const sub = buf.subarray(pos, end);
                pos = end;
                item.type = 'bytes'; item.length = len.value;
                const asText = tryDecodeUtf8(sub);
                let accepted = false;
                if (asText === null && depth < 8 && sub.length > 0) {
                    const nested = decodeMessage(sub, depth + 1);
                    if (nested.fields.length > 0 && nested.consumed === sub.length) {
                        item.value = nested; item.kind = 'message'; accepted = true;
                    }
                }
                if (!accepted) {
                    if (asText !== null) { item.value = asText; item.kind = 'string'; }
                    else { item.value = sub; item.kind = 'bytes'; item.hex = sub.toString('hex').slice(0, 128); }
                }
            } else if (wire === 5) {
                if (pos + 4 > buf.length) break;
                item.type = 'fixed32'; item.value = buf.readUInt32LE(pos); pos += 4;
            } else if (wire === 1) {
                if (pos + 8 > buf.length) break;
                item.type = 'fixed64'; item.value = Number(buf.readBigUInt64LE(pos)); pos += 8;
            } else {
                break; // 未知 wire type
            }
        } catch (e) {
            break;
        }
        out.fields.push(item);
        const prev = out.map[no];
        out.map[no] = prev === undefined ? item.value : (Array.isArray(prev) ? prev.concat([item.value]) : [prev, item.value]);
    }
    out.consumed = pos;
    return out;
}

function decode(buf) {
    if (!buf) return { fields: [], map: {} };
    const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf && buf.data ? buf.data : []);
    try {
        const t = decodeMessage(b, 0);
        return { fields: t.fields, map: t.map };
    } catch (e) {
        return { fields: [], map: {}, error: e.message };
    }
}

/* ---------------- 从解码树里抽消息 ---------------- */
function walk(node, visit, path) {
    if (!node || typeof node !== 'object') return;
    const fields = node.fields || [];
    for (const f of fields) {
        const p = (path ? path + '.' : '') + f.no;
        visit(f, p);
        if (f.kind === 'message') walk(f.value, visit, p);
    }
}

function scanImMessagesFromBuffer(buf) {
    const tree = decode(buf);
    const strings = [];
    const nums = [];
    walk(tree, function (f, path) {
        if (f.kind === 'string' && f.value.length >= 1) strings.push({ path: path, value: f.value });
        if (f.type === 'varint') nums.push({ path: path, value: f.value });
    });

    // 会话 id 形如 0:1:xxxx / 0:2:xxx ，内容里常带 x_frontier_* 键
    const convIds = strings.filter(s => /^\d+:\d+:[0-9a-zA-Z]+$/.test(s.value)).map(s => s.value);
    const messages = strings
        .filter(s => s.value.length > 0 && !/^x_/.test(s.value) && !/^\d+:\d+:/.test(s.value))
        .map(function (s, i) {
            return { index: i, path: s.path, text: s.value };
        });

    return {
        ok: true,
        source: 'local-pb',
        bytes: (buf && buf.length) || 0,
        conversationIds: Array.from(new Set(convIds)),
        messages: messages,
        stringCount: strings.length,
        numericCount: nums.length,
        tree: tree
    };
}

function parseConversationListResponse(buf) {
    const tree = decode(buf);
    const strings = [];
    walk(tree, function (f, path) {
        if (f.kind === 'string') strings.push({ path: path, value: f.value });
    });
    const conversations = strings
        .filter(s => /^\d+:\d+:[0-9a-zA-Z]+$/.test(s.value))
        .map(function (s) {
            const parts = s.value.split(':');
            return { conversationId: s.value, conversationType: Number(parts[1]) || 0, conversationShortId: parts[2] || '' };
        });
    return {
        ok: true,
        source: 'local-pb',
        bytes: (buf && buf.length) || 0,
        conversations: conversations,
        count: conversations.length,
        tree: tree
    };
}

function pbParse(buf) {
    return decode(buf);
}

module.exports = { decode, pbParse, scanImMessagesFromBuffer, parseConversationListResponse };
