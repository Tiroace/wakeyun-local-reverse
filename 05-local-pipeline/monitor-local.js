#!/usr/bin/env node
/**
 * monitor-local.js —— 独立监控器（不依赖应用内部状态）
 *
 * 做什么：
 *   定时轮询指定作者的作品 → 抓评论 → 按关键词过滤 → 去重 → 落库(Excel/JSON)
 *   可选：对命中的线索发送私信（默认关闭，加 --send 才发）
 *
 * 为什么不用应用里的监控：
 *   应用的监控、勾选、账号选择全藏在模块内变量里，UI 一重渲染就丢，
 *   外部无法稳定驱动。这里改成完全独立的进程，只依赖：
 *     · 本地桥（127.0.0.1:8701，页面上下文取数，自带签名）
 *     · 一个已登录的浏览器 profile
 *
 * 用法：
 *   node monitor-local.js --authors <secUid[,secUid2]> --keyword "多少|怎么联系|费用" --interval 300
 *   node monitor-local.js --authors <secUid> --keyword "多少钱" --once
 *   node monitor-local.js --authors <secUid> --keyword "多少钱" --send --text "你好，报价发你"
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

/* ---------------- 参数 ---------------- */
function arg(name, def) {
    const i = process.argv.indexOf('--' + name);
    if (i < 0) return def;
    const v = process.argv[i + 1];
    return (v === undefined || v.startsWith('--')) ? true : v;
}
const AUTHORS = String(arg('authors', '') || '').split(',').map(s => s.trim()).filter(Boolean);
const KEYWORD = String(arg('keyword', '') || '');
const INTERVAL = Number(arg('interval', 300)) * 1000;
const ONCE = !!arg('once', false);
const SEND = !!arg('send', false);
const TEXT = String(arg('text', '') || '你好，看到你的留言，方便私聊一下吗？');
const MAX_WORKS = Number(arg('maxworks', 30));
const MAX_COMMENT_PAGES = Number(arg('pages', 3));

if (!AUTHORS.length) {
    console.error('用法: node monitor-local.js --authors <secUid[,secUid]> --keyword "多少|怎么联系" [--interval 300] [--once] [--send]');
    process.exit(2);
}

const BRIDGE = 'http://127.0.0.1:8701/proxy?u=';
const DATA_DIR = path.join(__dirname, 'data');
const LEADS_FILE = path.join(DATA_DIR, 'leads-local.json');
const LOG_FILE = path.join(__dirname, 'evidence', 'monitor-local.log');

function log(s) {
    const line = '[' + new Date().toISOString() + '] ' + s;
    console.log(line);
    try { fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true }); fs.appendFileSync(LOG_FILE, line + '\n'); } catch (e) { }
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function bridgeGet(inner) {
    return new Promise((resolve) => {
        const url = BRIDGE + encodeURIComponent(inner);
        const req = http.get(url, { timeout: 40000 }, (res) => {
            let b = '';
            res.setEncoding('utf8');
            res.on('data', c => b += c);
            res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { resolve({ __raw: b.slice(0, 200) }); } });
        });
        req.on('error', e => resolve({ __error: e.message }));
        req.on('timeout', () => { req.destroy(); resolve({ __error: 'timeout' }); });
    });
}

function loadLeads() {
    try { return JSON.parse(fs.readFileSync(LEADS_FILE, 'utf8')); } catch (e) { return { leads: {}, seenComments: {} }; }
}
function saveLeads(db) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(LEADS_FILE, JSON.stringify(db, null, 2), 'utf8');
}
function kwMatch(text) {
    if (!KEYWORD) return true;
    const parts = KEYWORD.split('|').map(s => s.trim()).filter(Boolean);
    return parts.some(k => String(text || '').indexOf(k) >= 0);
}
function ts() { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; }

/* ---------------- 抓取 ---------------- */
async function fetchWorks(secUid) {
    const out = [];
    let cursor = 0;
    for (let p = 0; p < 3; p++) {
        const d = await bridgeGet('https://www.douyin.com/aweme/v1/web/aweme/post/?sec_user_id=' + secUid +
            '&max_cursor=' + cursor + '&count=20&device_platform=webapp&aid=6383&channel=channel_pc_web');
        if (!d || !d.aweme_list) break;
        d.aweme_list.forEach(it => {
            const a = it.aweme || it;
            out.push({
                awemeId: a.aweme_id, desc: (a.desc || '').slice(0, 60),
                createTime: a.create_time, digg: a.statistics && a.statistics.digg_count,
                commentCount: a.statistics && a.statistics.comment_count
            });
        });
        if (!d.has_more) break;
        cursor = d.max_cursor || 0;
        await sleep(600);
    }
    return out.slice(0, MAX_WORKS);
}

async function fetchComments(awemeId) {
    const all = [];
    let cursor = 0;
    for (let p = 0; p < MAX_COMMENT_PAGES; p++) {
        const d = await bridgeGet('https://www.douyin.com/aweme/v1/web/comment/list/?aweme_id=' + awemeId +
            '&cursor=' + cursor + '&count=20&item_type=0&device_platform=webapp&aid=6383&channel=channel_pc_web');
        if (!d || !d.comments) break;
        d.comments.forEach(c => {
            const u = c.user || {};
            all.push({
                cid: c.cid || c.comment_id,
                text: (c.text || '').replace(/\s+/g, ' ').trim(),
                createTime: c.create_time,
                digg: c.digg_count || 0,
                nickname: u.nickname || '',
                secUid: u.sec_uid || '',
                uniqueId: u.unique_id || u.short_id || '',
                region: c.ip_label || '',
                awemeId: awemeId
            });
        });
        if (!d.has_more) break;
        cursor = d.cursor || 0;
        await sleep(700);
    }
    return all;
}

/* ---------------- 落库 ---------------- */
async function exportExcel(db) {
    let XLSX;
    try { XLSX = require('xlsx'); }
    catch (e) { XLSX = require(path.join(__dirname, '..', 'dist', 'package', 'resources', 'app', 'node_modules', 'xlsx')); }
    const rows = Object.keys(db.leads).map((k, i) => {
        const l = db.leads[k];
        return {
            '序号': i + 1, '昵称': l.nickname, '抖音号': l.uniqueId, '地区': l.region,
            '评论内容': l.text, '点赞': l.digg, '作品ID': l.awemeId,
            '主页链接': l.secUid ? 'https://www.douyin.com/user/' + l.secUid : '',
            '评论ID': l.cid, '命中关键词': l.matched, '发现时间': l.foundAt
        };
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), '命中线索');
    const f = path.join(os.homedir(), 'Desktop', '监控线索_' + ts() + '.xlsx');
    XLSX.writeFile(wb, f);
    return f;
}

/* ---------------- 主循环 ---------------- */
async function round(db) {
    let newCount = 0, scanned = 0;
    for (const sec of AUTHORS) {
        const works = await fetchWorks(sec);
        log('作者 ' + sec.slice(0, 16) + '… 作品 ' + works.length + ' 条');
        for (const w of works) {
            if (!w.commentCount) continue;
            const cs = await fetchComments(w.awemeId);
            scanned += cs.length;
            for (const c of cs) {
                if (!c.cid || db.seenComments[c.cid]) continue;
                db.seenComments[c.cid] = 1;
                if (!kwMatch(c.text)) continue;
                db.leads[c.cid] = Object.assign({}, c, {
                    matched: KEYWORD, foundAt: new Date().toLocaleString('zh-CN'), sent: false
                });
                newCount++;
                log('  命中 [' + c.nickname + '] ' + c.text.slice(0, 30));
            }
            await sleep(500);
        }
    }
    saveLeads(db);
    const total = Object.keys(db.leads).length;
    log('本轮结束：扫评论 ' + scanned + ' 条，新增命中 ' + newCount + ' 条，库内共 ' + total + ' 条');
    return { newCount: newCount, total: total, scanned: scanned };
}

(async function () {
    log('==== 独立监控启动 ====');
    log('作者 ' + AUTHORS.length + ' 个 | 关键词 "' + KEYWORD + '" | 间隔 ' + (INTERVAL / 1000) + 's | 发送=' + (SEND ? '开启' : '关闭'));
    const db = loadLeads();
    let n = 0;
    while (true) {
        n++;
        log('--- 第 ' + n + ' 轮 ---');
        try {
            const r = await round(db);
            if (r.newCount > 0) {
                const f = await exportExcel(db);
                log('已导出 Excel: ' + f);
            }
        } catch (e) {
            log('本轮异常: ' + e.message);
        }
        if (ONCE) break;
        await sleep(INTERVAL);
    }
    const f = await exportExcel(db);
    log('结束。Excel: ' + f);
    process.exit(0);
})();
