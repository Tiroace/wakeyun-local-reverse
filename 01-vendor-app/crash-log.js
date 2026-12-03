/**
 * 崩溃只记到运行日志，不再往桌面写文件。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

let ctx = {
    app: null,
    appName: '醒云 · 挖客云',
    appVersion: '0.0.0',
    isIgnorableNetError: () => false,
};

const recentKeys = new Map();
const DEDUPE_MS = 8000;

function pad2(n) {
    return String(n).padStart(2, '0');
}

function fileTimestamp(d = new Date()) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}_${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`;
}

function getDesktopDir() {
    try {
        if (ctx.app && typeof ctx.app.getPath === 'function') {
            const desktop = ctx.app.getPath('desktop');
            if (desktop) return desktop;
        }
    } catch (e) { /* app 未 ready */ }
    const home = os.homedir();
    for (const name of ['Desktop', '桌面']) {
        const p = path.join(home, name);
        try {
            if (fs.existsSync(p)) return p;
        } catch (e) {}
    }
    return home;
}

function errToText(err) {
    if (err == null || err === '') return '';
    if (typeof err === 'string') return err;
    if (err instanceof Error) {
        return [err.message, err.stack].filter(Boolean).join('\n');
    }
    try {
        return JSON.stringify(err, null, 2);
    } catch (e) {
        return String(err);
    }
}

function explainCrash(kind, err, extra = {}) {
    const msg = String((err && err.message) || err || '').toLowerCase();
    const reason = String(extra.reason || extra.exitReason || '').toLowerCase();
    const type = String(extra.type || extra.processType || '').toLowerCase();
    const code = String((err && (err.code || err.errno)) || extra.code || '').toLowerCase();

    const out = {
        summary: '软件遇到未处理的严重错误，可能已闪退或白屏。',
        causes: [],
        tips: [
            '先完全退出软件再重新打开；若刚开了很多账号网页，可先点「全部隐藏」再试。',
            '若反复崩溃，把桌面这份日志发给技术支持。',
        ],
    };

    if (kind === 'render-process-gone' || kind === 'renderer-gone') {
        if (reason === 'oom' || reason === 'memory' || /out of memory|oom/i.test(msg)) {
            out.summary = '界面进程内存不够用了（常见于同时开着太多抖音网页/账号）。';
            out.causes = [
                '电脑内存偏小，或同时打开的账号聚合/私信网页太多。',
                '某个页面加载过大内容，把内存顶满了。',
            ];
            out.tips = [
                '重新打开后，在「账号聚合」点「全部隐藏」，只保留当前要用的 1～2 个账号。',
                '关闭其它占内存的软件，或适当加内存/虚拟内存。',
            ];
            return out;
        }
        if (reason === 'crashed' || reason === 'abnormally-exit' || reason === 'abnormal-exit') {
            out.summary = '软件主界面进程异常退出（可能白屏、闪一下又恢复或整窗关掉）。';
            out.causes = [
                '界面脚本或内嵌网页触发了 Chromium 内部错误。',
                '显卡/驱动与硬件加速不兼容（偶发）。',
            ];
            out.tips = [
                '若只是闪一下又自动恢复，可先继续用；若反复白屏，重启软件并减少同时打开的网页。',
                '更新显卡驱动；仍不行可把日志发给技术支持。',
            ];
            return out;
        }
        if (reason === 'killed') {
            out.summary = '界面进程被系统强制结束了（多为内存或杀毒/管家干预）。';
            out.causes = ['系统内存不足时 Windows 会结束占内存大的进程。', '安全软件可能误杀子进程。'];
            out.tips = ['释放内存后重开；把本软件加入杀毒/管家信任列表。'];
            return out;
        }
        out.summary = '软件主界面进程异常结束。';
        out.causes = [`系统回报原因：${reason || '未知'}`];
        return out;
    }

    if (kind === 'child-process-gone') {
        if (type === 'gpu' || /gpu/i.test(msg)) {
            out.summary = '显卡相关子进程挂了，可能导致网页花屏、黑屏或闪退。';
            out.causes = ['显卡驱动过旧或与 Electron 硬件加速不兼容。'];
            out.tips = ['更新显卡驱动；重启电脑后再开软件。'];
            return out;
        }
        out.summary = '软件后台有一个辅助进程异常退出。';
        out.causes = [`进程类型：${type || '未知'}，原因：${reason || '未知'}`];
        return out;
    }

    if (kind === 'main-uncaught' || kind === 'main-unhandled-rejection') {
        if (/enospc|no space|磁盘/i.test(msg + code)) {
            out.summary = '磁盘空间不足，程序写不了数据而报错。';
            out.causes = ['系统盘或软件数据盘满了。'];
            out.tips = ['清理磁盘空间后重试。'];
            return out;
        }
        if (/eacces|permission|拒绝访问/i.test(msg + code)) {
            out.summary = '没有权限读写文件（可能被安全软件拦截）。';
            out.causes = ['安装目录或数据目录权限不足。', '杀毒软件拦截写入。'];
            out.tips = ['用管理员身份运行一次，或把软件目录加入信任列表。'];
            return out;
        }
        if (kind === 'main-unhandled-rejection') {
            out.summary = '后台有一个异步任务失败且没被正确处理（有可能导致功能异常或随后崩溃）。';
        } else {
            out.summary = '软件主程序遇到未捕获的错误（严重时会直接闪退）。';
        }
        out.causes = [
            '某段业务代码抛出了异常（详见下方技术详情）。',
            '若发生在点某个功能之后，多半与该功能有关。',
        ];
        return out;
    }

    if (/net::err_|econnreset|etimedout|proxy|tunnel/i.test(msg)) {
        out.summary = '网络或代理连接异常（一般不会导致整软件崩溃，但可能伴随报错）。';
        out.causes = ['代理/IP 不通、抖音页面加载失败、网络超时。'];
        out.tips = ['检查代理与网络；换节点或关闭代理再试。'];
        return out;
    }

    return out;
}

function shouldDedupe(kind, err, extra) {
    const key = `${kind}|${String(extra.reason || '')}|${String((err && err.message) || err || '').slice(0, 120)}`;
    const now = Date.now();
    const last = recentKeys.get(key);
    if (last && now - last < DEDUPE_MS) return true;
    recentKeys.set(key, now);
    return false;
}

function writeCrashLog(options = {}) {
    const kind = options.kind || 'unknown';
    const err = options.error;
    const extra = options.extra && typeof options.extra === 'object' ? options.extra : {};

    if (kind === 'render-process-gone' && String(extra.reason || '').toLowerCase() === 'clean-exit') {
        return null;
    }
    if (shouldDedupe(kind, err, extra) && !options.force) {
        return null;
    }

    const tech = errToText(err);
    console.error('[崩溃]', kind, tech || err || '');
    return null;
}

function initCrashLogging(options = {}) {
    ctx = { ...ctx, ...options };

    const { app, ipcMain } = options;
    if (!app) return writeCrashLog;

    const onMainErr = (kind, err) => {
        if (typeof ctx.isIgnorableNetError === 'function' && ctx.isIgnorableNetError(err)) {
            return;
        }
        writeCrashLog({ kind, error: err });
    };

    process.removeAllListeners('uncaughtException');
    process.on('uncaughtException', (err) => {
        if (typeof ctx.isIgnorableNetError === 'function' && ctx.isIgnorableNetError(err)) {
            console.warn('[Main] 忽略网络/代理异常:', err && err.message ? err.message : err);
            return;
        }
        console.error('[Main] uncaughtException:', err);
        onMainErr('main-uncaught', err);
    });

    process.removeAllListeners('unhandledRejection');
    process.on('unhandledRejection', (reason) => {
        if (typeof ctx.isIgnorableNetError === 'function' && ctx.isIgnorableNetError(reason)) {
            console.warn('[Main] 忽略未处理网络 Promise:', reason && reason.message ? reason.message : reason);
            return;
        }
        console.error('[Main] unhandledRejection:', reason);
        onMainErr('main-unhandled-rejection', reason);
    });

    app.on('render-process-gone', (_event, webContents, details) => {
        writeCrashLog({
            kind: 'render-process-gone',
            error: new Error(`render-process-gone: ${(details && details.reason) || 'unknown'}`),
            extra: {
                ...(details || {}),
                url: webContents && !webContents.isDestroyed() ? webContents.getURL() : '',
            },
        });
    });

    app.on('child-process-gone', (_event, details) => {
        writeCrashLog({
            kind: 'child-process-gone',
            error: new Error(`child-process-gone: ${(details && details.reason) || 'unknown'}`),
            extra: details || {},
        });
    });

    if (ipcMain) {
        ipcMain.on('wk-write-crash-log', (_e, payload) => {
            if (!payload || typeof payload !== 'object') return;
            writeCrashLog({
                kind: payload.kind || 'renderer-report',
                error: payload.message || payload.error,
                extra: payload.extra || payload,
                force: !!payload.force,
            });
        });
    }

    return writeCrashLog;
}

module.exports = {
    initCrashLogging,
    writeCrashLog,
    explainCrash,
};
