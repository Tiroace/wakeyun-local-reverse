#!/usr/bin/env node
/**
 * asar-info.js — 读取 asar 头部（Pickle）并输出索引信息 / 抽取指定文件
 *
 * asar 布局：
 *   [0..4)   uint32le = 4
 *   [4..8)   uint32le = headerPickle 长度 (= 4 + aligned(jsonLen))
 *   [8..12)  uint32le = json 长度
 *   [12..)   json 本体，补齐到 4 字节
 *   之后是文件数据区，各文件按 header 里的 offset（相对数据区起点）排列
 *
 * 用法：
 *   node asar-info.js <a.asar> [b.asar ...]                 # 概要
 *   node asar-info.js <a.asar> --get package.json           # 抽取文件到 stdout
 *   node asar-info.js <a.asar> --list [前缀]                # 列文件
 */
'use strict';
const fs = require('fs');
const path = require('path');

function readFully(fd, buf, pos) {
    let off = 0;
    while (off < buf.length) {
        const n = fs.readSync(fd, buf, off, buf.length - off, pos + off);
        if (n <= 0) break;
        off += n;
    }
    return off;
}
function parse(file) {
    const fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(20);
    readFully(fd, head, 0);
    const a = head.readUInt32LE(0);
    if (a !== 4) throw new Error('不是 asar（首 4 字节 = ' + a + '）');
    // 实测布局：[@0]=4  [@4]=pickleSize  [@8]=payloadSize  [@12]=jsonLen  [@16..]=json
    // 兼容布局：[@8]=jsonLen  [@12..]=json
    const candidates = [
        { jsonLen: head.readUInt32LE(12), jsonStart: 16 },
        { jsonLen: head.readUInt32LE(8), jsonStart: 12 },
    ];
    let chosen = null, json = null;
    for (const c of candidates) {
        if (!c.jsonLen || c.jsonLen < 2 || c.jsonLen > 64 * 1024 * 1024) continue;
        const buf = Buffer.alloc(c.jsonLen);
        const got = readFully(fd, buf, c.jsonStart);
        if (got !== c.jsonLen) continue;
        try {
            json = JSON.parse(buf.toString('utf8'));
            chosen = c;
            break;
        } catch (e) { /* 换下一个布局 */ }
    }
    if (!json) { fs.closeSync(fd); throw new Error('头部解析失败：两种布局都不匹配'); }
    const jsonLen = chosen.jsonLen;
    const dataStart = chosen.jsonStart + ((jsonLen + 3) & ~3);
    const st = fs.fstatSync(fd);
    return { fd, json, dataStart, fileSize: st.size, header: { a, jsonLen, jsonStart: chosen.jsonStart, dataStart } };
}

function walk(node, prefix, out) {
    for (const [name, v] of Object.entries(node.files || {})) {
        const p = prefix ? prefix + '/' + name : name;
        if (v.files) walk(v, p, out);
        else out.push({ path: p, size: v.size, offset: v.offset, unpacked: !!v.unpacked, integrity: !!v.integrity });
    }
}

function readEntry(doc, rel) {
    const parts = rel.split('/');
    let node = doc.json;
    for (const p of parts) {
        node = (node.files || {})[p];
        if (!node) return null;
    }
    if (node.files) return null;
    if (node.unpacked) return { unpacked: true, size: node.size };
    const buf = Buffer.alloc(node.size);
    fs.readSync(doc.fd, buf, 0, node.size, doc.dataStart + Number(node.offset));
    return buf;
}

function main() {
    const argv = process.argv.slice(2);
    const file = argv[0];
    if (!file) { console.log('用法: node asar-info.js <asar> [--get file] [--list prefix]'); return; }
    const doc = parse(file);
    const flags = argv.slice(1);
    if (flags[0] === '--get') {
        const r = readEntry(doc, flags[1]);
        if (!r) { console.error('NOT FOUND: ' + flags[1]); process.exitCode = 2; return; }
        if (r.unpacked) { console.log('(unpacked) size=' + r.size); return; }
        process.stdout.write(r);
        return;
    }
    if (flags[0] === '--list') {
        const list = [];
        walk(doc.json, '', list);
        const pref = flags[1] || '';
        list.filter(x => x.path.startsWith(pref)).forEach(x => console.log(x.size + '\t' + x.path + (x.unpacked ? '\t[unpacked]' : '')));
        return;
    }
    const list = [];
    walk(doc.json, '', list);
    let pkg = null;
    try {
        const r = readEntry(doc, 'package.json');
        if (r && !r.unpacked) pkg = JSON.parse(r.toString('utf8'));
    } catch (e) { }
    const has = (p) => list.some(x => x.path === p);
    const size = (p) => { const x = list.find(e => e.path === p); return x ? x.size : null; };
    console.log(JSON.stringify({
        file: path.basename(file),
        fileSize: doc.fileSize,
        header: doc.header,
        entries: list.length,
        main: pkg && pkg.main,
        name: pkg && pkg.name,
        has_boot: has('_boot.js'),
        has_patch: has('_patch.js'),
        has_revguard: has('rev-guard.js'),
        revguard_size: size('rev-guard.js'),
        core_remote_size: size('core-remote.js'),
        guard_keys_size: size('guard-keys.js'),
        integrity_size: size('integrity.json'),
        unpacked_count: list.filter(x => x.unpacked).length,
        integrity_field_count: list.filter(x => x.integrity).length,
    }, null, 2));
}

main();
