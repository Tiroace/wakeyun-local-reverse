/**
 * 01-login 自检
 *   node 01-login\selftest.js               # 只检测，未登录则输出等待扫码与手动步骤
 *   node 01-login\selftest.js --wait=180    # 打开窗口并轮询等待你自己扫码
 *   node 01-login\selftest.js --headless    # 无头（无头下无法扫码，只做检测）
 * 证据：evidence/01-login.json
 */
'use strict';
const path = require('path');
const P = require('../lib/paths');
const { writeJson } = require('../lib/log');
const { runLoginCheck } = require('./login');

function arg(name, def) {
  const p = process.argv.find(a => a.startsWith('--' + name + '='));
  if (p) return p.slice(name.length + 3);
  return process.argv.includes('--' + name) ? true : def;
}

(async () => {
  P.ensureDirs();
  const ev = await runLoginCheck({
    waitSec: Number(arg('wait', 0)) || 0,
    headless: !!arg('headless', false),
  });
  writeJson(path.join(P.EVIDENCE, '01-login.json'), ev);

  console.log('\n===== 01-login =====');
  console.log('状态        :', ev.status === 'logged_in' ? '登录态有效' : '等待扫码');
  console.log('昵称        :', ev.nickname || '(未登录)');
  console.log('cookie 数   :', ev.cookieCount);
  console.log('profile     :', ev.profileDir);
  console.log('CDP 端口    :', ev.cdpPort);
  console.log('耗时        :', ev.elapsedMs + 'ms');
  if (ev.status !== 'logged_in') {
    console.log('\n需要你手动完成：');
    for (const s of ev.manualSteps) console.log('  ' + s);
  }
  console.log('证据        : evidence/01-login.json' + (ev.screenshot ? ', ' + path.basename(ev.screenshot) : ''));
  process.exit(0);
})().catch(e => {
  console.error('[01-login] FAIL', e && e.stack || e);
  try { writeJson(path.join(P.EVIDENCE, '01-login.json'), { module: '01-login', status: 'fail', error: String(e && e.message || e), at: new Date().toISOString() }); } catch (e2) {}
  process.exit(1);
});
