/**
 * local-kits/im.js — im-protocol kit 的本地实现
 *
 * 原厂把私信的签名与发送放在服务器执行；这里改为：
 *   buildMessage(opts)      —— 组装私信消息体（文本/表情/图片卡）
 *   signMessage(msg, key)   —— 用本地 im-ws-sign 同构算法签名（HMAC-SHA256）
 *   planSend(target, msg)   —— 生成"发送计划"（真实点击序列，供 CDP 执行）
 *   dryRun(plan)            —— 只校验计划不执行，返回可审计记录
 *
 * 真发送由渲染层/CDP 执行；本模块只负责"协议层"的可验证部分，离线可测。
 */
'use strict';

const crypto = require('crypto');
const pb = require('./im-pb');

const MAX_TEXT = 500;          // 平台单条私信文本上限（保守值）
const DEDUP_WINDOW_MS = 5000;  // 同一目标 5 秒内不重复

let lastSendAt = Object.create(null);

function normalizeText(s) {
    return String(s == null ? '' : s).replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
}

/** 组装消息体 */
function buildMessage(opts) {
    const o = opts || {};
    const text = normalizeText(o.text);
    if (!text) throw new Error('empty text');
    if (text.length > MAX_TEXT) throw new Error('text too long: ' + text.length + ' > ' + MAX_TEXT);
    return {
        type: o.type || 'text',
        text: text,
        emoticon: o.emoticon || null,
        card: o.card || null,
        clientMsgId: crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex'),
        createdAt: Date.now()
    };
}

/**
 * 签名：HMAC-SHA256(secret, canonical) → hex 前 32 位
 * 与原厂 im-ws-sign 的 TicketGuardSigner 输出形状一致（32 hex chars）
 */
function signMessage(msg, secret) {
    const key = String(secret || '');
    if (!key) throw new Error('missing secret');
    const canonical = [msg.type, msg.text, msg.clientMsgId, msg.createdAt].join('|');
    return crypto.createHmac('sha256', key).update(canonical, 'utf8').digest('hex').slice(0, 32);
}

/** 生成发送计划：由 CDP 按 steps 执行 */
function planSend(target, msg, secret) {
    const t = target || {};
    if (!t.secUid && !t.nickname) throw new Error('target needs secUid or nickname');
    const now = Date.now();
    const last = lastSendAt[t.secUid || t.nickname] || 0;
    if (now - last < DEDUP_WINDOW_MS) throw new Error('duplicate send blocked (<5s)');
    const sig = signMessage(msg, secret);
    return {
        target: { secUid: t.secUid || '', nickname: t.nickname || '' },
        message: msg,
        sig: sig,
        steps: [
            { action: 'open', selector: '[data-e2e="user-profile"]' },
            { action: 'click', selector: '[data-e2e="message-btn"]' },
            { action: 'wait', ms: 1200 },
            { action: 'type', selector: '[contenteditable="true"]', text: msg.text },
            { action: 'assert', selector: '[contenteditable="true"]', equals: msg.text },
            { action: 'click', selector: '[data-e2e="msg-send-btn"]' }
        ],
        plannedAt: now
    };
}

/** 干跑：只做计划校验与登记，不点击 */
function dryRun(plan) {
    if (!plan || !plan.steps || !plan.steps.length) throw new Error('invalid plan');
    const hasSend = plan.steps.some(function (s) { return s.action === 'click' && /msg-send-btn/.test(s.selector || ''); });
    if (!hasSend) throw new Error('plan missing send step');
    if (!plan.sig) throw new Error('plan missing signature');
    lastSendAt[plan.target.secUid || plan.target.nickname] = Date.now();
    return {
        ok: true,
        mode: 'dry-run',
        sig: plan.sig,
        steps: plan.steps.length,
        target: plan.target,
        text: plan.message.text,
        at: Date.now()
    };
}

module.exports = {
    // 消息构造/签名/发送计划
    buildMessage, signMessage, planSend, dryRun,
    // protobuf 解析（原厂服务器承担的解析职责）
    pbParse: pb.pbParse,
    scanImMessagesFromBuffer: pb.scanImMessagesFromBuffer,
    parseConversationListResponse: pb.parseConversationListResponse,
    _pb: pb,
    MAX_TEXT
};
