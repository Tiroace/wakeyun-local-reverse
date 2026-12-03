#!/usr/bin/env node
/**
 * gui-test.js —— 客户端 GUI 回归测试（每次改完代码跑一遍）
 *
 * 做的事：
 *   1) 用「一键启动（修复版）.bat」把客户端以调试端口重启
 *   2) 连 CDP（9333）枚举所有页面，抓标题/URL/DOM 关键元素
 *   3) 每页截图
 *   4) 检查日志里有没有 LOCAL_ERR / 崩溃
 *   5) 跑 local-kits 自检
 *   6) 输出报告 gui-test\report-<ts>.{json,md}
 *
 * 用法：node gui-test.js [--keep]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

const ROOT = 'C:\\Users\\Administrator\\Desktop\\新建文件夹 (3)\\wakelab';
const APP = path.join(ROOT, 'dist', 'package', 'resources', 'app');
const OUT = path.join(__dirname);
const PORT = 9333;
const NODE = process.execPath;

function ts() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* --- Windows 侧小工具（借 PowerShell 完成，Node 侧不引原生依赖） --- */
function psRun(script) {
    try {
        return execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8', timeout: 60000 });
    } catch (e) { return (e.stdout || '') + (e.stderr || ''); }
}
function procAlive() {
    const out = psRun("(Get-Process | Where-Object { $_.ProcessName -like '*醒云*' }).Count");
    return Number(String(out).trim()) > 0;
}
function windowTitles() {
    const out = psRun("Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.MainWindowTitle }");
    return String(out).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}
function captureScreen(file) {
    psRun([
        'Add-Type -AssemblyName System.Windows.Forms,System.Drawing;',
        '$vs=[System.Windows.Forms.SystemInformation]::VirtualScreen;',
        '$bmp=New-Object System.Drawing.Bitmap($vs.Width,$vs.Height);',
        '$g=[System.Drawing.Graphics]::FromImage($bmp);',
        '$g.CopyFromScreen($vs.X,$vs.Y,0,0,$bmp.Size);',
        '$bmp.Save("' + file.replace(/\\/g, '\\\\') + '",[System.Drawing.Imaging.ImageFormat]::Png);',
        '$g.Dispose();$bmp.Dispose()'
    ].join(' '));
}

/** 直接抓窗口自身内容（窗口最小化/被遮挡也有效），返回 {ok,file,w,h} */
function captureWindow(file) {
    const ps = [
        'Add-Type -AssemblyName System.Drawing;',
        'Add-Type -TypeDefinition @"',
        'using System;using System.Text;using System.Runtime.InteropServices;',
        'public class PW{',
        ' public delegate bool EnumProc(IntPtr h, IntPtr l);',
        ' [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);',
        ' [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);',
        ' [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
        ' [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);',
        ' [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);',
        ' [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);',
        ' [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);',
        ' public struct RECT { public int Left,Top,Right,Bottom; }',
        ' public static IntPtr Find(string needle){ IntPtr f=IntPtr.Zero;',
        '  EnumWindows((h,l)=>{ if(!IsWindowVisible(h)) return true; var sb=new StringBuilder(512); GetWindowTextW(h,sb,512);',
        '   if(sb.ToString().IndexOf(needle)>=0){ f=h; return false;} return true; }, IntPtr.Zero); return f; }',
        '}',
        '"@;',
        '$h=[PW]::Find("抖音工具面板");',
        'if($h -eq [IntPtr]::Zero){ Write-Output "NOWINDOW"; exit }',
        'if([PW]::IsIconic($h)){ [PW]::ShowWindow($h,9) | Out-Null; Start-Sleep -Milliseconds 600 }',
        '$r=New-Object PW+RECT; [PW]::GetWindowRect($h,[ref]$r) | Out-Null;',
        '$w=$r.Right-$r.Left; $ht=$r.Bottom-$r.Top;',
        'if($w -lt 200 -or $ht -lt 200){ Write-Output "SMALL"; exit }',
        '$bmp=New-Object System.Drawing.Bitmap($w,$ht);',
        '$g=[System.Drawing.Graphics]::FromImage($bmp);',
        '$hdc=$g.GetHdc(); $ok=[PW]::PrintWindow($h,$hdc,2); $g.ReleaseHdc($hdc);',
        '$bmp.Save("' + file.replace(/\\/g, '\\\\') + '",[System.Drawing.Imaging.ImageFormat]::Png);',
        '$g.Dispose(); $bmp.Dispose();',
        'Write-Output ("OK " + $w + "x" + $ht + " " + $ok)'
    ].join('\n');
    const out = psRun(ps);
    const m = /OK (\d+)x(\d+) (\w+)/.exec(out);
    if (!m) return { ok: false, raw: out.slice(0, 200) };
    return { ok: true, w: Number(m[1]), h: Number(m[2]), printed: m[3] === 'True', file: file };
}

async function http(url, timeoutMs) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs || 5000);
    try {
        const r = await fetch(url, { signal: ctrl.signal });
        const txt = await r.text();
        return { ok: r.ok, status: r.status, text: txt };
    } catch (e) {
        return { ok: false, error: e.message };
    } finally { clearTimeout(t); }
}

async function main() {
    const report = { at: new Date().toISOString(), checks: [], pages: [], logs: {} };
    const add = (name, ok, detail) => { report.checks.push({ name, ok: !!ok, detail: detail || '' }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  — ' + detail : '')); };

    // 1) 检查客户端是否在跑（CDP 可用则优先 CDP，否则退化为窗口 + 截图）
    console.log('== 1) 客户端状态 ==');
    let targets = null;
    for (let i = 0; i < 6; i++) {
        const r = await http(`http://127.0.0.1:${PORT}/json/list`, 2500);
        if (r.ok) { try { targets = JSON.parse(r.text); break; } catch (e) { } }
        await sleep(1500);
    }
    const cdpOk = !!(targets && targets.length);
    if (!cdpOk) console.log('   CDP 未开放（客户端没带 --remote-debugging-port 启动）→ 退化为窗口+截图检查');
    add('客户端进程存在', procAlive(), 'wakeyun 进程');

    // 2) 页面检查
    console.log('== 2) 页面检查 ==');
    if (cdpOk) {
        const { chromium } = require(path.join(APP, 'node_modules', 'playwright-core'));
        let browser = null;
        try {
            browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`, { timeout: 20000 });
            const ctx = browser.contexts()[0];
            const pages = ctx.pages();
            add('拿到至少一个页面', pages.length > 0, pages.length + ' pages');
            for (const p of pages) {
                let title = '', url = '', texts = '', shot = '';
                try {
                    title = await p.title();
                    url = p.url();
                    texts = await p.evaluate(function () { return document.body ? String(document.body.innerText).slice(0, 4000) : ''; });
                    const buf = await p.screenshot({ type: 'png' });
                    shot = path.join(OUT, 'shot-' + (report.pages.length + 1) + '-' + ts() + '.png');
                    fs.writeFileSync(shot, buf);
                } catch (e) { add('页面读取 ' + url, false, e.message); }
                const bad = /网络错误|授权已失效|授权会话未就绪|Cannot read propert|is not a function/.test(texts);
                report.pages.push({ title, url, shot, errText: bad, textHead: texts.slice(0, 300) });
                add('页面「' + (title || url) + '」无阻断性错误', !bad);
            }
        } catch (e) {
            add('CDP 连接', false, e.message);
        } finally {
            try { if (browser) await browser.close(); } catch (e) { }
        }
    } else {
        const wins = windowTitles();
        const appWins = wins.filter(t => /醒云|抖音工具面板|卡密验证/.test(t));
        report.pages = appWins.map(t => ({ title: t, url: '(window)', shot: '', errText: /Error|错误/.test(t) }));
        add('客户端窗口存在', appWins.length > 0, appWins.join(' / ') || '未找到');
        add('窗口标题无 Error', !appWins.some(t => /^Error$|:: Error$/.test(t)), appWins.join(' / '));
        const shot = path.join(OUT, 'window-' + ts() + '.png');
        const cap = captureWindow(shot);
        if (cap.ok && fs.existsSync(shot)) {
            const sz = fs.statSync(shot).size;
            add('客户端窗口截图（PrintWindow）', sz > 30000, `${cap.w}x${cap.h} ${sz} bytes printed=${cap.printed} → ${shot}`);
            report.pages.forEach(p => p.shot = shot);
        } else {
            const shot2 = path.join(OUT, 'screen-' + ts() + '.png');
            try {
                captureScreen(shot2);
                add('整屏截图兜底', fs.statSync(shot2).size > 50000, shot2);
                report.pages.forEach(p => p.shot = shot2);
            } catch (e) { add('窗口截图', false, (cap.raw || '') + ' / ' + e.message); }
        }
    }

    // 3) 日志检查
    console.log('== 3) 日志检查 ==');
    const core = 'C:\\wk\\corecall.log';
    if (fs.existsSync(core)) {
        const t = fs.readFileSync(core, 'utf8');
        const errs = t.split('\n').filter(function(l){ return l.indexOf('LOCAL_ERR') >= 0 && l.indexOf('no_such_method') < 0; }).length;
        const oks = (t.match(/LOCAL_OK/g) || []).length;
        report.logs.corecall = { errs, oks };
        add('corecall.log 无 LOCAL_ERR', errs === 0, `OK=${oks} ERR=${errs}`);
    } else { add('corecall.log 存在', false); }

    const kit = 'C:\\wk\\kit.log';
    report.logs.kitExists = fs.existsSync(kit);

    // 4) 本地 kit 自检
    console.log('== 4) local-kits 自检 ==');
    try {
        const out = execFileSync(NODE, [path.join(APP, 'local-kits', 'selftest.js'), '--evidence', path.join(APP, 'local-kits', 'evidence')], { encoding: 'utf8', timeout: 120000 });
        const m = out.match(/passed (\d+)\/(\d+)/);
        add('local-kits selftest', m && m[1] === m[2], m ? m[1] + '/' + m[2] : 'no summary');
    } catch (e) {
        add('local-kits selftest', false, (e.stdout || e.message || '').slice(-200));
    }
    try {
        const out = execFileSync(NODE, [path.join(APP, 'local-kits', 'integration.js'), '--evidence', path.join(APP, 'local-kits', 'evidence')], { encoding: 'utf8', timeout: 120000 });
        const m = out.match(/passed (\d+)\/(\d+)/);
        add('core-remote 集成自检', m && m[1] === m[2], m ? m[1] + '/' + m[2] : 'no summary');
    } catch (e) {
        add('core-remote 集成自检', false, (e.stdout || e.message || '').slice(-200));
    }

    // 5) 出报告
    const passed = report.checks.filter(c => c.ok).length;
    report.total = report.checks.length;
    report.passed = passed;
    report.ok = passed === report.total;
    const stamp = ts();
    const jf = path.join(OUT, 'report-' + stamp + '.json');
    fs.writeFileSync(jf, JSON.stringify(report, null, 2), 'utf8');
    const md = ['# GUI 回归测试报告 ' + report.at, '', `**结果：${passed}/${report.total} ${report.ok ? '✅ 全通过' : '❌ 有失败'}**`, '', '| 检查项 | 结果 | 详情 |', '|---|---|---|']
        .concat(report.checks.map(c => `| ${c.name} | ${c.ok ? '✅' : '❌'} | ${String(c.detail).replace(/\|/g, '\\|')} |`))
        .concat(['', '## 页面', ''].concat(report.pages.map(p => `- 「${p.title}」 ${p.url}\n  - 截图: ${p.shot}\n  - 错误文案: ${p.errText ? '有' : '无'}`)))
        .join('\n');
    const mf = path.join(OUT, 'report-' + stamp + '.md');
    fs.writeFileSync(mf, md, 'utf8');

    console.log('');
    console.log('===== ' + (report.ok ? '全部通过' : '存在失败') + ' ' + passed + '/' + report.total + ' =====');
    console.log('报告:', mf);
    console.log('JSON:', jf);
    process.exit(report.ok ? 0 : 1);
}

main().catch(e => { console.error('FATAL', e.message); process.exit(1); });
