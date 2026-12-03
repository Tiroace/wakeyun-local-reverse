/**
 * 从直播 WebSocket 帧里拆用户资料。
 * 字段号对齐参考项目 webcast User：
 * follow_info=22，pay_grade=23，fans_club=24，public_area_badge_info=78。
 * 直播徽章取荣誉/消费等级，粉丝等级取粉丝团等级。
 */
const zlib = require('zlib');

function readVarint(buf, offset) {
    let n = 0n;
    let shift = 0n;
    let i = offset;
    while (i < buf.length && shift <= 70n) {
        const b = buf[i++];
        n |= BigInt(b & 0x7f) << shift;
        if ((b & 0x80) === 0) return [n, i];
        shift += 7n;
    }
    return null;
}

function decodeFields(buf) {
    const fields = [];
    if (!buf || !buf.length || buf.length > 800000) return fields;
    let i = 0;
    while (i < buf.length) {
        const keyRead = readVarint(buf, i);
        if (!keyRead) break;
        const key = keyRead[0];
        i = keyRead[1];
        const field = Number(key >> 3n);
        const wire = Number(key & 7n);
        if (!field || field > 20000) break;
        if (wire === 0) {
            const val = readVarint(buf, i);
            if (!val) break;
            fields.push({ field, v: val[0] });
            i = val[1];
        } else if (wire === 2) {
            const lenRead = readVarint(buf, i);
            if (!lenRead) break;
            const n = Number(lenRead[0]);
            i = lenRead[1];
            if (!Number.isFinite(n) || n < 0 || i + n > buf.length) break;
            fields.push({ field, buf: buf.subarray(i, i + n) });
            i += n;
        } else if (wire === 1) {
            if (i + 8 > buf.length) break;
            i += 8;
        } else if (wire === 5) {
            if (i + 4 > buf.length) break;
            i += 4;
        } else {
            break;
        }
    }
    return fields;
}

function asInt(v) {
    if (v == null) return 0;
    const n = typeof v === 'bigint' ? Number(v) : Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 1e15) return 0;
    return Math.round(n);
}

function protoText(field) {
    if (!field || !field.buf || !field.buf.length) return '';
    const s = field.buf.toString('utf8');
    if (/[\u0000-\u0008]/.test(s)) return '';
    return s;
}

function countFromText(s) {
    const t = String(s || '').trim().replace(/,/g, '');
    if (!t || t === '0') return 0;
    const wan = t.match(/^(\d+(?:\.\d+)?)\s*万/);
    if (wan) return Math.round(Number(wan[1]) * 10000);
    const n = Number(t.replace(/[^\d.]/g, ''));
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function imageLevel(imageBuf) {
    const content = decodeFields(imageBuf).find((f) => f.field === 8 && f.buf);
    if (!content) return 0;
    const lv = decodeFields(content.buf).find((f) => f.field === 3 && f.v != null);
    return lv ? asInt(lv.v) : 0;
}

function badgeLevels(infoBuf) {
    const levels = [];
    for (const f of decodeFields(infoBuf)) {
        if (f.field !== 1 || !f.buf) continue;
        const value = decodeFields(f.buf).find((x) => x.field === 2 && x.buf);
        const lv = value ? imageLevel(value.buf) : 0;
        if (lv) levels.push(lv);
    }
    return levels;
}

function fansClubLevel(clubBuf) {
    let best = 0;
    for (const f of decodeFields(clubBuf)) {
        if (!f.buf || (f.field !== 1 && f.field !== 2)) continue;
        const dataBuf = f.field === 1
            ? f.buf
            : decodeFields(f.buf).find((x) => x.field === 2 && x.buf)?.buf;
        if (!dataBuf) continue;
        const lv = decodeFields(dataBuf).find((x) => x.field === 2 && x.v != null);
        const n = lv ? asInt(lv.v) : 0;
        if (n > best) best = n;
    }
    return best;
}

function avatarFromUser(fields) {
    for (const no of [9, 10, 11]) {
        const img = fields.find((f) => f.field === no && f.buf);
        if (!img) continue;
        for (const f of decodeFields(img.buf)) {
            if (f.field !== 1 || !f.buf) continue;
            const u = protoText(f).trim();
            if (/^https?:\/\//i.test(u)) return u;
        }
    }
    return '';
}

function profileFromUserFields(fields) {
    const secUid = protoText(fields.find((f) => f.field === 46 && f.buf));
    if (!/^MS4wLj/.test(secUid)) return null;
    const follow = fields.find((f) => f.field === 22 && f.buf);
    const grade = fields.find((f) => f.field === 23 && f.buf);
    const club = fields.find((f) => f.field === 24 && f.buf);
    const badge = fields.find((f) => f.field === 78 && f.buf);
    const genderField = fields.find((f) => f.field === 4 && f.v != null);
    let follower = 0;
    let following = 0;
    if (follow) {
        const sub = decodeFields(follow.buf);
        const fg = sub.find((f) => f.field === 1 && f.v != null);
        const fr = sub.find((f) => f.field === 2 && f.v != null);
        if (fg) following = asInt(fg.v);
        if (fr) follower = asInt(fr.v);
        if (!following) following = countFromText(protoText(sub.find((f) => f.field === 7 && f.buf)));
        if (!follower) follower = countFromText(protoText(sub.find((f) => f.field === 6 && f.buf)));
    }
    let payLevel = 0;
    if (grade) {
        const lv = decodeFields(grade.buf).find((f) => f.field === 6 && f.v != null);
        if (lv) payLevel = asInt(lv.v);
    }
    const fansLevel = club ? fansClubLevel(club.buf) : 0;
    const badgeList = badge ? badgeLevels(badge.buf) : [];
    const honor = [payLevel, ...badgeList].filter((n) => n && n !== fansLevel);
    const medal = honor.length ? Math.max(...honor) : 0;
    const g = genderField ? asInt(genderField.v) : null;
    const uidNum = fields.find((f) => f.field === 1 && f.v != null);
    const uidStr = protoText(fields.find((f) => f.field === 1028 && f.buf));
    return {
        secUid,
        nickname: protoText(fields.find((f) => f.field === 3 && f.buf)),
        displayId: protoText(fields.find((f) => f.field === 38 && f.buf)),
        avatar: avatarFromUser(fields),
        uid: uidStr || (uidNum ? String(uidNum.v) : ''),
        gender: g == null ? '' : (g === 1 ? '男' : (g === 2 ? '女' : '未知')),
        follower,
        following,
        medal,
        fansLevel,
        profileKnown: !!(follow || grade || club || badge || genderField),
    };
}

function profileScore(p) {
    if (!p) return -1;
    return (p.follower ? 4 : 0)
        + (p.following ? 2 : 0)
        + (p.medal ? 4 : 0)
        + (p.fansLevel ? 4 : 0)
        + (p.displayId ? 1 : 0)
        + (p.gender && p.gender !== '未知' ? 1 : 0)
        + (p.profileKnown ? 1 : 0);
}

function remember(out, profile) {
    if (!profile) return;
    const prev = out.get(profile.secUid);
    if (!prev || profileScore(profile) > profileScore(prev)) out.set(profile.secUid, profile);
}

function walk(buf, out, depth, budget) {
    if (!buf || buf.length < 8 || depth > 16 || budget.n > 6000) return;
    budget.n += 1;
    if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
        try { walk(zlib.gunzipSync(buf), out, depth + 1, budget); } catch (e) {}
        return;
    }
    const fields = decodeFields(buf);
    remember(out, profileFromUserFields(fields));
    for (const f of fields) {
        if (f.buf && f.buf.length > 12) walk(f.buf, out, depth + 1, budget);
    }
}

function profilesFromFrame(buffer) {
    const out = new Map();
    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
    if (!buf.length) return out;
    try { walk(buf, out, 0, { n: 0 }); } catch (e) {}
    return out;
}

function findProfile(profiles, secUid) {
    const key = String(secUid || '');
    if (!key || !profiles) return null;
    if (profiles.has(key)) return profiles.get(key);
    let best = null;
    for (const [k, v] of profiles) {
        if (key.startsWith(k) || k.startsWith(key)) {
            if (!best || k.length > best.secUid.length) best = v;
        }
    }
    return best;
}

function textField(fields, fieldNo) {
    return protoText(fields.find((f) => f.field === fieldNo && f.buf));
}

function userAt(fields, fieldNo) {
    const raw = fields.find((f) => f.field === fieldNo && f.buf);
    if (!raw) return null;
    return profileFromUserFields(decodeFields(raw.buf));
}

function eventFromUser(type, user, content, giftName) {
    if (!user || !user.secUid) return null;
    const text = String(content || '').trim();
    if (!text && type === 'chat') return null;
    return {
        type,
        secUid: user.secUid,
        nickname: user.nickname || '',
        content: text,
        userUrl: `https://www.douyin.com/user/${user.secUid}`,
        giftName: giftName || (type === 'gift' ? text : ''),
        follower: user.follower || 0,
        following: user.following || 0,
        medal: user.medal || 0,
        fansLevel: user.fansLevel || 0,
        gender: user.gender || '',
        displayId: user.displayId || '',
        uid: user.uid || '',
        avatar: user.avatar || '',
        profileKnown: !!user.profileKnown,
        source: 'ws',
    };
}

function eventFromMethod(method, payload) {
    const name = String(method || '').replace(/^Webcast/, '');
    const fields = decodeFields(payload);
    if (!fields.length) return null;
    if (name === 'ChatMessage' || name === 'ScreenChatMessage' || name === 'PrivilegeScreenChatMessage' || name === 'AudioChatMessage' || name === 'HotChatMessage') {
        return eventFromUser('chat', userAt(fields, 2), textField(fields, 3));
    }
    if (name === 'EmojiChatMessage') {
        return eventFromUser('chat', userAt(fields, 2), textField(fields, 5) || textField(fields, 3));
    }
    if (name === 'GiftMessage') {
        const gift = fields.find((f) => f.field === 15 && f.buf);
        const giftName = gift ? textField(decodeFields(gift.buf), 16) : '';
        const combo = asInt(fields.find((f) => f.field === 6 && f.v != null)?.v) || 1;
        const label = giftName ? `${giftName}×${combo}` : '';
        return eventFromUser('gift', userAt(fields, 7), label, giftName);
    }
    if (name === 'LikeMessage') {
        const count = asInt(fields.find((f) => f.field === 2 && f.v != null)?.v);
        const total = asInt(fields.find((f) => f.field === 3 && f.v != null)?.v);
        return eventFromUser('like', userAt(fields, 5), `本次${count} 累计${total}`);
    }
    if (name === 'MemberMessage') {
        const action = asInt(fields.find((f) => f.field === 10 && f.v != null)?.v);
        if (action !== 1) return null;
        const user = userAt(fields, 2);
        return eventFromUser('enter', user, user && user.nickname ? `${user.nickname} 来了` : '进入直播间');
    }
    if (name === 'SocialMessage') {
        const action = asInt(fields.find((f) => f.field === 4 && f.v != null)?.v);
        if (action !== 1) return null;
        const user = userAt(fields, 2);
        return eventFromUser('follow', user, '关注了主播');
    }
    return null;
}

function responseMessages(buf) {
    const out = [];
    const fields = decodeFields(buf);
    for (const f of fields) {
        if (f.field !== 1 || !f.buf) continue;
        const msg = decodeFields(f.buf);
        const method = textField(msg, 1);
        const payload = msg.find((x) => x.field === 2 && x.buf);
        if (method && payload) out.push({ method, payload: payload.buf });
    }
    return out;
}

function unzipPayload(buf) {
    if (!buf || buf.length < 2) return buf;
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
        try { return zlib.gunzipSync(buf); } catch (e) { return buf; }
    }
    return buf;
}

function eventsFromFrame(buffer) {
    const events = [];
    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
    if (!buf.length) return events;
    let payload = null;
    for (const f of decodeFields(buf)) {
        if (f.field === 8 && f.buf) payload = f.buf;
    }
    const body = unzipPayload(payload || buf);
    let messages = responseMessages(body);
    if (!messages.length && payload && body !== payload) messages = responseMessages(unzipPayload(body));
    const seen = new Set();
    for (const msg of messages) {
        let ev = null;
        try { ev = eventFromMethod(msg.method, msg.payload); } catch (e) { ev = null; }
        if (!ev) continue;
        const key = `${ev.type}|${ev.secUid}|${ev.content}`;
        if (seen.has(key)) continue;
        seen.add(key);
        events.push(ev);
    }
    return events;
}

function apply(ev, profiles) {
    if (!ev) return ev;
    const p = findProfile(profiles, ev.secUid);
    if (!p) return ev;
    if (p.follower || p.profileKnown) ev.follower = p.follower;
    if (p.following || p.profileKnown) ev.following = p.following;
    if (p.medal || p.profileKnown) ev.medal = p.medal;
    if (p.fansLevel || p.profileKnown) ev.fansLevel = p.fansLevel;
    if (p.gender) ev.gender = p.gender;
    if (p.displayId && !ev.displayId) ev.displayId = p.displayId;
    if (p.uid && !ev.uid) ev.uid = p.uid;
    if (p.avatar && !ev.avatar) ev.avatar = p.avatar;
    if ((!ev.nickname || ev.nickname === '未知') && p.nickname) ev.nickname = p.nickname;
    if (p.profileKnown) ev.profileKnown = true;
    return ev;
}

module.exports = { profilesFromFrame, apply, eventsFromFrame };
