#!/usr/bin/env node
/**
 * deob-fields.js —— 把 renderLeadsTable / paintLeadsVirtualBody 里用到的混淆字段名解出来
 * 用法: node deob-fields.js C:\wk\render-src.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const TOOLS = 'C:\\Users\\Administrator\\Desktop\\新建文件夹 (3)\\wakelab\\dist\\package\\resources\\app\\tools.js';
const SRC = process.argv[2] || 'C:\\wk\\render-src.js';

const tools = fs.readFileSync(TOOLS, 'utf8');
const target = fs.readFileSync(SRC, 'utf8');

function block(startIdx, src) {
    let i = src.indexOf('{', startIdx), depth = 0;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(startIdx, i + 1); }
    }
    return '';
}

// 从 tools.js 取解码器（结构与 deob-key.js 相同）
const arrIdx = tools.indexOf('function _0x1820');
const decIdx = tools.indexOf('function _0x1f2d');
const rotIdx = tools.indexOf('const _0x389d40=_0x1f2d;');
if (arrIdx < 0 || decIdx < 0 || rotIdx < 0) { console.error('解码器定位失败'); process.exit(1); }
const arrDef = block(arrIdx, tools);
const decDef = block(decIdx, tools);
const rotEnd = tools.indexOf('0x279a7));', rotIdx);
const rotDef = tools.slice(rotIdx, rotEnd + '0x279a7));'.length);

const sandbox = { console: console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext([arrDef, decDef, rotDef, 'globalThis.__dec=_0x1f2d;'].join('\n'), sandbox, { timeout: 30000 });
const dec = sandbox.__dec;
if (typeof dec !== 'function') { console.error('解码器不可用'); process.exit(1); }

// 抓出所有 0x.... 偏移
const offs = Array.from(new Set((target.match(/0x[0-9a-fA-F]{2,5}/g) || []).map(s => s.toLowerCase())));
console.log('候选偏移 =', offs.length);

const seen = new Set();
const found = [];
for (const o of offs) {
    // 0x389d40(0x....) 这类：解码参数就是偏移本身
    let v = null;
    try { v = dec(parseInt(o, 16)); } catch (e) { continue; }
    if (typeof v !== 'string') continue;
    if (v.length < 2) continue;
    if (seen.has(v)) continue;
    seen.add(v);
    found.push({ off: o, name: v });
}
found.sort((a, b) => a.name.localeCompare(b.name));
console.log('解出的标识符 =', found.length);
for (const f of found) console.log('  ' + f.off + ' => ' + f.name);
