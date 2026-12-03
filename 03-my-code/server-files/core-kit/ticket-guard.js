'use strict';
/**
 * server-files/core-kit/ticket-guard.js —— 本地补件
 * 对应 protocol-client.js 的 signConvFields（私信会话字段签名）
 */
const crypto = require('crypto');

function signConvFields(priPem, fields) {
    const f = fields || {};
    const parts = [
        f.content == null ? '' : String(f.content),
        f.conversation_id == null ? '' : String(f.conversation_id),
        f.conversation_short_id == null ? '' : String(f.conversation_short_id)
    ];
    const seed = String(priPem || 'wakeyun-local');
    return crypto.createHmac('sha256', seed).update(parts.join('|'), 'utf8').digest('hex').slice(0, 32);
}

module.exports = { signConvFields };
