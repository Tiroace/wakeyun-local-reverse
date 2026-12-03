#!/usr/bin/env node
/**
 * patch-fuse.js — 关掉 Electron 的 asar 完整性校验（EnableEmbeddedAsarIntegrityValidation）
 * 并（可选）把 exe 内嵌的 app.asar 期望哈希替换成我们的构建哈希。
 *
 * 用法：
 *   node patch-fuse.js <in.exe> <out.exe> [--new-hash <hex64>] [--dry]
 */
'use strict';
const fs = require('fs');
const crypto = require('crypto');

const SENTINEL = Buffer.from('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX', 'ascii');
const FUSE_NAMES = [
    'RunAsNode', 'EnableCookieEncryption', 'EnableNodeOptionsEnvironmentVariable',
    'EnableNodeCliInspectArguments', 'EnableEmbeddedAsarIntegrityValidation',
    'OnlyLoadAppFromAsar', 'LoadBrowserProcessSpecificV8Snapshot',
    'GrantFileProtocolExtraPrivileges', 'WasmTrapHandlers',
];

function main() {
    const [inf, outf] = process.argv.slice(2);
    const args = process.argv.slice(3);
    const dry = args.includes('--dry');
    const newHashIdx = args.indexOf('--new-hash');
    const newHash = newHashIdx >= 0 ? String(args[newHashIdx + 1]).toLowerCase() : null;
    if (!inf || !outf) { console.log('用法: node patch-fuse.js <in.exe> <out.exe> [--new-hash hex64] [--dry]'); process.exit(2); }

    const buf = fs.readFileSync(inf);
    console.log('in       =', inf);
    console.log('size     =', buf.length);
    console.log('sha256   =', crypto.createHash('sha256').update(buf).digest('hex'));

    // ---- fuse ----
    const si = buf.indexOf(SENTINEL);
    console.log('sentinel offset =', si);
    let changed = false;
    if (si >= 0) {
        const base = si + SENTINEL.length;
        const ver = buf[base], cnt = buf[base + 1];
        console.log('fuse version =', ver, 'count =', cnt);
        for (let i = 0; i < cnt; i++) {
            const v = buf[base + 2 + i];
            console.log('  fuse[' + i + '] ' + (FUSE_NAMES[i] || ('fuse_' + i)) + ' = ' + v + " ('" + String.fromCharCode(v) + "')");
        }
        const idx = 4; // EnableEmbeddedAsarIntegrityValidation
        const idx2 = 5; // OnlyLoadAppFromAsar
        const flipList = [idx, idx2];
        for (const f of flipList) {
            if (cnt <= f) continue;
            const cur = buf[base + 2 + f];
            if (cur !== 0x30) {
                console.log('=> flip fuse[' + f + '] (' + (FUSE_NAMES[f] || f) + ') from ' + cur + ' to 48');
                if (!dry) { buf[base + 2 + f] = 0x30; changed = true; }
            } else {
                console.log('=> fuse[' + f + '] 已是 "0"');
            }
        }
    } else {
        console.log('!! 未找到 fuse 哨兵（可能不是标准 Electron 或有额外壳）');
    }

    // ---- 内嵌 asar 哈希 ----
    if (newHash) {
        // 1) 作为 ASCII hex 字符串存在
        const hexBuf = Buffer.from(newHash, 'ascii');
        // 找一个已知的原哈希：从错误信息里得到的 103d77be...
        const KNOWN = '103d77beb7ad2ed4b3839ff5cdcd00bf94f54f81de4595fbbc7cca9ebbcc61c9';
        let ki = buf.indexOf(Buffer.from(KNOWN, 'ascii'));
        console.log('embedded hex hash offset =', ki);
        if (ki >= 0) {
            console.log('=> 替换 ASCII hex 期望哈希 ->', newHash);
            if (!dry) { Buffer.from(newHash, 'ascii').copy(buf, ki); changed = true; }
        } else {
            // 2) 作为 raw 32 字节存在
            const rawKnown = Buffer.from(KNOWN, 'hex');
            const rawNew = Buffer.from(newHash, 'hex');
            const ri = buf.indexOf(rawKnown);
            console.log('embedded raw digest offset =', ri);
            if (ri >= 0) {
                console.log('=> 替换 raw 摘要 ->', newHash);
                if (!dry) { rawNew.copy(buf, ri); changed = true; }
            } else {
                console.log('!! 没找到内嵌哈希的 ASCII/raw 形式，只依赖 fuse 关闭');
            }
        }
    }

    if (dry) { console.log('[dry] 未写盘'); return; }
    fs.writeFileSync(outf, buf);
    console.log('write    =', outf, buf.length, changed ? '(patched)' : '(unchanged)');
}

main();
