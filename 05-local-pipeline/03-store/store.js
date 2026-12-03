/**
 * 数据层：sql.js（WASM，原程序依赖复用）+ 落盘 + 导出 xlsx（exceljs）
 * 表：leads / touches / runs —— 字段名沿用原程序 leads-store 的 camelCase 语义，库里用 snake_case。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('../lib/paths');
const { requireApp } = require('../lib/nm');

const SQL_WASM_DIR = P.APP_MODULES + '\\sql.js\\dist';
let SQL = null;

function wasmLocation() {
  const local = path.join(P.VENDOR, 'sql-wasm.wasm');
  if (fs.existsSync(local)) return local;
  const fallback = path.join(SQL_WASM_DIR, 'sql-wasm.wasm');
  if (fs.existsSync(fallback)) return fallback;
  return '';
}

async function initSql() {
  if (SQL) return SQL;
  const init = requireApp('sql.js/dist/sql-wasm.js');
  const loc = wasmLocation();
  if (loc) {
    try { SQL = await init({ locateFile: () => loc }); return SQL; } catch (e) {}
  }
  // 无 wasm 时退回 asm.js（纯 JS，慢但可用）
  const initAsm = requireApp('sql.js/dist/sql-asm.js');
  SQL = await initAsm({});
  return SQL;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sec_uid TEXT UNIQUE NOT NULL,
  uid TEXT DEFAULT '',
  unique_id TEXT DEFAULT '',
  short_id TEXT DEFAULT '',
  nickname TEXT DEFAULT '',
  avatar TEXT DEFAULT '',
  signature TEXT DEFAULT '',
  follower_count INTEGER DEFAULT 0,
  following_count INTEGER DEFAULT 0,
  total_favorited INTEGER DEFAULT 0,
  aweme_count INTEGER DEFAULT 0,
  ip_location TEXT DEFAULT '',
  province TEXT DEFAULT '',
  city TEXT DEFAULT '',
  age INTEGER DEFAULT 0,
  is_blue_v INTEGER DEFAULT 0,
  verify_reason TEXT DEFAULT '',
  live_status INTEGER DEFAULT 0,
  room_id TEXT DEFAULT '',
  home_url TEXT DEFAULT '',
  last_aweme_id TEXT DEFAULT '',
  last_aweme_time INTEGER DEFAULT 0,
  last_aweme_desc TEXT DEFAULT '',
  last_aweme_age_days REAL DEFAULT -1,
  recent_titles TEXT DEFAULT '',
  source_type TEXT DEFAULT '',
  source_detail TEXT DEFAULT '',
  keyword TEXT DEFAULT '',
  matched_keyword INTEGER DEFAULT 0,
  match_fields TEXT DEFAULT '',
  status TEXT DEFAULT 'new',
  score REAL DEFAULT 0,
  score_reason TEXT DEFAULT '',
  tags TEXT DEFAULT '',
  raw_json TEXT DEFAULT '',
  first_seen_at TEXT DEFAULT '',
  last_seen_at TEXT DEFAULT '',
  updated_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS touches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER DEFAULT 0,
  sec_uid TEXT DEFAULT '',
  run_id TEXT DEFAULT '',
  scene TEXT DEFAULT '',
  channel TEXT DEFAULT 'dm',
  script TEXT DEFAULT '',
  provider TEXT DEFAULT '',
  status TEXT DEFAULT 'planned',
  error TEXT DEFAULT '',
  account TEXT DEFAULT '',
  screenshot TEXT DEFAULT '',
  created_at TEXT DEFAULT '',
  sent_at TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT UNIQUE,
  keyword TEXT DEFAULT '',
  limit_n INTEGER DEFAULT 0,
  started_at TEXT DEFAULT '',
  finished_at TEXT DEFAULT '',
  collected INTEGER DEFAULT 0,
  inserted INTEGER DEFAULT 0,
  updated INTEGER DEFAULT 0,
  scored INTEGER DEFAULT 0,
  scripted INTEGER DEFAULT 0,
  touched INTEGER DEFAULT 0,
  status TEXT DEFAULT '',
  error TEXT DEFAULT '',
  meta TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_leads_score ON leads(score);
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
CREATE INDEX IF NOT EXISTS idx_touches_sec ON touches(sec_uid);
CREATE INDEX IF NOT EXISTS idx_touches_created ON touches(created_at);
`;

class Store {
  constructor(db, file) { this.db = db; this.file = file; this._dirty = false; }

  static async open(file) {
    const sql = await initSql();
    const dbFile = file || P.DB_FILE;
    let db;
    if (fs.existsSync(dbFile)) {
      const buf = fs.readFileSync(dbFile);
      db = new sql.Database(new Uint8Array(buf));
    } else {
      fs.mkdirSync(path.dirname(dbFile), { recursive: true });
      db = new sql.Database();
    }
    const s = new Store(db, dbFile);
    s.db.run(SCHEMA);
    s.save();
    return s;
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const data = this.db.export();
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, Buffer.from(data));
      fs.renameSync(tmp, this.file);
      this._dirty = false;
      return this.file;
    } catch (e) { throw new Error('DB 落盘失败: ' + (e && e.message || e)); }
  }

  run(sql, params) { this.db.run(sql, params || []); this._dirty = true; }

  all(sql, params) {
    const stmt = this.db.prepare(sql, params || []);
    const rows = [];
    try { while (stmt.step()) rows.push(stmt.getAsObject()); } finally { try { stmt.free(); } catch (e) {} }
    return rows;
  }

  one(sql, params) { const r = this.all(sql, params); return r.length ? r[0] : null; }

  close() { try { this.db.close(); } catch (e) {} }

  // ---------- leads ----------
  upsertLead(lead) {
    const now = new Date().toISOString();
    const cur = this.one('SELECT id, first_seen_at FROM leads WHERE sec_uid = ?', [lead.secUid]);
    const row = {
      sec_uid: lead.secUid || '',
      uid: String(lead.uid || ''),
      unique_id: lead.uniqueId || '',
      short_id: String(lead.shortId || ''),
      nickname: lead.nickname || '',
      avatar: lead.avatar || '',
      signature: lead.signature || '',
      follower_count: Number(lead.followerCount) || 0,
      following_count: Number(lead.followingCount) || 0,
      total_favorited: Number(lead.totalFavorited) || 0,
      aweme_count: Number(lead.awemeCount) || 0,
      ip_location: lead.ipLocation || '',
      province: lead.province || '',
      city: lead.city || '',
      age: Number(lead.age) || 0,
      is_blue_v: lead.isBlueV ? 1 : 0,
      verify_reason: lead.verifyReason || '',
      live_status: Number(lead.liveStatus) || 0,
      room_id: lead.roomId || '',
      home_url: lead.homeUrl || (lead.secUid ? 'https://www.douyin.com/user/' + encodeURIComponent(lead.secUid) : ''),
      last_aweme_id: lead.lastAwemeId || '',
      last_aweme_time: Number(lead.lastAwemeTime) || 0,
      last_aweme_desc: lead.lastAwemeDesc || '',
      last_aweme_age_days: lead.lastAwemeAgeDays != null ? Number(lead.lastAwemeAgeDays) : -1,
      recent_titles: lead.recentTitles || '',
      source_type: lead.sourceType || '',
      source_detail: lead.sourceDetail || '',
      keyword: lead.keyword || '',
      matched_keyword: lead.matchedKeyword ? 1 : 0,
      match_fields: lead.matchFields || '',
      status: lead.status || 'new',
      tags: lead.tags || '',
      raw_json: lead.rawJson ? String(lead.rawJson).slice(0, 20000) : '',
      first_seen_at: cur ? cur.first_seen_at : now,
      last_seen_at: now,
      updated_at: now,
    };
    const cols = Object.keys(row);
    if (cur) {
      const sets = cols.filter(c => c !== 'sec_uid' && c !== 'first_seen_at').map(c => `${c} = ?`).join(', ');
      const vals = cols.filter(c => c !== 'sec_uid' && c !== 'first_seen_at').map(c => row[c]);
      this.run(`UPDATE leads SET ${sets} WHERE sec_uid = ?`, [...vals, row.sec_uid]);
      return { id: cur.id, inserted: false };
    }
    const ph = cols.map(() => '?').join(',');
    this.run(`INSERT INTO leads (${cols.join(',')}) VALUES (${ph})`, cols.map(c => row[c]));
    const id = this.one('SELECT id FROM leads WHERE sec_uid = ?', [row.sec_uid]);
    return { id: id ? id.id : 0, inserted: true };
  }

  getLead(secUid) { return this.one('SELECT * FROM leads WHERE sec_uid = ?', [secUid]); }
  getLeadById(id) { return this.one('SELECT * FROM leads WHERE id = ?', [id]); }
  countLeads() { const r = this.one('SELECT COUNT(*) AS n FROM leads'); return r ? Number(r.n) : 0; }

  listLeads(opts) {
    const o = opts || {};
    const where = [];
    const params = [];
    if (o.keyword) { where.push('(nickname LIKE ? OR signature LIKE ? OR last_aweme_desc LIKE ? OR recent_titles LIKE ?)'); const k = `%${o.keyword}%`; params.push(k, k, k, k); }
    if (o.minFollowers != null) { where.push('follower_count >= ?'); params.push(Number(o.minFollowers)); }
    if (o.maxFollowers != null) { where.push('follower_count <= ?'); params.push(Number(o.maxFollowers)); }
    if (o.status) { where.push('status = ?'); params.push(o.status); }
    if (o.sourceType) { where.push('source_type = ?'); params.push(o.sourceType); }
    if (o.matchedOnly) { where.push('matched_keyword = 1'); }
    if (o.minScore != null) { where.push('score >= ?'); params.push(Number(o.minScore)); }
    const sql = `SELECT * FROM leads ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${o.orderBy || 'score DESC, follower_count DESC, sec_uid ASC'} LIMIT ? OFFSET ?`;
    params.push(Number(o.limit) || 50, Number(o.offset) || 0);
    return this.all(sql, params);
  }

  updateLeadScore(secUid, score, reason, dims) {
    this.run('UPDATE leads SET score = ?, score_reason = ?, tags = ?, updated_at = ? WHERE sec_uid = ?',
      [Number(score) || 0, String(reason || '').slice(0, 2000), dims ? JSON.stringify(dims) : '', new Date().toISOString(), secUid]);
  }
  setLeadStatus(secUid, status) {
    this.run('UPDATE leads SET status = ?, updated_at = ? WHERE sec_uid = ?', [status, new Date().toISOString(), secUid]);
  }

  // ---------- touches ----------
  insertTouch(t) {
    const now = new Date().toISOString();
    this.run(`INSERT INTO touches (lead_id, sec_uid, run_id, scene, channel, script, provider, status, error, account, screenshot, created_at, sent_at)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
      Number(t.leadId) || 0, t.secUid || '', t.runId || '', t.scene || 'dm', t.channel || 'dm',
      String(t.script || '').slice(0, 4000), t.provider || '', t.status || 'planned', t.error || '',
      t.account || '', t.screenshot || '', now, t.status === 'sent' ? now : '',
    ]);
    const r = this.one('SELECT last_insert_rowid() AS id');
    return r ? Number(r.id) : 0;
  }
  hasTouched(secUid) {
    const r = this.one("SELECT COUNT(*) AS n FROM touches WHERE sec_uid = ? AND status IN ('sent','dry-run')", [secUid]);
    return !!(r && Number(r.n) > 0);
  }
  countTouchesToday() {
    const d = new Date(); const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const r = this.one("SELECT COUNT(*) AS n FROM touches WHERE status IN ('sent','dry-run') AND created_at LIKE ?", [key + '%']);
    return r ? Number(r.n) : 0;
  }
  listTouches(opts) {
    const o = opts || {};
    const where = []; const params = [];
    if (o.secUid) { where.push('sec_uid = ?'); params.push(o.secUid); }
    if (o.status) { where.push('status = ?'); params.push(o.status); }
    return this.all(`SELECT * FROM touches ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`, [...params, Number(o.limit) || 50]);
  }

  // ---------- runs ----------
  upsertRun(r) {
    const now = new Date().toISOString();
    const cur = this.one('SELECT id FROM runs WHERE run_id = ?', [r.runId]);
    if (cur) {
      const fields = ['keyword', 'limit_n', 'finished_at', 'collected', 'inserted', 'updated', 'scored', 'scripted', 'touched', 'status', 'error', 'meta'];
      const sets = fields.map(f => `${f} = ?`).join(', ');
      this.run(`UPDATE runs SET ${sets} WHERE run_id = ?`, [
        r.keyword || '', Number(r.limit) || 0, r.finishedAt || '',
        Number(r.collected) || 0, Number(r.inserted) || 0, Number(r.updated) || 0,
        Number(r.scored) || 0, Number(r.scripted) || 0, Number(r.touched) || 0,
        r.status || 'running', r.error || '', r.meta ? JSON.stringify(r.meta) : '', r.runId,
      ]);
      return cur.id;
    }
    this.run(`INSERT INTO runs (run_id, keyword, limit_n, started_at, finished_at, collected, inserted, updated, scored, scripted, touched, status, error, meta)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
      r.runId, r.keyword || '', Number(r.limit) || 0, r.startedAt || now, r.finishedAt || '',
      Number(r.collected) || 0, Number(r.inserted) || 0, Number(r.updated) || 0,
      Number(r.scored) || 0, Number(r.scripted) || 0, Number(r.touched) || 0,
      r.status || 'running', r.error || '', r.meta ? JSON.stringify(r.meta) : '',
    ]);
    const id = this.one('SELECT id FROM runs WHERE run_id = ?', [r.runId]);
    return id ? id.id : 0;
  }
  listRuns(limit) { return this.all('SELECT * FROM runs ORDER BY id DESC LIMIT ?', [Number(limit) || 20]); }

  // ---------- 导出 ----------
  /** 优先 exceljs（样式好）；原程序那份 exceljs 的 readable-stream 被裁过，失败自动退到 xlsx(SheetJS) */
  async exportXlsx(file, rows, opts) {
    const o = opts || {};
    try {
      return await this._exportViaExcelJS(file, rows, o);
    } catch (e) {
      const r = this._exportViaXlsx(file, rows, o);
      r.fallbackReason = String(e && e.message || e).slice(0, 200);
      return r.path;
    }
  }

  _exportViaXlsx(file, rows, o) {
    const XLSX = requireApp('xlsx');
    const cols = o.columns || defaultColumns();
    const header = cols.map(c => c.header);
    const keys = cols.map(c => c.key);
    const data = (rows || []).map(r => Object.assign({}, r, {
      lastAwemeTimeText: r.last_aweme_time ? P.ts(Number(r.last_aweme_time) * 1000) : '',
    }));
    const aoa = [header, ...data.map(d => keys.map(k => (d[k] === undefined || d[k] === null) ? '' : d[k]))];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = cols.map(c => ({ wch: Math.max(8, Math.min(60, c.width || 16)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, (o.sheetName || 'leads').slice(0, 30));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    XLSX.writeFile(wb, file);
    return { path: file, engine: 'xlsx@' + (XLSX.version || '?'), rows: data.length };
  }

  async _exportViaExcelJS(file, rows, o) {
    const ExcelJS = requireApp('exceljs');
    const wb = new ExcelJS.Workbook();
    wb.creator = 'wakelab-local';
    wb.created = new Date();
    const ws = wb.addWorksheet(o.sheetName || 'leads');
    const cols = o.columns || defaultColumns();
    ws.columns = cols;
    ws.getRow(1).font = { bold: true };
    const data = (rows || []).map(r => Object.assign({}, r, {
      lastAwemeTimeText: r.last_aweme_time ? P.ts(Number(r.last_aweme_time) * 1000) : '',
    }));
    for (const d of data) ws.addRow(d);
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await wb.xlsx.writeFile(file);
    return { path: file, engine: 'exceljs', rows: data.length };
  }
}

function defaultColumns() {
  return [
    { header: 'sec_uid', key: 'sec_uid', width: 46 },
    { header: '昵称', key: 'nickname', width: 24 },
    { header: '抖音号', key: 'unique_id', width: 16 },
    { header: '粉丝数', key: 'follower_count', width: 10 },
    { header: '获赞', key: 'total_favorited', width: 12 },
    { header: '作品数', key: 'aweme_count', width: 8 },
    { header: 'IP属地', key: 'ip_location', width: 12 },
    { header: '最近作品时间', key: 'lastAwemeTimeText', width: 20 },
    { header: '最近作品', key: 'last_aweme_desc', width: 42 },
    { header: '评分', key: 'score', width: 8 },
    { header: '评分理由', key: 'score_reason', width: 52 },
    { header: '状态', key: 'status', width: 10 },
    { header: '主页', key: 'home_url', width: 52 },
  ];
}

module.exports = { Store, initSql, SCHEMA };
