#!/usr/bin/env node
/**
 * licsys.js — 本地授权签发/自检工具（沙箱靶场用）
 *
 * 规格来源（均为样本自身实现，已在本地静态逆出）：
 *   machineId = sha256('guid:<MachineGuid>|uuid:<SystemUUID>').hex.slice(0,32)
 *   key       = sha256(machineId + 'wakeyun-desktop-license-v2')            // 32 字节
 *   license.dat 内容 = ivHex + ':' + cipherHex        (AES-256-CBC, hex 不是 base64)
 *   路径 = %APPDATA%/wakeyun/license.dat
 *   integrity.json = { version, generatedAt, files:{path: sha256hex}, sig: base64(RSA-SHA256) }
 *
 * 用法：
 *   node licsys.js machine --guid <GUID> --uuid <UUID>       # 算 machineId
 *   node licsys.js license --card WK-YG-0001 --machine <id> --days 3650 \
 *        [--quota 9999999] [--out license.dat]
 *   node licsys.js integrity --app <app目录> --key <integrity-private.pem> \
 *        [--mode sorted|insertion] [--out integrity.json]
 *   node licsys.js capability --card WK-YG-0001 --machine <id> --features a,b \
 *        --key <capability-private.pem> [--hours 24] [--out cap.json]
 *   node licsys.js verify --license license.dat --machine <id> \
 *        [--integrity integrity.json --app <dir> --ipub integrity-public.pem] \
 *        [--cap cap.json --cpub capability-public.pem]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SALT = 'wakeyun-desktop-license-v2';

function sha256hex(buf) {
    return crypto.createHash('sha256').update(buf).digest('hex');
}
function sha256buf(buf) {
    return crypto.createHash('sha256').update(buf).digest();
}
function b64(buf) {
    return Buffer.from(buf).toString('base64');
}
function hex(n) {
    return crypto.randomBytes(n).toString('hex');
}

/* ---------------- machineId ---------------- */
function machineId(guid, uuid) {
    return sha256hex(`guid:${guid}|uuid:${uuid}`).slice(0, 32);
}

/* ---------------- license.dat ---------------- */
function deriveKey(mid) {
    return sha256buf(mid + SALT); // 32 字节
}
function writeLicense(opts) {
    const mid = String(opts.machine);
    if (!/^[0-9a-f]{32}$/i.test(mid)) throw new Error('machine 必须是 32 位 hex');
    const key = deriveKey(mid);
    const iv = crypto.randomBytes(16);
    const plain = {
        key: String(opts.card),
        expireAt: new Date(Date.now() + Number(opts.days || 3650) * 86400000).toISOString(),
        sessionToken: hex(32),          // 64 hex
        sessionId: hex(16),             // 32 hex
        validatedAt: Date.now(),
        aiTokenQuota: Number(opts.quota == null ? 9999999 : opts.quota),
        machineId: mid,
    };
    const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
    const ct = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(plain), 'utf8')), cipher.final()]);
    const text = iv.toString('hex') + ':' + ct.toString('hex');
    if (opts.out) {
        fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
        fs.writeFileSync(opts.out, text, 'utf8');
    }
    return { file: opts.out || null, plain, text, bytes: Buffer.byteLength(text) };
}
function readLicense(file, mid) {
    const text = fs.readFileSync(file, 'utf8').trim();
    const [ivHex, ctHex] = text.split(':');
    if (!ivHex || !ctHex) throw new Error('格式不是 ivHex:ctHex');
    const key = deriveKey(mid);
    const d = crypto.createDecipheriv('aes-256-cbc', key, Buffer.from(ivHex, 'hex'));
    const pt = Buffer.concat([d.update(Buffer.from(ctHex, 'hex')), d.final()]).toString('utf8');
    return JSON.parse(pt);
}

/* ---------------- integrity.json ---------------- */
const HASHED_FILES = [
    'main.js', 'tools.js', 'tools-xhs.js', 'runtime-session-coherence.js',
    'guard-keys.js', 'core-lease.js', 'rev-guard.js',
];
function canonical(obj, mode) {
    if (mode === 'insertion') return JSON.stringify(obj);
    // 默认：所有层级 key 字典序，无空白
    const walk = (v) => {
        if (Array.isArray(v)) return v.map(walk);
        if (v && typeof v === 'object') {
            const out = {};
            for (const k of Object.keys(v).sort()) out[k] = walk(v[k]);
            return out;
        }
        return v;
    };
    return JSON.stringify(walk(obj));
}
function buildIntegrity(appDir, privPem, mode) {
    const files = {};
    for (const name of HASHED_FILES) {
        const p = path.join(appDir, name);
        if (!fs.existsSync(p)) continue;
        files[name] = sha256hex(fs.readFileSync(p));
    }
    const body = { version: 2, generatedAt: new Date().toISOString(), files };
    // 候选签名覆盖范围：规范化后的 body / 原文 body / files 的规范串
    const candidates = {
        'body.canonical': canonical(body, mode),
        'body.raw': JSON.stringify(body),
        'files.canonical': canonical(files, mode),
    };
    const priv = fs.readFileSync(privPem, 'utf8');
    const sigs = {};
    for (const [k, text] of Object.entries(candidates)) {
        sigs[k] = b64(crypto.sign('RSA-SHA256', Buffer.from(text, 'utf8'), priv));
    }
    return { body, sigs };
}
function verifyIntegrity(integrityFile, appDir, pubPem, sigVariant, mode) {
    const doc = JSON.parse(fs.readFileSync(integrityFile, 'utf8'));
    const pub = fs.readFileSync(pubPem, 'utf8');
    // 1) 哈希比对
    const hashResults = {};
    let hashOk = true;
    for (const [name, want] of Object.entries(doc.files || {})) {
        const p = path.join(appDir, name);
        const got = fs.existsSync(p) ? sha256hex(fs.readFileSync(p)) : '(missing)';
        hashResults[name] = got === want;
        if (got !== want) hashOk = false;
    }
    // 2) 验签（逐个候选覆盖范围试）
    const files = doc.files || {};
    const bodyA = { version: doc.version, generatedAt: doc.generatedAt, files };
    const candidates = {
        'body.canonical': canonical(bodyA, mode),
        'body.raw': JSON.stringify(bodyA),
        'files.canonical': canonical(files, mode),
    };
    const sigOk = {};
    for (const [k, text] of Object.entries(candidates)) {
        try {
            sigOk[k] = crypto.verify('RSA-SHA256', Buffer.from(text, 'utf8'), pub, Buffer.from(doc.sig || '', 'base64'));
        } catch (e) {
            sigOk[k] = false;
        }
    }
    return { hashOk, hashResults, sigOk, passed: hashOk && Object.values(sigOk).some(Boolean) };
}

/* ---------------- capability ---------------- */
function issueCapability(opts) {
    const payload = {
        sub: String(opts.card),
        machineId: String(opts.machine),
        features: String(opts.features || 'live-barrage,im-protocol,feature-ops').split(',').map(s => s.trim()).filter(Boolean),
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + Number(opts.hours || 24) * 3600,
        nonce: hex(8),
    };
    const text = canonical(payload, 'sorted');
    const priv = fs.readFileSync(opts.key, 'utf8');
    const sig = b64(crypto.sign('RSA-SHA256', Buffer.from(text, 'utf8'), priv));
    const opKey = sha256buf(text).toString('hex'); // 样本里 opKey 是 32 字节 hex
    const out = { payload, payloadText: text, sig, opKey };
    if (opts.out) fs.writeFileSync(opts.out, JSON.stringify(out, null, 2), 'utf8');
    return out;
}
function verifyCapability(file, pubPem) {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    const text = doc.payloadText || canonical(doc.payload, 'sorted');
    const pub = fs.readFileSync(pubPem, 'utf8');
    let ok = false;
    try {
        ok = crypto.verify('RSA-SHA256', Buffer.from(text, 'utf8'), pub, Buffer.from(doc.sig, 'base64'));
    } catch (e) {
        ok = false;
    }
    const expired = doc.payload && doc.payload.exp ? doc.payload.exp * 1000 < Date.now() : false;
    return { ok, expired };
}

/* ---------------- CLI ---------------- */
function args(argv) {
    const o = { _: [] };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a.startsWith('--')) {
            const k = a.slice(2);
            const v = (argv[i + 1] && !argv[i + 1].startsWith('--')) ? argv[++i] : true;
            o[k] = v;
        } else o._.push(a);
    }
    return o;
}
function main() {
    const o = args(process.argv.slice(2));
    const cmd = o._[0];
    const out = (x) => console.log(JSON.stringify(x, null, 2));
    try {
        switch (cmd) {
            case 'machine': {
                if (!o.guid || !o.uuid) throw new Error('需要 --guid 与 --uuid');
                out({ machineId: machineId(o.guid, o.uuid) });
                break;
            }
            case 'license': {
                if (!o.card || !o.machine) throw new Error('需要 --card 与 --machine');
                out(writeLicense(o));
                break;
            }
            case 'read': {
                if (!o.license || !o.machine) throw new Error('需要 --license 与 --machine');
                out(readLicense(o.license, o.machine));
                break;
            }
            case 'integrity': {
                if (!o.app || !o.key) throw new Error('需要 --app 与 --key');
                const r = buildIntegrity(o.app, o.key, o.mode || 'sorted');
                if (o.out) {
                    const doc = Object.assign({}, r.body, { sig: r.sigs['body.canonical'] });
                    fs.writeFileSync(o.out, JSON.stringify(doc, null, 2), 'utf8');
                    r.written = o.out;
                }
                out({ files: r.body.files, sigs: r.sigs });
                break;
            }
            case 'verify-integrity': {
                if (!o.integrity || !o.app || !o.ipub) throw new Error('需要 --integrity --app --ipub');
                out(verifyIntegrity(o.integrity, o.app, o.ipub, null, o.mode || 'sorted'));
                break;
            }
            case 'capability': {
                if (!o.card || !o.machine || !o.key) throw new Error('需要 --card --machine --key');
                out(issueCapability(o));
                break;
            }
            case 'verify-cap': {
                if (!o.cap || !o.cpub) throw new Error('需要 --cap 与 --cpub');
                out(verifyCapability(o.cap, o.cpub));
                break;
            }
            default:
                console.log('未知命令。可用: machine | license | read | integrity | verify-integrity | capability | verify-cap');
        }
    } catch (e) {
        console.error('ERR: ' + e.message);
        process.exitCode = 1;
    }
}
main();
