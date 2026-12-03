'use strict';

const PM_ERROR_CODE_MAP = {
    'no-self-uid': '发送账号未就绪，请确认已登录',
    'no-identity-token': 'IM token 未就绪：请在账号聚合 Chat 精选停留 1～2 分钟；Chrome 同 Cookie 能发而本软件不能，多为环境风控（勿反复点发信）',
    'token-passive-empty': 'IM token 尚未从 Chat/frontier 下发，请保持 Chat 精选打开并稍候',
    'risk-cooldown': '曾触发安全风险页，已暂停取 token；请只挂 Chat 养号 20 分钟后再试',
    'no-peer-uid': '暂时无法识别对方，请稍后重试',
    'no-uid': '暂时无法识别对方，请稍后重试',
    'no-secuid': '缺少对方账号信息',
    'ws-kick': '发送未成功，请稍后重试',
    'send-kick': '发送未成功，请稍后重试',
    'login-required': '账号已退出登录，请重新登录',
    'sec-not-ready-timeout': '签名材料超时未就绪，请先点开该账号聊天页后再试',
    'silent-no-ticket': '签名材料不足，请先在该账号打开过抖音或私信页后再试',
    'im-sdk-timeout': '发送超时，请稍后重试',
    'send-unverified:placeholder-msg': '接口回执成功但会话只有「新类型消息」占位，请在下方创作者私信手动发 1 条后再批量发',
    'send-unverified:not-in-inbox': '接口已回执成功，收件箱暂时没对上这条话术。请先看是否之前已发过；也可能是列表还没刷新，或预览被收成了别的文字',
    'mutual-follow-only': '对方设置了仅和他互关的人可发消息，暂无法给对方发送消息',
    'duoshan-no-ticket': '多闪 ticket/IM token 未就绪，请在下方创作者私信手动发 1 条后再批量',
    'prior-sent': '发送未成功，请稍后重试',
    'app-identity-verify': '请删除账号后重新添加',
    'rate-limited': '陌生人私信过于频繁，本条未发出',
    'burst-limited': '一口气发太多了 过于频繁了！',
    'daily-cap': '给陌生人发送消息已达到今日上限，本条未发出',
    'create-fetch-failed': '创建会话 请求未发出，此IP网段已被拉黑请删除账号后配置静态IP后再登录此账号',
    'empty-message': '消息内容为空',
    'profile-empty': '对方资料获取失败',
    unknown: '发送未成功，请稍后重试',
};

/** 抖音聊天里这条：操作失败，请使用抖音App发送消息后完成身份验证。是账号要重新添加，不是这个人已经发过。 */
function pmLooksLikeAppIdentityVerify(raw) {
    const s = String(raw || '');
    if (!s) return false;
    return /请使用抖音\s*App\s*发送消息后完成身份验证|发送消息后完成身份验证|app-identity-verify|请删除账号后重新添加/.test(s);
}

/** 陌生人已经收过一条、对方未回复前不能再发。这不是通道故障，不该整段重试。 */
function pmLooksLikePriorSentError(raw) {
    const s = String(raw || '');
    if (!s || pmLooksLikeAppIdentityVerify(s)) return false;
    return /只能发送一?条|只能发一?条|已发送过|已经发送过|已经给对方发|对方还?没有回复|对方未回复|回复或关注你之前|关注你之前/.test(s);
}

/** 当天陌生人私信条数用完。触发一次后这个账号今天不要再记发送成功。 */
function pmLooksLikeDailyStrangerCap(raw) {
    const s = String(raw || '');
    if (!s) return false;
    return /已达到今日上限|达到今日上限|请明天再发送陌生人消息|陌生人发送消息已达/.test(s);
}

/** 抖音自己写出的仅互关拒收。不能靠「会话里没看到话术」来猜。 */
function pmLooksLikeMutualFollowOnly(raw) {
    const s = String(raw || '');
    if (!s) return false;
    return /仅和他互关的人可发消息|仅互关的人可发消息|由于你不在范围内，暂无法给对方发送消息/.test(s);
}

/** 发送回包 check_message 里的短时频控文案。外层 status 仍可能是 0/OK。 */
function pmLooksLikeBurstSendError(raw) {
    const s = String(raw || '');
    if (!s) return false;
    return /一口气发太多/.test(s);
}

/** 平台提示陌生人私信过快。接口回执仍可能是成功，不能据此记已发送。 */
function pmLooksLikeRateLimitError(raw) {
    const s = String(raw || '');
    if (!s) return false;
    return /过于频繁|太频繁|发送频繁|私信频繁|操作频繁|频繁，请稍|发送次数已达|条数已达上限|陌生人私信.*上限|今日.*上限|系统繁忙/.test(s);
}

function pmLooksTechnicalError(s) {
    const t = String(s || '');
    if (!t) return false;
    if (/^(no-|ws-|im-|send-|create-|api-|silent-)[\w\-]+$/i.test(t.trim())) return true;
    if (/abogus|ticketguard|access_key|frontier|protobuf|conv_sign|imapi|websocket|protocolmethod|secready|http=\d+|json:|bin:|tktlen=|uid=/i.test(t)) return true;
    if (/接口直发失败|接口续发失败|协议直发未走通/i.test(t)) return true;
    return false;
}

/** 将接口/协议层错误转为用户可读文案，避免暴露实现细节 */
function pmSanitizeUserFacingError(raw) {
    let s = String(raw || '').trim();
    if (!s) return '发送未成功，请稍后重试';

    s = s.replace(/^接口(?:直发|续发)失败[：:]\s*/gi, '');
    s = s.replace(/^协议直发未走通[：:]\s*/gi, '');
    s = s.replace(/^[（(]/, '').replace(/[）)]$/, '').trim();

    const lower = s.toLowerCase();
    if (PM_ERROR_CODE_MAP[lower]) return PM_ERROR_CODE_MAP[lower];
    if (PM_ERROR_CODE_MAP[s]) return PM_ERROR_CODE_MAP[s];
    if (/create-fetch-failed|创建会话\s*请求未发出/.test(s)) return PM_ERROR_CODE_MAP['create-fetch-failed'];

    if (/no-self-uid|self.?uid/i.test(s)) return PM_ERROR_CODE_MAP['no-self-uid'];
    if (/risk-cooldown/i.test(s)) return PM_ERROR_CODE_MAP['risk-cooldown'];
    if (/token-passive-empty/i.test(s)) return PM_ERROR_CODE_MAP['token-passive-empty'];
    if (/no-identity-token|identity.?token/i.test(s)) return PM_ERROR_CODE_MAP['no-identity-token'];
    if (/sec-not-ready-timeout|签名材料超时/i.test(s)) return PM_ERROR_CODE_MAP['sec-not-ready-timeout'];
    if (/no-peer-uid|no-uid|无对方\s*uid/i.test(s)) return PM_ERROR_CODE_MAP['no-peer-uid'];
    if (/ws-kick|send-kick|"decision"\s*:\s*"KICK"/i.test(s)) return PM_ERROR_CODE_MAP['send-kick'];
    if (/needlogin|login-required|请重新登|账号已[经]?退出|登录已过期|登录失效/i.test(s)) return PM_ERROR_CODE_MAP['login-required'];
    if (/silent-no-ticket|签名材料不足/i.test(s)) return PM_ERROR_CODE_MAP['silent-no-ticket'];
    if (/mutual-follow-only|仅和他互关的人可发消息|仅互关的人可发消息|由于你不在范围内/.test(s) || pmLooksLikeMutualFollowOnly(s)) return PM_ERROR_CODE_MAP['mutual-follow-only'];
    if (/send-unverified:placeholder-msg/i.test(s)) return PM_ERROR_CODE_MAP['send-unverified:placeholder-msg'];
    if (/send-unverified/i.test(s)) return PM_ERROR_CODE_MAP['send-unverified:not-in-inbox'];
    if (/daily-cap|已达到今日上限|请明天再发送陌生人/i.test(s) || pmLooksLikeDailyStrangerCap(s)) return PM_ERROR_CODE_MAP['daily-cap'];
    if (/burst-limited|一口气发太多/.test(s) || pmLooksLikeBurstSendError(s)) return PM_ERROR_CODE_MAP['burst-limited'];
    if (/rate-limited|过于频繁|太频繁/i.test(s) || pmLooksLikeRateLimitError(s)) return PM_ERROR_CODE_MAP['rate-limited'];
    if (/app-identity-verify|发送消息后完成身份验证|请删除账号后重新添加/.test(s) || pmLooksLikeAppIdentityVerify(s)) return PM_ERROR_CODE_MAP['app-identity-verify'];
    if (/prior-sent|之前已发/i.test(s) || pmLooksLikePriorSentError(s)) return PM_ERROR_CODE_MAP['prior-sent'];
    if (/duoshan-no-ticket/i.test(s)) return PM_ERROR_CODE_MAP['duoshan-no-ticket'];
    if (/private|私密账号/i.test(s)) return '对方为私密账号，无法发送';
    if (/专窗未就绪|warmup|no-window/i.test(s)) return '私信窗口未就绪，请稍后重试';
    if (/隐私设置|仅关注|拉黑|拒绝接收|关闭私信|未找到私信|未能自动|面板已开|用户主页信息无效/i.test(s)) return s;

    if (pmLooksTechnicalError(s)) return '发送未成功，请稍后重试';

    if (s.length > 100) return s.slice(0, 100) + '…';
    return s;
}

/** 发送成功日志中的模式标签（不暴露协议实现） */
function pmFormatSendModeTag(result) {
    if (!result) return '全自动';
    if (result.duoshanFallback === 'imapi-chat') return '多闪→chat';
    if (result.duoshanFallback === 'imapi-creator') return '多闪→创作者';
    if (result.duoshanFallback) return '多闪→imapi';
    if (result.sendMode === 'duoshan') return '多闪';
    if (result.silent) return '无痕接口';
    if (result.api) return '接口';
    if (result.network || result.protocol) return '加速';
    return '全自动';
}

module.exports = {
    pmSanitizeUserFacingError,
    pmFormatSendModeTag,
    pmLooksTechnicalError,
    pmLooksLikePriorSentError,
    pmLooksLikeAppIdentityVerify,
    pmLooksLikeRateLimitError,
    pmLooksLikeBurstSendError,
    pmLooksLikeMutualFollowOnly,
    pmLooksLikeDailyStrangerCap,
};
