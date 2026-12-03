/**
 * local-kits/ops.js — feature-ops kit 的本地实现
 *
 * 原厂把点赞/关注/评论/自动回复等"运营动作"放在服务器执行；这里改为本地生成
 * 可被 CDP 执行的原子动作计划，并带频率控制。
 *
 *   planLike(target)      —— 点赞计划
 *   planFollow(target)    —— 关注计划
 *   planComment(target, text) —— 评论计划
 *   autoReply(incoming, rules) —— 本地自动回复匹配
 *   rateGate(key, opts)   —— 频率闸门（每小时/每日上限）
 */
'use strict';

const buckets = Object.create(null);

function now() { return Date.now(); }

/** 频率闸门：滑动窗口计数 */
function rateGate(key, opts) {
    const o = opts || {};
    const perHour = Number(o.perHour || 60);
    const perDay = Number(o.perDay || 300);
    const b = buckets[key] || (buckets[key] = []);
    const t = now();
    const hourAgo = t - 3600 * 1000;
    const dayAgo = t - 24 * 3600 * 1000;
    const inHour = b.filter(function (x) { return x > hourAgo; }).length;
    const inDay = b.filter(function (x) { return x > dayAgo; }).length;
    if (inHour >= perHour) return { allowed: false, reason: 'hourly limit ' + perHour, inHour: inHour, inDay: inDay };
    if (inDay >= perDay) return { allowed: false, reason: 'daily limit ' + perDay, inHour: inHour, inDay: inDay };
    b.push(t);
    return { allowed: true, inHour: inHour + 1, inDay: inDay + 1 };
}

function needTarget(target) {
    const t = target || {};
    const id = t.secUid || t.awemeId || t.roomId || t.nickname;
    if (!id) throw new Error('target requires secUid/awemeId/roomId/nickname');
    return id;
}

function planLike(target) {
    const id = needTarget(target);
    const g = rateGate('like', { perHour: 120, perDay: 800 });
    if (!g.allowed) throw new Error('rate limited: ' + g.reason);
    return {
        op: 'like', target: id, steps: [
            { action: 'open', selector: '[data-e2e="video-detail"]' },
            { action: 'click', selector: '[data-e2e="video-like-icon"]' },
            { action: 'wait', ms: 800 }
        ], gate: g
    };
}

function planFollow(target) {
    const id = needTarget(target);
    const g = rateGate('follow', { perHour: 30, perDay: 150 });
    if (!g.allowed) throw new Error('rate limited: ' + g.reason);
    return {
        op: 'follow', target: id, steps: [
            { action: 'open', selector: '[data-e2e="user-profile"]' },
            { action: 'click', selector: '[data-e2e="user-follow-btn"]' },
            { action: 'wait', ms: 1000 }
        ], gate: g
    };
}

function planComment(target, text) {
    const id = needTarget(target);
    const t = String(text || '').trim();
    if (!t) throw new Error('empty comment');
    if (t.length > 200) throw new Error('comment too long');
    const g = rateGate('comment', { perHour: 40, perDay: 200 });
    if (!g.allowed) throw new Error('rate limited: ' + g.reason);
    return {
        op: 'comment', target: id, text: t, steps: [
            { action: 'open', selector: '[data-e2e="comment-list"]' },
            { action: 'type', selector: '[data-e2e="comment-input"]', text: t },
            { action: 'assert', selector: '[data-e2e="comment-input"]', equals: t },
            { action: 'click', selector: '[data-e2e="comment-send"]' }
        ], gate: g
    };
}

/** 本地自动回复：规则匹配（关键词 → 回复），返回命中的第一个规则 */
function autoReply(incoming, rules) {
    const text = String(incoming || '');
    const list = Array.isArray(rules) ? rules : [];
    for (const r of list) {
        if (!r || !r.match) continue;
        if (r.mode === 'regex') {
            try { if (new RegExp(r.match, 'i').test(text)) return { hit: true, rule: r.match, reply: r.reply }; } catch (e) { }
        } else if (text.toLowerCase().indexOf(String(r.match).toLowerCase()) >= 0) {
            return { hit: true, rule: r.match, reply: r.reply };
        }
    }
    return { hit: false, rule: null, reply: null };
}

module.exports = { planLike, planFollow, planComment, autoReply, rateGate, _buckets: buckets };
