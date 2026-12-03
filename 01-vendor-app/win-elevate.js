/**
 * Windows 打包版默认走管理员，但不写 requireAdministrator 进 manifest。
 * manifest 强制提权时，UAC 点「否」进程不会启动，用户感觉双击打不开。
 * 这里用 RunAs 主动提权，取消时可以弹窗说明。
 */
'use strict';

const { spawnSync } = require('child_process');

const MARK_ARG = '--wk-elevated=1';

function argvHasElevatedMark(argv) {
    return (argv || process.argv).some((a) => /^--wk-elevated(=1)?$/i.test(String(a || '')));
}

function isWindowsAdmin() {
    if (process.platform !== 'win32') return true;
    try {
        const r = spawnSync('powershell.exe', [
            '-NoProfile', '-NonInteractive', '-Command',
            '[bool](([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))',
        ], { encoding: 'utf8', windowsHide: true, timeout: 12000 });
        if (r.status === 0) return String(r.stdout || '').trim().toLowerCase() === 'true';
    } catch (e) { /* ignore */ }
    return false;
}

function psQuote(s) {
    return `'${String(s).replace(/'/g, "''")}'`;
}

function showElevateHint() {
    const text = '本软件需要管理员权限才能运行。\r\n\r\n请在 Windows 安全提示里点击「是」。\r\n若您使用的是无管理员权限的账号，请联系电脑管理员协助。';
    const title = '醒云 · 挖客云';
    try {
        spawnSync('powershell.exe', [
            '-NoProfile', '-Command',
            'Add-Type -AssemblyName PresentationFramework;'
            + `[System.Windows.MessageBox]::Show(${psQuote(text)}, ${psQuote(title)}, 'OK', 'Warning')|Out-Null`,
        ], { windowsHide: true, timeout: 30000 });
    } catch (e) { /* ignore */ }
}

/**
 * @param {{ enabled?: boolean }} [opts] enabled 为 false 时不处理（开发/演示）
 * @returns {boolean} true 表示当前进程应继续；false 表示已提权重启或应退出
 */
function ensureWindowsAdminOrExit(opts) {
    if (process.platform !== 'win32') return true;
    if (opts && opts.enabled === false) return true;
    if (process.env.WK_SKIP_ELEVATE === '1') return true;
    if (argvHasElevatedMark()) return true;
    if (isWindowsAdmin()) return true;

    const execPath = process.execPath;
    const passthrough = process.argv.slice(1).filter((a) => !/^--wk-elevated(=1)?$/i.test(String(a || '')));
    const argList = [...passthrough, MARK_ARG].map(psQuote).join(', ');
    const script = [
        'try {',
        `  Start-Process -FilePath ${psQuote(execPath)} -Verb RunAs -ArgumentList @(${argList})`,
        '  exit 0',
        '} catch {',
        '  if ($_.Exception.InnerException -and $_.Exception.InnerException.NativeErrorCode -eq 1223) { exit 1223 }',
        '  exit 1',
        '}',
    ].join(' ');

    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 60000,
    });
    const code = typeof r.status === 'number' ? r.status : 1;
    if (code === 0) {
        process.exit(0);
        return false;
    }
    if (code === 1223) showElevateHint();
    else showElevateHint();
    process.exit(0);
    return false;
}

module.exports = {
    ensureWindowsAdminOrExit,
    argvHasElevatedMark,
    isWindowsAdmin,
};
