/**
 * htmlmap sitemap 解析：抖音 SEO 页把数据放在 RSC flight payload 里（__next_f / __pace_f），
 * 且引号被二次转义（\\"entityName\\":）。这里先做转义归一，再抽实体。
 */
'use strict';

function decodeFlight(html) {
  let buf = '';
  const re = /self\.__(?:next_f|pace_f)\.push\(\[1,\s*"((?:[^"\\]|\\.)*)"\]\)/g;
  let m;
  while ((m = re.exec(html))) {
    try { buf += JSON.parse('"' + m[1] + '"'); } catch (e) { buf += m[1]; }
  }
  return buf || html;
}

/** 把 \" / \\" / \n 等一次性拉平，便于用普通正则抽字段 */
function flatten(s) {
  return String(s || '')
    .replace(/\\{1,3}"/g, '"')
    .replace(/\\{1,3}n/g, ' ')
    .replace(/\\{1,3}u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/** 从热门创作者页提取 [{secUid, nickname, userId}] */
function parseHotAuthors(html) {
  const text = flatten(decodeFlight(html));
  const out = new Map();
  const re = /"entityName":"((?:[^"\\]|\\.)*)","linkUrl":"https?:\/\/www\.douyin\.com\/user\/([A-Za-z0-9_\-]+)","entityId":(\d+)/g;
  let m;
  while ((m = re.exec(text))) {
    let name = m[1];
    try { name = JSON.parse('"' + name.replace(/"/g, '\\"') + '"'); } catch (e) {}
    out.set(m[2], { secUid: m[2], nickname: String(name).replace(/\s+/g, ' ').trim(), userId: m[3] });
  }
  if (!out.size) {
    const re2 = /\/user\/(MS4w[A-Za-z0-9_\-]+)/g;
    while ((m = re2.exec(html))) if (!out.has(m[1])) out.set(m[1], { secUid: m[1], nickname: '', userId: '' });
  }
  return Array.from(out.values());
}

/** 该页声明的总量（hotauthor 约 20 万） */
function parseTotal(html) {
  const m = /"statusCode":0,"total":(\d+)/.exec(flatten(decodeFlight(html)));
  return m ? Number(m[1]) : 0;
}

/** 解析 newvideo 等页里的 video 实体（备用） */
function parseVideoEntities(html) {
  const text = flatten(decodeFlight(html));
  const out = new Map();
  const re = /"entityName":"((?:[^"\\]|\\.)*)","linkUrl":"https?:\/\/www\.douyin\.com\/video\/(\d+)"/g;
  let m;
  while ((m = re.exec(text))) out.set(m[2], { name: m[1], videoId: m[2] });
  return Array.from(out.values());
}

module.exports = { parseHotAuthors, parseTotal, parseVideoEntities, decodeFlight, flatten };
