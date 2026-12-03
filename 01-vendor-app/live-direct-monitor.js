'use strict';

/**
 * 直播间直连监控。对齐 DY 直播采集工具：
 * 用账号 Cookie 读房间状态，开播后连 webcast WebSocket，不再为每个房间开浏览器。
 */

const https = require('https');
const http = require('http');
const zlib = require('zlib');
const protocolClient = require('./protocol-client');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const LIVE_HOST = 'live.douyin.com';

function sleep(ms, shouldStop) {
    return new Promise((resolve) => {
        const timer = setTimeout(resolve, ms);
        if (typeof shouldStop === 'function') {
            const poll = setInterval(() => {
                if (shouldStop()) {
                    clearTimeout(timer);
                    clearInterval(poll);
                    resolve();
                }
            }, 200);
            setTimeout(() => clearInterval(poll), ms + 50);
        }
    });
}

function readVarint(buf, offset) {
    let shift = 0n;
    let n = 0n;
    let i = offset;
    while (i < buf.length && shift <= 70n) {
        const b = buf[i++];
        n |= BigInt(b & 0x7f) << shift;
        if ((b & 0x80) === 0) return [n, i];
        shift += 7n;
    }
    throw new Error('bad varint');
}

function decodeFields(buf) {
    const fields = [];
    let i = 0;
    while (i < buf.length) {
        let key;
        [key, i] = readVarint(buf, i);
        const field = Number(key >> 3n);
        const wire = Number(key & 7n);
        if (wire === 0) {
            let v;
            [v, i] = readVarint(buf, i);
            fields.push({ field, wire, v });
        } else if (wire === 2) {
            let len;
            [len, i] = readVarint(buf, i);
            const n = Number(len);
            if (n < 0 || i + n > buf.length) break;
            fields.push({ field, wire, buf: buf.subarray(i, i + n) });
            i += n;
        } else if (wire === 1) {
            i += 8;
        } else if (wire === 5) {
            i += 4;
        } else {
            break;
        }
    }
    return fields;
}

function encVarint(n) {
    let v = BigInt(n);
    const out = [];
    while (v > 127n) {
        out.push(Number((v & 127n) | 128n));
        v >>= 7n;
    }
    out.push(Number(v));
    return Buffer.from(out);
}

function encTag(field, wire) {
    return encVarint((BigInt(field) << 3n) | BigInt(wire));
}

function encBytes(field, buf) {
    const body = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
    return Buffer.concat([encTag(field, 2), encVarint(body.length), body]);
}

function encString(field, text) {
    return encBytes(field, Buffer.from(String(text || ''), 'utf8'));
}

function readPushFrame(buf) {
    const fields = decodeFields(buf);
    let payloadType = '';
    let payload = null;
    let logId = 0n;
    const headers = {};
    for (const f of fields) {
        if (f.field === 2 && f.wire === 0) logId = f.v;
        if (f.field === 7 && f.buf) payloadType = f.buf.toString('utf8');
        if (f.field === 8 && f.buf) payload = f.buf;
        if (f.field === 5 && f.buf) {
            let k = '';
            let v = '';
            for (const h of decodeFields(f.buf)) {
                if (h.field === 1 && h.buf) k = h.buf.toString('utf8');
                if (h.field === 2 && h.buf) v = h.buf.toString('utf8');
            }
            if (k) headers[k] = v;
        }
    }
    return { payloadType, payload, logId, headers };
}

function readResponseMeta(buf) {
    const fields = decodeFields(buf);
    let cursor = '';
    let internalExt = '';
    let needAck = false;
    for (const f of fields) {
        if (f.field === 2 && f.buf) cursor = f.buf.toString('utf8');
        if (f.field === 5 && f.buf) internalExt = f.buf.toString('utf8');
        if (f.field === 9 && f.wire === 0) needAck = f.v !== 0n;
    }
    return { cursor, internalExt, needAck };
}

function buildAck(logId, internalExt) {
    return Buffer.concat([
        encTag(2, 0), encVarint(logId || 0),
        encString(7, 'ack'),
        encBytes(8, Buffer.from(String(internalExt || ''), 'utf8')),
    ]);
}

function buildPing() {
    return encString(7, 'hb');
}

function cookieMap(header) {
    const map = new Map();
    String(header || '').split(';').forEach((part) => {
        const i = part.indexOf('=');
        if (i <= 0) return;
        map.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
    });
    return map;
}

function cookieHeader(map) {
    return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function absorbSetCookie(map, setCookie) {
    const list = Array.isArray(setCookie) ? setCookie : (setCookie ? [setCookie] : []);
    for (const line of list) {
        const pair = String(line || '').split(';')[0];
        const i = pair.indexOf('=');
        if (i <= 0) continue;
        map.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
}

function makeAgent(proxy) {
    if (!proxy || !proxy.host || !proxy.port) return undefined;
    const auth = proxy.username
        ? `${encodeURIComponent(proxy.username)}:${encodeURIComponent(proxy.password || '')}@`
        : '';
    if (proxy.type === 'socks5') {
        const { SocksProxyAgent } = require('socks-proxy-agent');
        return new SocksProxyAgent(`socks5://${auth}${proxy.host}:${proxy.port}`);
    }
    const { HttpsProxyAgent } = require('https-proxy-agent');
    return new HttpsProxyAgent(`http://${auth}${proxy.host}:${proxy.port}`);
}

function httpGet(url, { headers, agent, timeout = 30000, redirects = 0 } = {}) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const lib = u.protocol === 'http:' ? http : https;
        const req = lib.request({
            protocol: u.protocol,
            hostname: u.hostname,
            port: u.port || undefined,
            path: u.pathname + u.search,
            method: 'GET',
            headers,
            agent,
            timeout,
        }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
                const next = new URL(res.headers.location, url).href;
                res.resume();
                httpGet(next, { headers, agent, timeout, redirects: redirects + 1 }).then(resolve, reject);
                return;
            }
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                let body = Buffer.concat(chunks);
                const enc = String((res.headers && res.headers['content-encoding']) || '');
                try {
                    if (enc.includes('br')) body = zlib.brotliDecompressSync(body);
                    else if (enc.includes('gzip')) body = zlib.gunzipSync(body);
                    else if (enc.includes('deflate')) body = zlib.inflateSync(body);
                } catch (e) {}
                resolve({
                    status: res.statusCode || 0,
                    headers: res.headers,
                    body,
                });
            });
        });
        req.on('timeout', () => req.destroy(new Error('请求超时')));
        req.on('error', reject);
        req.end();
    });
}

function firstMatch(text, pattern) {
    const m = text.match(pattern);
    return m ? m[1] : '';
}

function parseLiveScriptState(html) {
    const scripts = String(html || '').match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || [];
    for (const tag of scripts) {
        const body = tag.replace(/^<script\b[^>]*>/i, '').replace(/<\/script>$/i, '');
        if (body.indexOf('roomId') < 0 || body.indexOf('(') < 0) continue;
        try {
            const inner = body.split('(').slice(1).join('(').replace(/\)\s*$/, '');
            const pushed = JSON.parse(inner);
            const payload = JSON.parse(String(pushed[1] || '').replace(/^\w+:/, ''));
            const state = payload && payload[payload.length - 1] && payload[payload.length - 1].state;
            const roomInfo = state && state.roomStore && state.roomStore.roomInfo;
            const odin = state && state.userStore && state.userStore.odin;
            if (!roomInfo || !roomInfo.roomId || !odin || !odin.user_unique_id) continue;
            const room = roomInfo.room || {};
            const anchor = roomInfo.anchor || {};
            return {
                roomId: String(roomInfo.roomId),
                anchorId: String(anchor.id_str || ''),
                secUid: String(anchor.sec_uid || ''),
                roomStatus: room.status,
                roomTitle: String(room.title || ''),
                userId: String(odin.user_unique_id),
                // 匿名直播间：room_auth.UserCard === false（不开放用户资料卡）。开放房为 true
                userCard: room.room_auth && typeof room.room_auth.UserCard === 'boolean' ? room.room_auth.UserCard : undefined,
            };
        } catch (e) {}
    }
    return null;
}

function parseLivePage(html, ttwid) {
    const fromScript = parseLiveScriptState(html);
    if (fromScript) {
        fromScript.ttwid = ttwid || '';
        return fromScript;
    }
    const text = String(html || '').replace(/\\"/g, '"');
    const roomId = firstMatch(text, /"roomId"\s*:\s*"(\d+)"/);
    const userId = firstMatch(text, /"user_unique_id"\s*:\s*"(\d+)"/);
    const anchorId = firstMatch(text, /"anchor"\s*:\s*\{[^{}]*?"id_str"\s*:\s*"(\d+)"/);
    const secUid = firstMatch(text, /"sec_uid"\s*:\s*"([^"]+)"/);
    const roomInfo = text.match(/"roomInfo":\{"room":\{"id_str":".*?","status":(.*?),"status_str":".*?","title":"(.*?)"/);
    if (!roomId || !userId) return null;
    return {
        roomId,
        anchorId,
        secUid,
        roomStatus: roomInfo ? roomInfo[1] : '',
        roomTitle: roomInfo ? roomInfo[2] : '',
        userId,
        ttwid: ttwid || '',
    };
}

function httpPost(url, body, headers) {
    return new Promise((resolve, reject) => {
        const u = new URL(url);
        const lib = u.protocol === 'http:' ? http : https;
        const req = lib.request({
            protocol: u.protocol,
            hostname: u.hostname,
            path: u.pathname + u.search,
            method: 'POST',
            headers: Object.assign({
                'content-type': 'application/json',
                'content-length': Buffer.byteLength(body),
                'user-agent': UA,
            }, headers || {}),
        }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks) }));
        });
        req.on('error', reject);
        req.write(body);
        req.end();
    });
}

async function ensureTtwid(cookies) {
    if (cookies.get('ttwid')) return;
    const body = JSON.stringify({
        region: 'cn',
        aid: 6383,
        needFid: false,
        service: 'live.douyin.com',
        migrate_info: { ticket: '', source: 'node' },
        cbUrlProtocol: 'https',
        union: true,
    });
    try {
        const res = await httpPost('https://ttwid.bytedance.com/ttwid/union/register/', body);
        absorbSetCookie(cookies, res.headers && res.headers['set-cookie']);
    } catch (e) {}
}

function infoFromEnterPayload(json, cookies) {
    if (!json || json.status_code !== 0) return null;
    const data = json.data || {};
    const rooms = Array.isArray(data.data) ? data.data : [];
    const room = rooms[0] || data.room || {};
    const roomId = String(room.id_str || room.id || '');
    if (!roomId) return null;
    const owner = room.owner || {};
    const user = data.user || json.user || {};
    const userId = String(user.user_unique_id || user.id_str || cookies.get('user_unique_id') || '');
    return {
        roomId,
        anchorId: String(owner.id_str || owner.id || ''),
        secUid: String(owner.sec_uid || ''),
        roomStatus: room.status,
        roomTitle: String(room.title || ''),
        userId,
        ttwid: cookies.get('ttwid') || '',
        userCard: room.room_auth && typeof room.room_auth.UserCard === 'boolean' ? room.room_auth.UserCard : undefined,
    };
}

async function fetchLiveInfoByEnter(webRid, cookies, agent, fetchText) {
    let built;
    try {
        built = await protocolClient.buildLiveRoomEnter(webRid, cookies.get('msToken') || '');
    } catch (e) {
        return null;
    }
    if (!built || !built.url) return null;
    let text = '';
    if (typeof fetchText === 'function') {
        try { text = String(await fetchText(built.url) || ''); } catch (e) { text = ''; }
    }
    if (!text) {
        const res = await httpGet(built.url, {
            agent,
            headers: {
                accept: 'application/json, text/plain, */*',
                referer: `https://${LIVE_HOST}/${webRid}`,
                'user-agent': UA,
                cookie: cookieHeader(cookies),
            },
        });
        absorbSetCookie(cookies, res.headers['set-cookie']);
        text = res.body.toString('utf8');
    }
    try {
        return infoFromEnterPayload(JSON.parse(text || '{}'), cookies);
    } catch (e) {
        return null;
    }
}

async function fetchLiveInfo(webRid, cookies, agent, fetchText) {
    await ensureTtwid(cookies);
    if (typeof fetchText === 'function') {
        try {
            const html = String(await fetchText(`https://${LIVE_HOST}/${encodeURIComponent(webRid)}`) || '');
            const parsed = parseLivePage(html, cookies.get('ttwid') || '');
            if (parsed) return parsed;
        } catch (e) {}
    }
    const res = await httpGet(`https://${LIVE_HOST}/${encodeURIComponent(webRid)}`, {
        agent,
        headers: {
            accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
            'accept-language': 'zh-CN,zh;q=0.9',
            'cache-control': 'no-cache',
            pragma: 'no-cache',
            referer: `https://${LIVE_HOST}/?from_nav=1`,
            'sec-ch-ua': '"Not)A;Brand";v="8", "Chromium";v="130", "Google Chrome";v="130"',
            'sec-ch-ua-mobile': '?0',
            'sec-ch-ua-platform': '"Windows"',
            'sec-fetch-dest': 'document',
            'sec-fetch-mode': 'navigate',
            'sec-fetch-site': 'same-origin',
            'upgrade-insecure-requests': '1',
            'user-agent': UA,
            cookie: cookieHeader(cookies),
        },
    });
    absorbSetCookie(cookies, res.headers['set-cookie']);
    const parsed = parseLivePage(res.body.toString('utf8'), cookies.get('ttwid') || '');
    if (parsed) return parsed;
    return fetchLiveInfoByEnter(webRid, cookies, agent, fetchText);
}

async function fetchWebcastCursor(info, cookies, agent, webRid) {
    const built = await protocolClient.buildWebcastFetch({
        roomId: info.roomId,
        userId: info.userId,
        msToken: cookies.get('msToken') || '',
    });
    const res = await httpGet(built.url, {
        agent,
        headers: {
            accept: '*/*',
            origin: `https://${LIVE_HOST}`,
            referer: `https://${LIVE_HOST}/${webRid || ''}`,
            'user-agent': UA,
            cookie: cookieHeader(cookies),
        },
    });
    absorbSetCookie(cookies, res.headers['set-cookie']);
    if (!res.body || !res.body.length) return { cursor: '', internalExt: '' };
    return readResponseMeta(res.body);
}

async function buildWsUrl(info, cursor, internalExt) {
    const built = await protocolClient.buildWebcastPush({
        roomId: info.roomId,
        userId: info.userId,
        cursor: cursor || '',
        internalExt: internalExt || '',
    });
    return built.url;
}

function connectSocket(url, cookies, agent, handlers, stopped) {
    const WebSocket = require('ws');
    return new Promise((resolve) => {
        let ws;
        let pingTimer = null;
        const done = () => {
            if (pingTimer) clearInterval(pingTimer);
            pingTimer = null;
            resolve();
        };
        try {
            ws = new WebSocket(url, {
                agent,
                origin: `https://${LIVE_HOST}`,
                headers: {
                    'User-Agent': UA,
                    Cookie: cookieHeader(cookies),
                    Pragma: 'no-cache',
                    'Cache-Control': 'no-cache',
                    'Accept-Language': 'zh-CN,zh;q=0.9',
                },
            });
        } catch (e) {
            handlers.onStatus(e.message || String(e));
            resolve();
            return;
        }
        handlers.attach(ws);
        ws.on('open', () => {
            handlers.onConnected();
            pingTimer = setInterval(() => {
                if (stopped() || ws.readyState !== WebSocket.OPEN) return;
                try { ws.ping(buildPing()); } catch (e) {}
            }, 60000);
        });
        ws.on('message', (data) => {
            const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
            let skip = false;
            try {
                const frame = readPushFrame(buf);
                if (!frame.payload || frame.payloadType === 'hb' || frame.payloadType === 'ack') {
                    skip = true;
                } else {
                    let payload = frame.payload;
                    if (frame.headers.compress_type === 'gzip') {
                        try { payload = zlib.gunzipSync(payload); } catch (e) { payload = null; }
                    }
                    if (payload) {
                        const meta = readResponseMeta(payload);
                        if (meta.needAck && ws.readyState === WebSocket.OPEN) {
                            try { ws.send(buildAck(frame.logId, meta.internalExt)); } catch (e) {}
                        }
                    }
                }
            } catch (e) {}
            if (!skip) handlers.onFrame(buf);
        });
        ws.on('error', (err) => handlers.onStatus(err && err.message ? err.message : '连接中断'));
        ws.on('close', done);
    });
}

function start(options) {
    const webRid = String(options.webRid || '').trim();
    const cookies = cookieMap(options.cookieHeader || '');
    const agent = makeAgent(options.proxy);
    const fetchText = typeof options.fetchText === 'function' ? options.fetchText : null;
    const onStatus = typeof options.onStatus === 'function' ? options.onStatus : () => {};
    const onConnected = typeof options.onConnected === 'function' ? options.onConnected : () => {};
    const onFrame = typeof options.onFrame === 'function' ? options.onFrame : () => {};
    const onOffline = typeof options.onOffline === 'function' ? options.onOffline : null;
    const onAnonymous = typeof options.onAnonymous === 'function' ? options.onAnonymous : null;
    let stopped = false;
    let currentWs = null;
    const stop = () => {
        stopped = true;
        try { if (currentWs) currentWs.close(); } catch (e) {}
    };
    (async () => {
        while (!stopped) {
            try {
                onStatus('正在读取直播间状态');
                const info = webRid ? await fetchLiveInfo(webRid, cookies, agent, fetchText) : null;
                if (stopped) break;
                if (!info) {
                    onStatus('无法读取直播间，10 秒后重试');
                    await sleep(10000, () => stopped);
                    continue;
                }
                if (info.userCard === false && onAnonymous) {
                    onStatus('匿名直播间（未开放用户资料卡）');
                    onAnonymous(info);
                    stop();
                    break;
                }
                const status = Number(info.roomStatus);
                if (status !== 2) {
                    if (status === 4) {
                        onStatus('主播未开播');
                        if (onOffline) onOffline();
                        stop();
                        break;
                    }
                    onStatus('等待开播，约每 10 秒自动重试');
                    await sleep(10000, () => stopped);
                    continue;
                }
                onStatus('直播间在播，正在连接');
                let cursor = '';
                let internalExt = '';
                const meta = await fetchWebcastCursor(info, cookies, agent, webRid);
                cursor = meta.cursor || '';
                internalExt = meta.internalExt || '';
                if (stopped) break;
                const url = await buildWsUrl(info, cursor, internalExt);
                await connectSocket(url, cookies, agent, {
                    attach: (ws) => { currentWs = ws; },
                    onConnected,
                    onStatus,
                    onFrame,
                }, () => stopped);
                currentWs = null;
                if (!stopped) {
                    onStatus('连接已断开，10 秒后重连');
                    await sleep(10000, () => stopped);
                }
            } catch (e) {
                if (!stopped) {
                    onStatus(e && e.message ? e.message : '连接失败，10 秒后重试');
                    await sleep(10000, () => stopped);
                }
            }
        }
    })();
    return { stop };
}

async function probeLivePage(webRid, cookieHeader, fetchText) {
    const rid = String(webRid || '').trim();
    if (!rid) return null;
    return fetchLiveInfo(rid, cookieMap(cookieHeader || ''), null, fetchText);
}

module.exports = { start, probeLivePage };
