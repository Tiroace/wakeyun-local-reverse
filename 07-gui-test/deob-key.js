#!/usr/bin/env node
/**
 * deob-key.js v2 —— 精准抠出「字符串数组函数 + 解码器 + 旋转 IIFE」，在干净沙箱里跑。
 * 结构（tools.js 实况）：
 *   function _0x1820(){ ...字符串数组... }
 *   function _0x1f2d(_0x..,_0x..){ ...base64/rc4 解码... }
 *   const _0x389d40=_0x1f2d;(function(_0x59b686,_0x308752){ ... }(_0x1820,0x279a7));
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const APP = 'C:\\Users\\Administrator\\Desktop\\新建文件夹 (3)\\wakelab\\dist\\package\\resources\\app';
const src = fs.readFileSync(path.join(APP, 'tools.js'), 'utf8');

function block(startIdx) {
    let i = src.indexOf('{', startIdx), depth = 0;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(startIdx, i + 1); }
    }
    return '';
}

const arrIdx = src.indexOf('function _0x1820');
const decIdx = src.indexOf('function _0x1f2d');
const rotIdx = src.indexOf('const _0x389d40=_0x1f2d;');
if (arrIdx < 0 || decIdx < 0 || rotIdx < 0) {
    console.error('定位失败', { arrIdx, decIdx, rotIdx });
    process.exit(1);
}
const arrDef = block(arrIdx);
const decDef = block(decIdx);
const rotEnd = src.indexOf('0x279a7));', rotIdx);
const rotDef = src.slice(rotIdx, rotEnd + '0x279a7));'.length);

console.log('arrDef', arrDef.length, '| decDef', decDef.length, '| rotDef', rotDef.length);

const code = [
    arrDef,
    decDef,
    rotDef,
    'globalThis.__dec = _0x1f2d;'
].join('\n');

const sandbox = { console: console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
try {
    vm.runInContext(code, sandbox, { timeout: 20000 });
} catch (e) {
    console.error('执行失败:', e.message);
    process.exit(1);
}
const dec = sandbox.__dec;
if (typeof dec !== 'function') { console.error('没拿到解码器'); process.exit(1); }

const map = { ticketField: 0x1a7d, uidField: 0x1871, tokenField: 0x72c };
const out = {};
Object.keys(map).forEach(function (k) {
    try { out[k] = dec(map[k]); } catch (e) { out[k] = 'ERR ' + e.message; }
});
console.log('=== 字段名 ===');
console.log(JSON.stringify(out, null, 2));

console.log('=== 提示文案校验 ===');
[0xf39, 0x39e, 0x52b, 0x4b4].forEach(function (v) {
    try { console.log('  0x' + v.toString(16), '=>', JSON.stringify(dec(v))); } catch (e) { }
});
