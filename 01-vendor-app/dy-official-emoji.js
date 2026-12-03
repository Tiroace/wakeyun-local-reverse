'use strict';

/** 小表情面板第一屏。网页点击后发出的是普通文字，例如 [微笑]，不是图片包。 */
const DY_OFFICIAL_SMALL_EMOJIS = [
    '[微笑]', '[色]', '[发呆]', '[酷拽]', '[抠鼻]', '[流泪]', '[捂脸]', '[发怒]', '[呲牙]',
    '[尬笑]', '[害羞]', '[调皮]', '[舔屏]', '[看]', '[爱心]', '[比心]', '[赞]', '[鼓掌]',
    '[感谢]', '[抱抱你]', '[玫瑰]', '[尴尬流汗]', '[戳手手]', '[星星眼]', '[杀马特]', '[黄脸干杯]', '[抱紧自己]',
    '[拜拜]', '[热化了]', '[黄脸祈祷]', '[懵]', '[举手]', '[加功德]', '[摊手]', '[无语流汗]', '[续火花吧]',
    '[点火]', '[哭哭]', '[吐舌小狗]', '[送花]', '[爱心手]', '[贴贴]', '[灵机一动]', '[耶]', '[打脸]',
    '[大笑]', '[机智]', '[送心]', '[666]', '[闭嘴]', '[来看我]', '[一起加油]', '[哈欠]', '[震惊]',
];

function pickOfficialSmallEmoji(preferred) {
    const want = String(preferred || '').trim();
    const name = DY_OFFICIAL_SMALL_EMOJIS.includes(want)
        ? want
        : DY_OFFICIAL_SMALL_EMOJIS[Math.floor(Math.random() * DY_OFFICIAL_SMALL_EMOJIS.length)];
    return { name, text: name };
}

/** 有 bigEmoji / officialEmoji 时改成对应协议正文；否则保持原文字。大表情正文由授权组件组包。 */
function shapeProtocolSend(message, opts) {
    const big = opts && opts.bigEmoji;
    if (big) {
        const name = String((typeof big === 'object' && (big.name || big.display_name)) || message || '').trim();
        const contentJson = String((opts && opts.bigEmojiContentJson) || (typeof big === 'object' && big.contentJson) || '');
        if (!contentJson) {
            return { text: name, contentJson: '', msgType: 5, signContent: name, error: 'big-emoji-unresolved' };
        }
        return {
            text: name,
            contentJson,
            msgType: 5,
            signContent: contentJson,
            emoji: { id: name, big: true },
        };
    }
    const raw = opts && opts.officialEmoji;
    if (!raw) {
        const text = String(message || '').trim();
        return { text, contentJson: '', msgType: undefined, signContent: text };
    }
    const hinted = typeof raw === 'string' ? raw : (raw.name || raw.text || message);
    const emoji = pickOfficialSmallEmoji(hinted);
    return {
        text: emoji.name,
        contentJson: '',
        msgType: undefined,
        signContent: emoji.name,
        emoji,
    };
}

module.exports = {
    DY_OFFICIAL_SMALL_EMOJIS,
    pickOfficialSmallEmoji,
    shapeProtocolSend,
};
