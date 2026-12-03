'use strict';

/**
 * Chromium / Electron 的 SOCKS5 不支持账号密码。
 * 带用户名的 SOCKS5 在本机开一个无需认证的 HTTP 代理，由这里完成 SOCKS5 鉴权再转发。
 */
const http = require('http');
const net = require('net');

const bridges = new Map();

function bridgeKey(proxy) {
    return [proxy.host, proxy.port, proxy.username, proxy.password].join('\n');
}

function socksBridgeUserError(err) {
    const m = String((err && err.message) || err || '');
    if (m === 'socks-auth-failed') return 'SOCKS5 账号或密码不正确';
    if (m === 'socks-not-socks') return '这个端口说的是 HTTP，不是 SOCKS5。协议请改成 HTTP';
    if (m === 'socks-auth-rejected' || m === 'socks-auth-method') return '这个节点不接受 SOCKS5 账号密码。若 HTTP 能通，协议请改成 HTTP';
    if (m === 'socks-timeout' || m === 'socks-closed') return 'SOCKS5 握手超时，请再测一次';
    if (m.indexOf('socks-connect-') === 0) return 'SOCKS5 已登录，但节点拒绝转发';
    return m ? ('SOCKS5 连接失败（' + m + '）') : 'SOCKS5 连接失败';
}

function attachReader(socket) {
    let buf = Buffer.alloc(0);
    const waiters = [];
    const onData = (chunk) => {
        buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
        pump();
    };
    const pump = () => {
        while (waiters.length && buf.length >= waiters[0].n) {
            const w = waiters.shift();
            const out = buf.subarray(0, w.n);
            buf = buf.subarray(w.n);
            w.resolve(out);
        }
    };
    const fail = (err) => {
        const error = err instanceof Error ? err : new Error(String(err || 'socks-closed'));
        waiters.splice(0).forEach((w) => w.reject(error));
    };
    socket.on('data', onData);
    socket.on('error', fail);
    socket.on('close', () => fail(new Error('socks-closed')));
    return {
        read(n) {
            if (buf.length >= n) {
                const out = buf.subarray(0, n);
                buf = buf.subarray(n);
                return Promise.resolve(out);
            }
            return new Promise((resolve, reject) => waiters.push({ n, resolve, reject }));
        },
        detach() {
            socket.removeListener('data', onData);
            const extra = buf;
            buf = Buffer.alloc(0);
            waiters.splice(0).forEach((w) => w.reject(new Error('socks-detached')));
            return extra;
        },
    };
}

function finishSocket(socket, reader, timer) {
    clearTimeout(timer);
    socket.removeAllListeners('error');
    socket.removeAllListeners('close');
    const extra = reader.detach();
    socket.on('error', () => { try { socket.destroy(); } catch (e) {} });
    if (extra.length) socket.unshift(extra);
    return socket;
}

function openSocks(proxy, timeoutMs, dest) {
    return new Promise((resolve, reject) => {
        const socket = net.connect({ host: proxy.host, port: Number(proxy.port) });
        let settled = false;
        const reader = attachReader(socket);
        const timer = setTimeout(() => fail(new Error('socks-timeout')), timeoutMs);
        const fail = (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { socket.destroy(); } catch (e) {}
            reject(err instanceof Error ? err : new Error(String(err)));
        };
        socket.once('error', fail);
        socket.once('connect', () => { run().catch(fail); });

        async function run() {
            const user = Buffer.from(String(proxy.username || ''));
            const pass = Buffer.from(String(proxy.password || ''));
            if (user.length) socket.write(Buffer.from([0x05, 0x01, 0x02]));
            else socket.write(Buffer.from([0x05, 0x01, 0x00]));
            const greet = await reader.read(2);
            if (greet[0] === 0x48) throw new Error('socks-not-socks');
            if (greet[0] !== 0x05) throw new Error('socks-auth-method');
            if (greet[1] === 0xFF) throw new Error('socks-auth-rejected');
            if (greet[1] === 0x02) {
                if (!user.length || user.length > 255 || pass.length > 255) throw new Error('socks-auth-failed');
                socket.write(Buffer.concat([
                    Buffer.from([0x01, user.length]),
                    user,
                    Buffer.from([pass.length]),
                    pass,
                ]));
                const auth = await reader.read(2);
                if (auth[1] !== 0x00) throw new Error('socks-auth-failed');
            } else if (greet[1] !== 0x00) {
                throw new Error('socks-auth-method');
            }
            if (!dest) {
                if (settled) return;
                settled = true;
                resolve(finishSocket(socket, reader, timer));
                return;
            }
            const host = String(dest.host || '');
            const port = Number(dest.port) || 80;
            let req;
            if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
                const parts = host.split('.').map((n) => Number(n));
                req = Buffer.from([0x05, 0x01, 0x00, 0x01, parts[0], parts[1], parts[2], parts[3], 0, 0]);
                req.writeUInt16BE(port, 8);
            } else {
                const hostBuf = Buffer.from(host);
                if (!hostBuf.length || hostBuf.length > 255) throw new Error('socks-host');
                req = Buffer.alloc(7 + hostBuf.length);
                req[0] = 0x05;
                req[1] = 0x01;
                req[2] = 0x00;
                req[3] = 0x03;
                req[4] = hostBuf.length;
                hostBuf.copy(req, 5);
                req.writeUInt16BE(port, 5 + hostBuf.length);
            }
            socket.write(req);
            const head = await reader.read(4);
            if (head[1] !== 0x00) throw new Error('socks-connect-' + head[1]);
            const atyp = head[3];
            if (atyp === 0x01) await reader.read(6);
            else if (atyp === 0x04) await reader.read(18);
            else if (atyp === 0x03) {
                const lenBuf = await reader.read(1);
                await reader.read(lenBuf[0] + 2);
            } else {
                throw new Error('socks-atyp');
            }
            if (settled) return;
            settled = true;
            resolve(finishSocket(socket, reader, timer));
        }
    });
}

function socks5Connect(proxy, destHost, destPort, timeoutMs = 12000) {
    return openSocks(proxy, timeoutMs, { host: destHost, port: destPort });
}

function pipePair(a, b) {
    const kill = () => {
        try { a.destroy(); } catch (e) {}
        try { b.destroy(); } catch (e) {}
    };
    a.on('error', kill);
    b.on('error', kill);
    a.pipe(b);
    b.pipe(a);
}

function startBridge(proxy) {
    const server = http.createServer((req, res) => {
        let target;
        try { target = new URL(req.url); } catch (e) { target = null; }
        if (!target || !target.hostname) {
            res.writeHead(400);
            res.end();
            return;
        }
        const port = Number(target.port) || 80;
        socks5Connect(proxy, target.hostname, port).then((upstream) => {
            const lines = [`${req.method} ${target.pathname || '/'}${target.search || ''} HTTP/1.1`];
            const raw = req.rawHeaders || [];
            let hasHost = false;
            for (let i = 0; i < raw.length; i += 2) {
                const name = String(raw[i] || '');
                if (/^proxy-/i.test(name)) continue;
                if (name.toLowerCase() === 'host') hasHost = true;
                lines.push(name + ': ' + raw[i + 1]);
            }
            if (!hasHost) lines.push('Host: ' + target.host);
            upstream.write(lines.join('\r\n') + '\r\n\r\n');
            // GET 没有正文。不能让请求结束去关掉 SOCKS 连接，否则对端回包写不回来。
            req.pipe(upstream, { end: false });
            upstream.pipe(req.socket);
            upstream.on('error', () => { try { req.socket.destroy(); } catch (e) {} });
        }).catch(() => {
            try {
                res.writeHead(502);
                res.end();
            } catch (e) {}
        });
    });
    server.on('connect', (req, clientSocket, head) => {
        const bits = String(req.url || '').split(':');
        const host = bits[0];
        const port = Number(bits[1]) || 443;
        if (!host) {
            clientSocket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
            return;
        }
        socks5Connect(proxy, host, port).then((upstream) => {
            clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
            if (head && head.length) upstream.write(head);
            pipePair(upstream, clientSocket);
        }).catch(() => {
            try { clientSocket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); } catch (e) {}
        });
    });
    server.on('clientError', (_err, socket) => {
        try { socket.destroy(); } catch (e) {}
    });
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            resolve({ server, port: addr && addr.port });
        });
    });
}

function releaseSocksHttpBridge(partition, keepKey) {
    const id = String(partition || '');
    if (!id) return;
    for (const [key, rec] of bridges) {
        if (keepKey && key === keepKey) continue;
        if (!rec.parts.delete(id)) continue;
        if (rec.parts.size) continue;
        try { rec.server.close(); } catch (e) {}
        bridges.delete(key);
    }
}

async function acquireSocksHttpBridge(partition, proxy) {
    const id = String(partition || '');
    const key = bridgeKey(proxy);
    releaseSocksHttpBridge(id, key);
    let rec = bridges.get(key);
    if (!rec) {
        const probe = await openSocks(proxy, 8000, null);
        try { probe.destroy(); } catch (e) {}
        const started = await startBridge(proxy);
        rec = { server: started.server, port: started.port, parts: new Set() };
        bridges.set(key, rec);
    }
    if (id) rec.parts.add(id);
    return { port: rec.port };
}

module.exports = {
    acquireSocksHttpBridge,
    releaseSocksHttpBridge,
    socksBridgeUserError,
    socks5Connect,
};
