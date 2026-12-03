#!/usr/bin/env node
/**
 * deob-main.js —— 用 main.js 自带解码器解出指定偏移的字符串
 * 用法：node deob-main.js 0x2be3 0x17ab 0xbe61 0x1599 ...
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FILE = 'C:\\Users\\Administrator\\Desktop\\新建文件夹 (3)\\wakelab\\dist\\package\\resources\\app\\main.js';
const src = fs.readFileSync(FILE, 'utf8');

function block(startIdx) {
    let i = src.indexOf('{', startIdx), depth = 0;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(startIdx, i + 1); }
    }
    return '';
}

const arrFn = '_0x6c79';
const decFn = '_0x3c21';

const arrIdx = src.indexOf('function ' + arrFn + '()');
const decIdx = src.indexOf('function ' + decFn + '(');
if (arrIdx < 0 || decIdx < 0) { console.error('定位失败'); process.exit(1); }

const arrDef = block(arrIdx);
const decDef = block(decIdx);

// 旋转 IIFE：const _0x536fd6=_0x3c21;(function(...){...}(_0x6c79,0x...));
const rotStart = src.indexOf('const _0x536fd6=' + decFn + ';');
let rotDef = '';
if (rotStart >= 0) {
    const after = src.indexOf('(function', rotStart);
    const m = /\}\(_0x6c79,[^)]+\)\);?/.exec(src.slice(after, after + 6000));
    if (m) rotDef = src.slice(after, after + m.index + m[0].length);
}
console.log('arrDef', arrDef.length, '| decDef', decDef.length, '| rotDef', rotDef.length);

const code = [arrDef, decDef, rotDef, 'globalThis.__dec = ' + decFn + ';'].join('\n');
const sandbox = { console: console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
try { vm.runInContext(code, sandbox, { timeout: 20000 }); }
catch (e) { console.error('执行失败:', e.message); process.exit(1); }

const dec = sandbox.__dec;
if (typeof dec !== 'function') { console.error('没拿到解码器'); process.exit(1); }

const offs = process.argv.slice(2);
// 每两个参数一组：偏移 + 密钥
const pairs = [];
for (let i = 0; i < offs.length; i += 2) pairs.push([offs[i], offs[i + 1]]);

for (const [o, key] of pairs) {
    const n = Number(o);
    try {
        const v = key ? dec(n, key) : dec(n);
        console.log(o + (key ? ' [' + key + ']' : '') + ' => ' + JSON.stringify(v));
    } catch (e) {
        console.log(o + ' => ERR ' + e.message);
    }
}
