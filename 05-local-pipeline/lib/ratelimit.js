/**
 * 限速器：随机间隔 + 每小时/每天配额 + 失败退避，状态落盘可跨进程续用。
 */
'use strict';
const P = require('./paths');
const { readJson, writeJson } = require('./log');

const sleep = ms => new Promise(r => setTimeout(r, ms));

function todayKey(d) { const x = d || new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; }
function hourKey(d) { return todayKey(d) + 'T' + String((d || new Date()).getHours()).padStart(2, '0'); }

class Limiter {
  constructor(opts) {
    const o = opts || {};
    this.name = o.name || 'default';
    this.minDelay = o.minDelay != null ? o.minDelay : 1200;
    this.maxDelay = o.maxDelay != null ? o.maxDelay : 2800;
    this.maxPerHour = o.maxPerHour != null ? o.maxPerHour : 60;
    this.maxPerDay = o.maxPerDay != null ? o.maxPerDay : 400;
    this.file = o.file || P.RATE_FILE;
    this.state = readJson(this.file, {});
    if (!this.state[this.name]) this.state[this.name] = { day: {}, hour: {}, total: 0, backoff: 0 };
  }
  _save() { try { writeJson(this.file, this.state); } catch (e) {} }
  _counters() {
    const s = this.state[this.name];
    const dk = todayKey(), hk = hourKey();
    s.day[dk] = s.day[dk] || 0;
    s.hour[hk] = s.hour[hk] || 0;
    return { s, dk, hk };
  }
  can() {
    const { s, dk, hk } = this._counters();
    if (s.day[dk] >= this.maxPerDay) return { ok: false, reason: `已达每日上限 ${this.maxPerDay}` };
    if (s.hour[hk] >= this.maxPerHour) return { ok: false, reason: `已达每小时上限 ${this.maxPerHour}` };
    return { ok: true, day: s.day[dk], hour: s.hour[hk] };
  }
  /** 取一个随机延时（毫秒）；确定性可选 seed */
  nextDelay(seedRand) {
    const r = seedRand != null ? seedRand : Math.random();
    const base = this.minDelay + (this.maxDelay - this.minDelay) * r;
    const bo = this.state[this.name].backoff || 0;
    return Math.round(base + bo);
  }
  async wait() {
    const d = this.nextDelay();
    if (d > 0) await sleep(d);
    return d;
  }
  hit(n) {
    const { s, dk, hk } = this._counters();
    const k = n == null ? 1 : n;
    s.day[dk] += k; s.hour[hk] += k; s.total += k;
    this._save();
    return { day: s.day[dk], hour: s.hour[hk], total: s.total };
  }
  /** 失败退避：指数增长，成功时清零 */
  backoff(attempt) {
    const s = this.state[this.name];
    s.backoff = Math.min(30000, Math.round(800 * Math.pow(2, Math.max(0, attempt || 1))));
    this._save();
    return s.backoff;
  }
  resetBackoff() { const s = this.state[this.name]; s.backoff = 0; this._save(); }
  snapshot() { const { s, dk, hk } = this._counters(); return { name: this.name, today: s.day[dk], thisHour: s.hour[hk], total: s.total, maxPerHour: this.maxPerHour, maxPerDay: this.maxPerDay, backoffMs: s.backoff || 0 }; }
}

/** 失败重试包装 */
async function retry(fn, opts) {
  const o = opts || {};
  const n = o.times != null ? o.times : 3;
  const onError = o.onError;
  let last;
  for (let i = 1; i <= n; i++) {
    try { return await fn(i); } catch (e) {
      last = e;
      if (onError) { try { onError(e, i); } catch (e2) {} }
      if (i < n) await sleep(o.baseDelay != null ? o.baseDelay * i : 700 * i);
    }
  }
  throw last;
}

module.exports = { Limiter, retry, sleep, todayKey, hourKey };
