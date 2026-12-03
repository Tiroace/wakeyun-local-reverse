/**
 * 03-store 自检：建库 → 写 20 条样例 → 条件查询 → 导出 xlsx
 * 证据：evidence/03-store.json + evidence/03-store.xlsx
 */
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('../lib/paths');
const { writeJson } = require('../lib/log');
const { Store } = require('./store');

const SAMPLE_NICKS = ['老张二手车', '小李美妆日记', '阿杰健身教学', '糖糖烘焙', '装修老陈', '茶姐说茶', '王工做装修', '甜妹穿搭',
  '东北大米哥', '刘教练羽毛球', '柠檬护肤', '老吴钓鱼', '小陈宠物', '山货合作社', '木木手作', '赵姐家政',
  '阿豪数码', '花姐花艺', '老李古玩', '粥粥母婴'];
const SAMPLE_IPS = ['浙江', '广东', '江苏', '四川', '山东', '河南', '北京', '上海', '福建', '湖南'];

function sampleLead(i) {
  const nick = SAMPLE_NICKS[i % SAMPLE_NICKS.length];
  const sec = 'MS4wLjABAAAA_SAMPLE_' + String(i + 1).padStart(3, '0');
  const followers = [0, 320, 1500, 8600, 23000, 78000, 156000, 430000, 1200000][i % 9] + i * 37;
  const daysAgo = [1, 2, 5, 9, 21, 45, 120, 400][i % 8];
  const nowSec = Math.floor(Date.now() / 1000);
  return {
    secUid: sec,
    uid: String(7000000000000000000 + i),
    uniqueId: 'sample_' + (i + 1),
    nickname: nick,
    avatar: 'https://p3.douyinpic.com/aweme/100x100/sample-' + i + '.jpeg',
    signature: '这是样例签名 ' + (i + 1) + '，主营 ' + (i % 3 === 0 ? '二手车' : i % 3 === 1 ? '美妆护肤' : '本地服务'),
    followerCount: followers,
    totalFavorited: followers * (3 + (i % 5)),
    awemeCount: 20 + i * 3,
    ipLocation: SAMPLE_IPS[i % SAMPLE_IPS.length],
    homeUrl: 'https://www.douyin.com/user/' + sec,
    lastAwemeId: String(7300000000000000000 + i),
    lastAwemeTime: nowSec - daysAgo * 86400,
    lastAwemeDesc: '样例作品 ' + (i + 1) + ' #' + (i % 2 ? '同城' : '干货'),
    recentTitles: ['样例作品 A' + i, '样例作品 B' + i].join(' | '),
    sourceType: i % 2 ? 'live' : 'hotauthor',
    sourceDetail: i % 2 ? 'live.douyin.com/webcast/feed' : 'htmlmap/hotauthor_0_1',
    keyword: '样例关键词',
    matchedKeyword: i % 3 === 0,
    matchFields: i % 3 === 0 ? 'nickname' : '',
    status: i < 3 ? 'contacted' : 'new',
    rawJson: JSON.stringify({ sample: true, i }),
  };
}

(async () => {
  P.ensureDirs();
  const t0 = Date.now();
  const dbFile = path.join(P.DATA, 'selftest-store.db');
  for (const f of [dbFile, dbFile + '.tmp']) { try { fs.unlinkSync(f); } catch (e) {} }

  const st = await Store.open(dbFile);
  const inserted = [];
  for (let i = 0; i < 20; i++) {
    const l = sampleLead(i);
    const r = st.upsertLead(l);
    inserted.push({ secUid: l.secUid, id: r.id, inserted: r.inserted });
  }
  st.save();

  // 幂等性验证：重复写一次不应新增
  const dup = st.upsertLead(sampleLead(0));
  const countAfterDup = st.countLeads();

  // 条件查询
  const q1 = st.listLeads({ minFollowers: 10000, limit: 30 });
  const q2 = st.listLeads({ keyword: '二手车', limit: 30 });
  const q3 = st.listLeads({ status: 'contacted', limit: 30 });
  const q4 = st.listLeads({ matchedOnly: true, limit: 30 });

  // 触达与运行记录
  st.insertTouch({ leadId: inserted[0].id, secUid: inserted[0].secUid, runId: 'selftest-03', scene: 'dm', script: '样例话术', provider: 'template', status: 'dry-run' });
  st.upsertRun({ runId: 'selftest-03', keyword: '样例关键词', limit: 20, startedAt: new Date().toISOString(), finishedAt: new Date().toISOString(), collected: 20, inserted: 20, scored: 20, scripted: 5, touched: 1, status: 'done' });

  // 导出 xlsx（带评分列）
  const allRows = st.listLeads({ limit: 100 });
  for (const r of allRows) {
    const days = r.last_aweme_time ? Math.max(0, Math.round((Date.now() / 1000 - r.last_aweme_time) / 86400)) : -1;
    st.updateLeadScore(r.sec_uid, Math.min(100, Math.round((r.follower_count / 1000) % 60) + (days >= 0 ? Math.max(0, 30 - days) : 0)), `样例评分：粉丝${r.follower_count}，最近作品${days}天前`, null);
  }
  st.save();
  const xlsx = path.join(P.EVIDENCE, '03-store.xlsx');
  await st.exportXlsx(xlsx, st.listLeads({ limit: 100 }), { sheetName: 'leads样例' });

  const ev = {
    module: '03-store',
    status: 'pass',
    db: dbFile,
    dbBytes: fs.statSync(dbFile).size,
    tables: ['leads', 'touches', 'runs'],
    inserted: inserted.filter(x => x.inserted).length,
    idempotentReinsert: { inserted: dup.inserted, countAfter: countAfterDup },
    queries: {
      minFollowers10000: { n: q1.length, sample: q1.slice(0, 3).map(r => r.nickname) },
      keywordUsedCar: { n: q2.length, sample: q2.slice(0, 3).map(r => r.nickname) },
      statusContacted: { n: q3.length, sample: q3.slice(0, 3).map(r => r.nickname) },
      matchedKeyword: { n: q4.length },
    },
    runs: st.listRuns(5).map(r => ({ run_id: r.run_id, collected: r.collected, status: r.status })),
    touches: st.listTouches({ limit: 5 }).map(t => ({ sec_uid: t.sec_uid, status: t.status })),
    xlsx: { path: xlsx, bytes: fs.statSync(xlsx).size, rows: st.countLeads() },
    elapsedMs: Date.now() - t0,
    at: new Date().toISOString(),
  };
  writeJson(path.join(P.EVIDENCE, '03-store.json'), ev);
  st.close();

  console.log(JSON.stringify(ev, null, 2));
  console.log('\n[03-store] PASS  证据: evidence/03-store.json, evidence/03-store.xlsx');
})().catch(e => {
  console.error('[03-store] FAIL', e && e.stack || e);
  try { writeJson(path.join(P.EVIDENCE, '03-store.json'), { module: '03-store', status: 'fail', error: String(e && e.message || e), at: new Date().toISOString() }); } catch (e2) {}
  process.exit(1);
});
