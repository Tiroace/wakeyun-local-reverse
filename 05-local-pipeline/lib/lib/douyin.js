/**
 * 抖音站点适配层（纯读接口 + 解析）。
 * 端点是站点自身页面在匿名态下就会调用的读取接口，参数照抄页面实际请求。
 */
'use strict';
const { pageFetch } = require('./browser');

const UA_PLATFORM = {
  browser_name: 'Chrome', browser_version: '158.0.0.0', browser_platform: 'Win32',
  browser_language: 'zh-CN', cookie_enabled: 'true',
  screen_width: '1920', screen_height: '1080', platform: 'PC',
  pc_client_type: '1', version_code: '170400', version_name: '17.4.0',
  update_version_code: '170400',
};

function baseParams(extra) {
  return new URLSearchParams(Object.assign({
    device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
  }, UA_PLATFORM, extra || {}));
}

const URLS = {
  home: 'https://www.douyin.com/',
  livePlaza: 'https://live.douyin.com/',
  creator: 'https://creator.douyin.com/',
  userPage: sec => `https://www.douyin.com/user/${encodeURIComponent(sec)}`,
  hotAuthor: n => `https://www.douyin.com/htmlmap/hotauthor_0_${n}`,
};

/** 直播广场 feed（分页） */
function liveFeedUrl(offset, count) {
  const qs = new URLSearchParams({
    aid: '6383', app_name: 'douyin_web', live_id: '1', device_platform: 'web', language: 'zh-CN',
    enter_from: 'web_live', cookie_enabled: 'true', screen_width: '1920', screen_height: '1080',
    browser_language: 'zh-CN', browser_platform: 'Win32', browser_name: 'Chrome', browser_version: '158.0.0.0',
    web_rid: '', count: String(count || 20), offset: String(offset || 0),
  });
  return 'https://live.douyin.com/webcast/feed/?' + qs.toString();
}

function profileOtherUrl(secUid) {
  return 'https://www.douyin.com/aweme/v1/web/user/profile/other/?' + baseParams({
    publish_video_strategy_type: '2', source: 'channel_pc_web',
    sec_user_id: secUid, personal_center_strategy: '1',
  }).toString();
}

function awemePostUrl(secUid, count) {
  return 'https://www.douyin.com/aweme/v1/web/aweme/post/?' + baseParams({
    sec_user_id: secUid, max_cursor: '0', locate_query: 'false',
    show_live_replay_strategy: '1', need_time_list: '1', time_list_query: '0',
    whale_cut_token: '', cut_version: '1', count: String(count || 6),
    publish_video_strategy_type: '2',
  }).toString();
}

function selfProfileUrl() {
  return 'https://www.douyin.com/aweme/v1/web/user/profile/self/?' + baseParams({
    publish_video_strategy_type: '2', source: 'channel_pc_web',
  }).toString();
}

/** webcast/feed 响应 → 房间列表（含主播资料） */
function parseRooms(json) {
  const rows = [];
  const list = (json && json.data) || [];
  for (const item of list) {
    const r = item && item.data;
    if (!r) continue;
    const o = r.owner || {};
    if (!o.sec_uid) continue;
    rows.push({
      secUid: o.sec_uid,
      nickname: o.nickname || '',
      shortId: o.short_id != null ? String(o.short_id) : '',
      uniqueId: o.unique_id || '',
      signature: o.signature || '',
      avatar: (o.avatar_thumb && o.avatar_thumb.url_list && o.avatar_thumb.url_list[0]) || '',
      followerCount: Number(o.follower_count) || 0,
      totalFavorited: Number(o.total_favorited) || 0,
      awemeCount: Number(o.aweme_count) || 0,
      roomId: r.id_str || '',
      roomTitle: (r.title || '').replace(/\s+/g, ' ').trim(),
      roomUserCount: Number(r.user_count) || 0,
      roomCreateTime: Number(r.create_time) || 0,
      likeCountText: (r.stats && (r.stats.total_user_str || r.stats.like_count_str)) || '',
      raw: { room: { id: r.id_str, title: r.title, user_count: r.user_count } },
    });
  }
  return rows;
}

/** profile/other 响应 → 标准资料 */
function parseProfile(json) {
  const u = json && json.user;
  if (!u) return null;
  const ip = String(u.ip_location || '');
  return {
    secUid: u.sec_uid || '',
    uid: u.uid != null ? String(u.uid) : '',
    uniqueId: u.unique_id || '',
    shortId: u.short_id != null ? String(u.short_id) : '',
    nickname: (u.nickname || '').replace(/\s+/g, ' ').trim(),
    signature: (u.signature || '').replace(/\s+/g, ' ').trim(),
    avatar: (u.avatar_thumb && u.avatar_thumb.url_list && u.avatar_thumb.url_list[0]) || (u.avatar_larger && u.avatar_larger.url_list && u.avatar_larger.url_list[0]) || '',
    followerCount: Number(u.follower_count) || 0,
    followingCount: Number(u.following_count) || 0,
    totalFavorited: Number(u.total_favorited) || 0,
    awemeCount: Number(u.aweme_count) || 0,
    favoritingCount: Number(u.favoriting_count) || 0,
    ipLocation: ip.replace(/^IP属地[:：]\s*/, ''),
    city: u.city || '',
    province: u.province || '',
    district: u.district || '',
    age: Number(u.user_age) || 0,
    isBlueV: !!(u.custom_verify || u.enterprise_verify_reason),
    verifyReason: u.custom_verify || u.enterprise_verify_reason || '',
    isStar: !!u.is_star,
    liveStatus: Number(u.live_status) || 0,
    roomId: (u.room_id_str || (u.room_id != null ? String(u.room_id) : '')) || '',
    raw: json,
  };
}

/** aweme/post 响应 → 作品概要 */
function parseAwemes(json) {
  const list = (json && json.aweme_list) || [];
  return list.filter(Boolean).map(a => ({
    awemeId: a.aweme_id != null ? String(a.aweme_id) : '',
    desc: (a.desc || '').replace(/\s+/g, ' ').trim(),
    createTime: Number(a.create_time) || 0,
    diggCount: Number(a.statistics && a.statistics.digg_count) || 0,
    commentCount: Number(a.statistics && a.statistics.comment_count) || 0,
    shareCount: Number(a.statistics && a.statistics.share_count) || 0,
    playCount: Number(a.statistics && a.statistics.play_count) || 0,
    duration: Number(a.duration) || 0,
    isTop: !!a.is_top,
    shareUrl: (a.share_info && a.share_info.share_url) || '',
  }));
}

/** 读资料 */
async function fetchProfile(page, secUid) {
  const r = await pageFetch(page, profileOtherUrl(secUid));
  if (!r.json) return { ok: false, error: r.error || 'non-json', status: r.status, text: r.text };
  if (r.json.status_code !== 0) return { ok: false, error: 'status_code=' + r.json.status_code, status: r.status };
  const p = parseProfile(r.json);
  return p ? { ok: true, profile: p, status: r.status } : { ok: false, error: 'no-user', status: r.status };
}

/** 读最近作品 */
async function fetchRecentAwemes(page, secUid, count) {
  const r = await pageFetch(page, awemePostUrl(secUid, count));
  if (!r.json) return { ok: false, error: r.error || 'non-json', status: r.status };
  if (r.json.status_code !== 0) return { ok: false, error: 'status_code=' + r.json.status_code, status: r.status };
  const list = parseAwemes(r.json);
  return { ok: true, list, hasMore: !!r.json.has_more, status: r.status };
}

/** 直播广场翻页 */
async function fetchLiveFeed(page, offset, count) {
  const r = await pageFetch(page, liveFeedUrl(offset, count));
  if (!r.json) return { ok: false, error: r.error || 'non-json', status: r.status };
  if (r.json.status_code !== 0) return { ok: false, error: 'status_code=' + r.json.status_code, status: r.status };
  return { ok: true, rooms: parseRooms(r.json), hasMore: !!r.json.has_more, status: r.status };
}

/** 登录态自检：cookie + 自助接口 + 页面特征 */
async function checkLogin(page) {
  const out = { loggedIn: false, signals: {} };
  const cookies = await page.context().cookies().catch(() => []);
  const dz = cookies.filter(c => /douyin\.com$/.test(c.domain) || /\.douyin\.com$/.test(c.domain));
  out.cookieCount = dz.length;
  const keys = new Set(dz.map(c => c.name));
  out.signals.cookieUidTt = keys.has('uid_tt');
  out.signals.cookieSessionid = keys.has('sessionid') || keys.has('sessionid_ss');
  out.signals.cookieSidTt = keys.has('sid_tt');
  out.signals.cookiePassportCsrf = keys.has('passport_csrf_token');

  try {
    const r = await pageFetch(page, selfProfileUrl());
    const u = r.json && r.json.user;
    out.signals.selfProfileStatus = r.json ? r.json.status_code : null;
    if (u && (u.nickname || u.uid)) {
      out.signals.selfNickname = u.nickname || '';
      out.signals.selfUid = u.uid != null ? String(u.uid) : '';
      out.nickname = u.nickname || '';
      out.uid = u.uid != null ? String(u.uid) : '';
      out.followerCount = Number(u.follower_count) || 0;
    }
  } catch (e) { out.signals.selfProfileError = String(e && e.message || e); }

  // 页面特征：登录后才有的头像/我的菜单
  try {
    out.signals.domAvatar = await page.evaluate(() => {
      const sel = ['img[class*="avatar"]', '[data-e2e="user-avatar"]', '[class*="user-avatar"]', 'header img'];
      for (const s of sel) { const el = document.querySelector(s); if (el && (el.src || el.getAttribute('src'))) return true; }
      return false;
    });
    out.signals.domLoginButton = await page.evaluate(() => {
      const t = document.body ? document.body.innerText : '';
      return /登录|扫码登录/.test(t);
    });
  } catch (e) {}

  out.loggedIn = !!(out.signals.selfNickname || (out.signals.cookieSessionid && out.signals.cookieUidTt && out.signals.selfProfileStatus === 0 && out.signals.selfNickname !== ''));
  out.cookieNames = dz.map(c => c.name).slice(0, 30);
  out.checkedAt = new Date().toISOString();
  return out;
}

module.exports = {
  URLS, liveFeedUrl, profileOtherUrl, awemePostUrl, selfProfileUrl,
  parseRooms, parseProfile, parseAwemes,
  fetchProfile, fetchRecentAwemes, fetchLiveFeed, checkLogin,
};
