/**
 * 用户留痕模块：独立预添加库 / 监控分组 / 留痕池 / 留痕历史（与评论区获客隔离）
 */
(function initUserTraceStores() {
    'use strict';

    const UT_PRE_ADD_WORKS_KEY = 'wk_ut_pre_add_works';
    const UT_MONITOR_GROUPS_KEY = 'wk_ut_monitor_groups';
    const UT_TRACE_POOL_KEY = 'wk_ut_trace_pool';
    const UT_TRACE_HISTORY_KEY = 'wk_ut_trace_history';
    const UT_TEMPLATES_KEY = 'wk_ut_trace_templates';
    const UT_AI_TEMPLATES_KEY = 'wk_ut_ai_trace_templates';
    const UT_TRACE_HISTORY_MAX = 8000;

    const utPreAddWorksStore = new Map();
    let utLastFilteredWorks = [];
    let _utPreAddSaveTimer = null;
    let _utPreAddSaveCounter = 0;
    let _utMonitorGroupsDataCache = null;
    let _utTraceHistoryCache = null;

    window._utAuthorPostState = {
        running: false,
        stopped: false,
        profileUrl: '',
        authorLabel: '作者主页',
        collected: 0,
        queueIndex: 0,
        queueTotal: 0,
        okCount: 0,
        failCount: 0,
        inFlight: 0,
        concurrency: 1,
    };

    let _utAuthorPostFastInflight = 0;
    let _utAuthorPostProtocolInflight = 0;
    let utPreAddViewKw = null;
    let utPreAddPageIndex = 0;
    let utPreAddPageSize = 20;
    const UT_AUTHOR_CONCURRENCY_MAX = 10;
    const UT_AUTHOR_FAST_MAX_ATTEMPTS = 3;

    let utTracePool = [];
    let utTraceEditAccountId = '';
    let utHistoryPageIndex = 0;
    const utHistoryPageSize = 20;
    let utMonitorWorksPageIndex = 0;
    let utMonitorWorksPageSize = 20;
    let utLinkWorksPageIndex = 0;
    let utLinkWorksPageSize = 20;
    let utMonitorSelectedIds = new Set();
    let _utWorkQueue = null;

    window.utTracePool = utTracePool;
    window.utHistoryPageIndex = utHistoryPageIndex;
    window.utHistoryPageSize = utHistoryPageSize;
    window.utMonitorWorksPageIndex = utMonitorWorksPageIndex;
    window.utMonitorWorksPageSize = utMonitorWorksPageSize;
    window.utLinkWorksPageIndex = utLinkWorksPageIndex;
    window.utLinkWorksPageSize = utLinkWorksPageSize;
    window.utMonitorSelectedIds = utMonitorSelectedIds;
    window.utTraceEditAccountId = utTraceEditAccountId;

    const UT_ACC_SEND_DEFAULTS = {
        dailyLimit: 40, hourlyLimit: 15, minInterval: 3, maxInterval: 5,
        minWait: 3, maxWait: 6,
        sendImage: false, skipCommented: true,
        likeCollectOnly: false,
        likeChance: 50, collectChance: 50, followChance: 50,
    };

    function utClampSendLimit(v, def, min) {
        const n = parseInt(v, 10);
        return Math.max(min, Number.isFinite(n) ? n : def);
    }

    function utClampPct(v, def = 0) {
        const n = parseInt(v, 10);
        if (!Number.isFinite(n)) return def;
        return Math.min(100, Math.max(0, n));
    }

    function normalizeUtTracePoolRow(row) {
        const r = row && typeof row === 'object' ? row : {};
        return {
            accountId: r.accountId || '',
            enabled: r.enabled !== false,
            dailyLimit: utClampSendLimit(r.dailyLimit, UT_ACC_SEND_DEFAULTS.dailyLimit, 1),
            hourlyLimit: utClampSendLimit(r.hourlyLimit, UT_ACC_SEND_DEFAULTS.hourlyLimit, 1),
            minInterval: utClampSendLimit(r.minInterval, UT_ACC_SEND_DEFAULTS.minInterval, 0),
            maxInterval: utClampSendLimit(r.maxInterval, UT_ACC_SEND_DEFAULTS.maxInterval, 0),
            minWait: utClampSendLimit(r.minWait, UT_ACC_SEND_DEFAULTS.minWait, 1),
            maxWait: utClampSendLimit(r.maxWait, UT_ACC_SEND_DEFAULTS.maxWait, 1),
            sendImage: !!r.sendImage,
            skipCommented: r.skipCommented !== false,
            likeCollectOnly: !!r.likeCollectOnly,
            likeChance: utClampPct(r.likeChance, UT_ACC_SEND_DEFAULTS.likeChance),
            collectChance: utClampPct(r.collectChance, UT_ACC_SEND_DEFAULTS.collectChance),
            followChance: utClampPct(r.followChance, UT_ACC_SEND_DEFAULTS.followChance),
        };
    }

    function getUtTracePoolRow(accountId) {
        const id = String(accountId || '');
        if (!id) return null;
        return utTracePool.find(r => r.accountId === id) || null;
    }

    function getUtAccSendCfg(accountId) {
        const row = getUtTracePoolRow(accountId);
        return row ? normalizeUtTracePoolRow(row) : { ...UT_ACC_SEND_DEFAULTS };
    }
    window.getUtAccSendCfg = getUtAccSendCfg;

    function utTraceNeedsCommentTemplates() {
        return utTracePool.some(r => r.enabled !== false && r.accountId && !getUtAccSendCfg(r.accountId).likeCollectOnly);
    }
    window.utTraceNeedsCommentTemplates = utTraceNeedsCommentTemplates;

    function utAccCfgSummary(row) {
        const r = normalizeUtTracePoolRow(row);
        const parts = [`${r.minInterval}-${r.maxInterval}分`, `日${r.dailyLimit}/时${r.hourlyLimit}`];
        if (r.likeChance > 0) parts.push(`赞${r.likeChance}%`);
        if (r.collectChance > 0) parts.push(`藏${r.collectChance}%`);
        if (r.followChance > 0) parts.push(`关${r.followChance}%`);
        if (r.likeCollectOnly) parts.push('仅赞藏');
        if (r.sendImage) parts.push('附图');
        if (r.skipCommented) parts.push('跳过已留');
        return parts.join(' · ');
    }

    const UT_RL_KEY = 'ut_trace_rate_limits_v1';
    function utRl_loadStore() {
        try { return JSON.parse(localStorage.getItem(UT_RL_KEY) || '{}'); } catch (e) { return {}; }
    }
    function utRl_saveStore(store) {
        try { localStorage.setItem(UT_RL_KEY, JSON.stringify(store || {})); } catch (e) {}
    }
    function utRl_getState(accountId) {
        const id = String(accountId || '');
        if (!id) return { dailyCount: 0, hourlyCount: 0, dailyDate: '', hourlyLimitHitAt: null };
        const store = utRl_loadStore();
        if (!store[id]) store[id] = { dailyCount: 0, hourlyCount: 0, dailyDate: '', hourlyLimitHitAt: null };
        return store[id];
    }
    function utRl_persistState(accountId, state) {
        const id = String(accountId || '');
        if (!id) return;
        const store = utRl_loadStore();
        store[id] = state;
        utRl_saveStore(store);
    }
    function utRl_check(accountId) {
        const id = String(accountId || '');
        const cfg = getUtAccSendCfg(id);
        const state = utRl_getState(id);
        const today = new Date().toDateString();
        let dirty = false;
        if (state.dailyDate !== today) {
            state.dailyCount = 0;
            state.hourlyCount = 0;
            state.hourlyLimitHitAt = null;
            state.dailyDate = today;
            dirty = true;
        }
        if (state.hourlyLimitHitAt != null && Date.now() - state.hourlyLimitHitAt >= 3600000) {
            state.hourlyCount = 0;
            state.hourlyLimitHitAt = null;
            dirty = true;
        }
        if (dirty) utRl_persistState(id, state);
        if (state.dailyCount >= cfg.dailyLimit) {
            return { ok: false, reason: 'daily', dailyCount: state.dailyCount, dLimit: cfg.dailyLimit };
        }
        if (state.hourlyCount >= cfg.hourlyLimit) {
            if (state.hourlyLimitHitAt == null) {
                state.hourlyLimitHitAt = Date.now();
                utRl_persistState(id, state);
            }
            const waitMs = Math.max(0, state.hourlyLimitHitAt + 3600000 - Date.now());
            return { ok: false, reason: 'hourly', hourlyCount: state.hourlyCount, hLimit: cfg.hourlyLimit, waitMs };
        }
        return { ok: true };
    }
    function utRl_record(accountId) {
        const id = String(accountId || '');
        if (!id) return;
        const state = utRl_getState(id);
        const today = new Date().toDateString();
        if (state.dailyDate !== today) {
            state.dailyCount = 0;
            state.hourlyCount = 0;
            state.hourlyLimitHitAt = null;
            state.dailyDate = today;
        }
        state.dailyCount++;
        state.hourlyCount++;
        const hLimit = getUtAccSendCfg(id).hourlyLimit;
        if (state.hourlyCount >= hLimit && state.hourlyLimitHitAt == null) {
            state.hourlyLimitHitAt = Date.now();
        }
        utRl_persistState(id, state);
    }
    window.utRl_check = utRl_check;
    window.utRl_record = utRl_record;

    function utTraceSelectForEdit(accountId, opts = {}) {
        utTraceEditAccountId = String(accountId || '');
        window.utTraceEditAccountId = utTraceEditAccountId;
        if (!opts.skipListRender) renderUtTraceAccList();
    }
    window.utTraceSelectForEdit = utTraceSelectForEdit;

    function loadUtTraceCfgModalFromAccount(accountId) {
        const row = accountId ? getUtTracePoolRow(accountId) : null;
        if (!row) return;
        const cfg = normalizeUtTracePoolRow(row);
        const setVal = (elId, val) => { const el = utGi(elId); if (el) el.value = String(val); };
        const setChk = (elId, val) => { const el = utGi(elId); if (el) el.checked = !!val; };
        setVal('utAccDailyLimit', cfg.dailyLimit);
        setVal('utAccHourlyLimit', cfg.hourlyLimit);
        setVal('utAccMinInterval', cfg.minInterval);
        setVal('utAccMaxInterval', cfg.maxInterval);
        setVal('utAccMinWait', cfg.minWait);
        setVal('utAccMaxWait', cfg.maxWait);
        setVal('utAccLikeChance', cfg.likeChance);
        setVal('utAccCollectChance', cfg.collectChance);
        setVal('utAccFollowChance', cfg.followChance);
        setChk('utAccSendImage', cfg.sendImage);
        setChk('utAccSkipCommented', cfg.skipCommented);
        setChk('utAccLikeCollectOnly', cfg.likeCollectOnly);
        updateUtTraceCfgModePanels();
        updateUtTraceImageFolderPanelVisibility();
    }

    function utOpenTraceCfgModal(accountId) {
        const id = String(accountId || '');
        if (!id) { alert('请先选择账号'); return; }
        const acc = getDmHubAccount(id);
        if (!acc) return;
        const overlay = utGi('utTraceCfgModalOverlay');
        if (overlay?.classList.contains('open') && utTraceEditAccountId && utTraceEditAccountId !== id) {
            saveUtPerAccConfigFromDom({ skipListRender: true });
        }
        utTraceSelectForEdit(id, { skipListRender: true });
        loadUtTraceCfgModalFromAccount(id);
        const titleEl = utGi('utTraceCfgModalTitle');
        const hintEl = utGi('utTraceCfgAccountHint');
        if (titleEl) titleEl.textContent = '发送配置';
        if (hintEl) hintEl.textContent = `当前账号：${acc.name}`;
        overlay?.classList.add('open');
        renderUtTraceAccList();
    }
    window.utOpenTraceCfgModal = utOpenTraceCfgModal;

    function utCloseTraceCfgModal() {
        saveUtPerAccConfigFromDom();
        utGi('utTraceCfgModalOverlay')?.classList.remove('open');
        renderUtTraceAccList();
    }
    window.utCloseTraceCfgModal = utCloseTraceCfgModal;

    function utTraceOpenAccConfig(accountId) {
        utOpenTraceCfgModal(accountId);
    }
    window.utTraceOpenAccConfig = utTraceOpenAccConfig;

    function saveUtPerAccConfigFromDom(opts = {}) {
        const id = utTraceEditAccountId;
        if (!id) return;
        const row = getUtTracePoolRow(id);
        if (!row) return;
        row.dailyLimit = utClampSendLimit(utGi('utAccDailyLimit')?.value, UT_ACC_SEND_DEFAULTS.dailyLimit, 1);
        row.hourlyLimit = utClampSendLimit(utGi('utAccHourlyLimit')?.value, UT_ACC_SEND_DEFAULTS.hourlyLimit, 1);
        row.minInterval = utClampSendLimit(utGi('utAccMinInterval')?.value, UT_ACC_SEND_DEFAULTS.minInterval, 0);
        row.maxInterval = utClampSendLimit(utGi('utAccMaxInterval')?.value, UT_ACC_SEND_DEFAULTS.maxInterval, 0);
        row.minWait = utClampSendLimit(utGi('utAccMinWait')?.value, UT_ACC_SEND_DEFAULTS.minWait, 1);
        row.maxWait = utClampSendLimit(utGi('utAccMaxWait')?.value, UT_ACC_SEND_DEFAULTS.maxWait, 1);
        row.likeChance = utClampPct(utGi('utAccLikeChance')?.value, UT_ACC_SEND_DEFAULTS.likeChance);
        row.collectChance = utClampPct(utGi('utAccCollectChance')?.value, UT_ACC_SEND_DEFAULTS.collectChance);
        row.followChance = utClampPct(utGi('utAccFollowChance')?.value, UT_ACC_SEND_DEFAULTS.followChance);
        row.sendImage = !!utGi('utAccSendImage')?.checked;
        row.skipCommented = !!utGi('utAccSkipCommented')?.checked;
        row.likeCollectOnly = !!utGi('utAccLikeCollectOnly')?.checked;
        saveUtTracePool();
        updateUtTraceImageFolderPanelVisibility();
        if (!opts.skipListRender) renderUtTraceAccList();
    }

    function updateUtTraceImageFolderPanelVisibility() {
        const panel = utGi('utImageFolderPanel');
        if (!panel) return;
        const curSend = !!utGi('utAccSendImage')?.checked;
        panel.style.display = curSend ? '' : 'none';
        if (curSend) {
            try { if (typeof window.utRefreshImageFolderHint === 'function') window.utRefreshImageFolderHint(); } catch (e) {}
        }
    }
    window.updateUtTraceImageFolderPanelVisibility = updateUtTraceImageFolderPanelVisibility;

    function updateUtTraceCfgModePanels() {
        const onlyLc = !!utGi('utAccLikeCollectOnly')?.checked;
        const commentBlock = utGi('utTraceCommentOptsBlock');
        if (commentBlock) commentBlock.style.display = onlyLc ? 'none' : '';
        const waitLabel = utGi('utAccWaitLabel');
        if (waitLabel) waitLabel.textContent = onlyLc ? '互动前等待（秒，随机）' : '发评前等待（秒，随机）';
    }
    window.updateUtTraceCfgModePanels = updateUtTraceCfgModePanels;

    function utGi(id) { return document.getElementById(id); }

    function setUtBatchProgress(text, current, total) {
        const wrap = utGi('utBatchProgress');
        const textEl = utGi('utBatchProgressText');
        const countEl = utGi('utBatchProgressCount');
        const fillEl = utGi('utBatchProgressFill');
        const pctEl = utGi('utBatchProgressPct');
        if (!wrap) return;
        if (!text) {
            wrap.style.display = 'none';
            return;
        }
        wrap.style.display = '';
        if (textEl) textEl.textContent = text;
        const t = Math.max(1, Number(total) || 1);
        const c = Math.max(0, Number(current) || 0);
        const pct = Math.min(100, (c / t) * 100);
        if (countEl) countEl.textContent = `${c} / ${t}`;
        if (fillEl) fillEl.style.width = pct.toFixed(2) + '%';
        if (pctEl) pctEl.textContent = pct.toFixed(2) + '%';
    }

    function saveUtPreAddWorksStore() {
        try {
            const arr = [];
            for (const [id, item] of utPreAddWorksStore) {
                const slim = typeof slimAwemeForStore === 'function' ? slimAwemeForStore(item.aweme) : item.aweme;
                if (!slim?.aweme_id) continue;
                arr.push({
                    id: String(id),
                    aweme: slim,
                    sourceKeyword: item.sourceKeyword || '未分类',
                    collectedAt: item.collectedAt || Date.now(),
                });
            }
            localStorage.setItem(UT_PRE_ADD_WORKS_KEY, JSON.stringify(arr));
        } catch (e) {
            console.warn('[用户留痕/预添加] 本地保存失败', e);
        }
    }

    function scheduleSaveUtPreAddWorks() {
        clearTimeout(_utPreAddSaveTimer);
        _utPreAddSaveTimer = setTimeout(saveUtPreAddWorksStore, 250);
    }

    function loadUtPreAddWorksStore() {
        try {
            const raw = localStorage.getItem(UT_PRE_ADD_WORKS_KEY);
            if (!raw) return 0;
            const arr = JSON.parse(raw);
            if (!Array.isArray(arr) || !arr.length) return 0;
            utPreAddWorksStore.clear();
            for (const row of arr) {
                const id = String(row.id || row.aweme?.aweme_id || '');
                if (!id || !row.aweme?.aweme_id) continue;
                utPreAddWorksStore.set(id, {
                    aweme: row.aweme,
                    rawItem: null,
                    sourceKeyword: row.sourceKeyword || '未分类',
                    collectedAt: row.collectedAt || Date.now(),
                });
            }
            return utPreAddWorksStore.size;
        } catch (e) {
            console.warn('[用户留痕/预添加] 加载失败', e);
            return 0;
        }
    }

    function utPreAddWorksAfterMutate() {
        try { renderUtPreAddWorksTable(); } catch (e) { console.error(e); }
        try { updateUtFilterWorksPendingTip(); } catch (e) { console.error(e); }
        try { saveUtPreAddWorksStore(); } catch (e) { console.error(e); }
    }

    function removeUtPreAddWorksByKeyword(keyword) {
        const kw = (keyword || '').trim() || '未分类';
        for (const [id, item] of utPreAddWorksStore) {
            if (item.sourceKeyword === kw) utPreAddWorksStore.delete(id);
        }
        if (utPreAddViewKw === kw) {
            utPreAddViewKw = null;
            utPreAddPageIndex = 0;
        }
        utPreAddWorksAfterMutate();
    }

    function clearUtPreAddWorksStore() {
        utPreAddWorksStore.clear();
        utPreAddViewKw = null;
        utPreAddPageIndex = 0;
        utPreAddWorksAfterMutate();
    }

    function countUtPreAddWorksForKeyword(keyword) {
        const kw = (keyword || '').trim();
        let n = 0;
        for (const item of utPreAddWorksStore.values()) {
            if (item.sourceKeyword === kw) n++;
        }
        return n;
    }

    function trimUtPreAddWorksForKeyword(keyword, max) {
        const kw = (keyword || '').trim();
        if (!kw || kw === '未分类' || !max || max < 1) return 0;
        const rows = [];
        for (const [id, item] of utPreAddWorksStore) {
            if (item.sourceKeyword === kw) rows.push({ id, collectedAt: item.collectedAt || 0 });
        }
        if (rows.length <= max) return 0;
        rows.sort((a, b) => a.collectedAt - b.collectedAt);
        let removed = 0;
        for (let i = max; i < rows.length; i++) {
            utPreAddWorksStore.delete(rows[i].id);
            removed++;
        }
        if (removed) utPreAddWorksAfterMutate();
        return removed;
    }

    function storeUtPreAddWork(v, sourceKeyword, skipRender) {
        const aweme = v && v.aweme ? v.aweme : v;
        const id = aweme?.aweme_id;
        if (!id) return;
        if (typeof isHollowSearchAweme === 'function' && isHollowSearchAweme(aweme)) return;
        const kw = (sourceKeyword || '').trim();
        if (!kw || kw === '未分类') return;
        utPreAddWorksStore.set(id, {
            aweme,
            rawItem: v.rawItem || null,
            sourceKeyword: kw,
            collectedAt: Date.now(),
        });
        updateUtFilterWorksPendingTip();
        _utPreAddSaveCounter++;
        if (_utPreAddSaveCounter % 5 === 0) saveUtPreAddWorksStore();
        else scheduleSaveUtPreAddWorks();
        if (!skipRender) renderUtPreAddWorksTable();
    }

    function utRenameKeywordGroup(oldKw, newKw) {
        const oldKey = (oldKw || '').trim();
        const newKey = (newKw || '').trim();
        if (!oldKey || !newKey || oldKey === newKey) return;
        for (const item of utPreAddWorksStore.values()) {
            if (item.sourceKeyword === oldKey) item.sourceKeyword = newKey;
        }
        saveUtPreAddWorksStore();
        renderUtPreAddWorksTable();
    }

    function utOpenUrlInSystemBrowser(url) {
        const u = String(url || '').trim();
        if (!u) return;
        if (typeof openUrlInSystemBrowser === 'function') {
            openUrlInSystemBrowser(u);
            return;
        }
        try { require('electron').shell.openExternal(u); } catch (e) {}
    }

    function utOpenWorkInSystemBrowser(awemeId, isNote) {
        const id = String(awemeId || '').trim();
        if (!id) return;
        const url = typeof buildMonitorWorkPageUrl === 'function'
            ? buildMonitorWorkPageUrl(id, isNote)
            : (isNote ? `https://www.douyin.com/note/${encodeURIComponent(id)}` : `https://www.douyin.com/video/${encodeURIComponent(id)}`);
        utOpenUrlInSystemBrowser(url);
    }

    function utOpenAuthorInSystemBrowser(aweme) {
        const secUid = String(aweme?.author?.sec_uid || aweme?.author?.sec_user_id || '').trim();
        if (!secUid) {
            alert('暂无作者主页信息，无法打开');
            return;
        }
        utOpenUrlInSystemBrowser(`https://www.douyin.com/user/${encodeURIComponent(secUid)}`);
    }

    function utPreAddGroupMap() {
        const groupMap = new Map();
        for (const item of utPreAddWorksStore.values()) {
            const kw = (item.sourceKeyword || '未分类').trim();
            if (!groupMap.has(kw)) groupMap.set(kw, []);
            groupMap.get(kw).push(item);
        }
        return groupMap;
    }

    function utCountNoteVideo(list) {
        const noteCount = (list || []).filter((item) => {
            const t = item.aweme?.aweme_type ?? 0;
            const m = item.aweme?.media_type ?? 0;
            return t === 68 || m === 2;
        }).length;
        return { noteCount, videoCount: (list || []).length - noteCount };
    }

    function updateUtPreAddPagerUi(total) {
        const pager = utGi('utPreaddPager');
        const info = utGi('utPreaddPagerInfo');
        const prev = utGi('utPreaddPagerPrev');
        const next = utGi('utPreaddPagerNext');
        const size = Math.max(1, utPreAddPageSize);
        const pages = Math.max(1, Math.ceil((Number(total) || 0) / size));
        if (utPreAddPageIndex > pages - 1) utPreAddPageIndex = pages - 1;
        if (utPreAddPageIndex < 0) utPreAddPageIndex = 0;
        if (!pager) return;
        if (!utPreAddViewKw || !total) {
            pager.style.display = 'none';
            return;
        }
        pager.style.display = 'flex';
        if (info) info.textContent = `第 ${utPreAddPageIndex + 1} / ${pages} 页，共 ${total} 条`;
        if (prev) prev.disabled = utPreAddPageIndex <= 0;
        if (next) next.disabled = utPreAddPageIndex >= pages - 1;
    }

    function renderUtPreAddUserList(tbody, groupMap) {
        const table = utGi('utPreaddWorksTable');
        if (table) table.classList.add('is-user-list');
        const bar = utGi('utPreaddViewBar');
        if (bar) bar.style.display = 'none';
        updateUtPreAddPagerUi(0);
        let html = '';
        for (const [kw, list] of groupMap) {
            const { noteCount, videoCount } = utCountNoteVideo(list);
            const kwKey = kw.replace(/"/g, '&quot;');
            const title = typeof formatPreAddSourceLabel === 'function' ? (formatPreAddSourceLabel(kw) || kw) : kw;
            html += `<tr class="preadd-group-row">
                <td colspan="6">
                    <div class="preadd-group-header collapsed" data-open-kw="${kwKey}">
                        <span class="preadd-group-toggle">▼</span>
                        <span class="preadd-group-title">${escapeHtml(title)}</span>
                        <span class="preadd-group-count">共 ${list.length} 条（视频 ${videoCount} · 图文 ${noteCount}）</span>
                        <span class="preadd-user-hint">点击查看</span>
                        <button type="button" class="btn btn-secondary btn-small ut-preadd-group-clear-btn" data-kw="${kwKey}">清空</button>
                    </div>
                </td>
            </tr>`;
        }
        tbody.innerHTML = html;
        tbody.querySelectorAll('.preadd-group-header[data-open-kw]').forEach((header) => {
            header.addEventListener('click', (event) => {
                if (event.target.closest('.ut-preadd-group-clear-btn')) return;
                const kw = header.dataset.openKw;
                if (!kw) return;
                utPreAddViewKw = kw;
                utPreAddPageIndex = 0;
                renderUtPreAddWorksTable();
            });
        });
        tbody.querySelectorAll('.ut-preadd-group-clear-btn').forEach((btn) => {
            btn.addEventListener('click', async (event) => {
                event.stopPropagation();
                const kw = btn.dataset.kw;
                if (!kw) return;
                const ok = await showAppConfirm(`确定清空「${kw}」分组的全部 ${(groupMap.get(kw) || []).length} 条作品？`);
                if (ok) removeUtPreAddWorksByKeyword(kw);
            });
        });
    }

    function renderUtPreAddWorksTable() {
        const tbody = utGi('utPreaddWorksTableBody');
        const section = utGi('utVideoResultsSection');
        const countEl = utGi('utVrCount');
        if (!tbody) return;
        if (section) section.style.display = '';
        const n = utPreAddWorksStore.size;
        if (countEl) countEl.textContent = `${n} 条`;
        if (!n) {
            tbody.innerHTML = '<tr><td colspan="6" class="preadd-table-empty">暂无作品，请使用上方工具采集</td></tr>';
            utPreAddViewKw = null;
            utPreAddPageIndex = 0;
            const bar = utGi('utPreaddViewBar');
            if (bar) bar.style.display = 'none';
            utGi('utPreaddWorksTable')?.classList.add('is-user-list');
            updateUtPreAddPagerUi(0);
            return;
        }
        const groupMap = utPreAddGroupMap();
        if (utPreAddViewKw && !groupMap.has(utPreAddViewKw)) {
            utPreAddViewKw = null;
            utPreAddPageIndex = 0;
        }
        if (!utPreAddViewKw) {
            renderUtPreAddUserList(tbody, groupMap);
            return;
        }
        const table = utGi('utPreaddWorksTable');
        if (table) table.classList.remove('is-user-list');
        const list = groupMap.get(utPreAddViewKw) || [];
        const { noteCount, videoCount } = utCountNoteVideo(list);
        const bar = utGi('utPreaddViewBar');
        const barTitle = utGi('utPreaddViewBarTitle');
        if (bar) bar.style.display = 'flex';
        if (barTitle) {
            const title = typeof formatPreAddSourceLabel === 'function' ? (formatPreAddSourceLabel(utPreAddViewKw) || utPreAddViewKw) : utPreAddViewKw;
            barTitle.textContent = `${title}  ·  ${list.length} 条（视频 ${videoCount} · 图文 ${noteCount}）`;
        }
        updateUtPreAddPagerUi(list.length);
        const size = Math.max(1, utPreAddPageSize);
        const pageItems = list.slice(utPreAddPageIndex * size, utPreAddPageIndex * size + size);
        let html = '';
        for (const item of pageItems) {
            const aweme = item.aweme || {};
            const id = aweme.aweme_id || '';
            if (!id) continue;
            const isNote = (aweme.aweme_type ?? 0) === 68 || (aweme.media_type ?? 0) === 2;
            const thumb = (isNote && Array.isArray(aweme.images) && aweme.images.length)
                ? (aweme.images[0]?.url_list?.[0] || aweme.video?.cover?.url_list?.[0] || '')
                : (aweme.video?.cover?.url_list?.[0] || aweme.video?.origin_cover?.url_list?.[0] || '');
            const desc = aweme.desc || '（无文案）';
            const author = aweme.author?.nickname || '未知作者';
            const stats = aweme.statistics || {};
            const addTime = item.collectedAt
                ? new Date(item.collectedAt).toLocaleString('zh-CN', { hour12: false }) : '';
            html += `<tr data-aweme-id="${escapeHtml(id)}">
                <td class="col-cover"><img src="${escapeHtml(thumb)}" alt="" loading="lazy" onerror="this.style.background='#ddd'"></td>
                <td class="col-title">
                    <div class="preadd-title-text" title="${escapeHtml(desc)}">${escapeHtml(desc)}</div>
                    <div class="preadd-title-meta">@${escapeHtml(author)}</div>
                </td>
                <td class="col-num">${Number(stats.digg_count || 0).toLocaleString()}</td>
                <td class="col-num">${Number(stats.comment_count || 0).toLocaleString()}</td>
                <td class="col-time">${escapeHtml(addTime)}</td>
                <td class="col-actions">
                    <button type="button" class="btn btn-primary btn-small ut-preadd-open-btn" data-id="${escapeHtml(id)}" data-note="${isNote ? '1' : '0'}">打开</button>
                    <button type="button" class="btn btn-secondary btn-small ut-preadd-del-btn" data-id="${escapeHtml(id)}">删除</button>
                </td>
            </tr>`;
        }
        if (!html) html = '<tr><td colspan="6" class="preadd-table-empty">该用户暂无作品</td></tr>';
        tbody.innerHTML = html;
        tbody.querySelectorAll('.ut-preadd-open-btn').forEach((btn) => {
            btn.addEventListener('click', (event) => {
                event.stopPropagation();
                if (typeof openAwemeInWorkBrowser === 'function') {
                    openAwemeInWorkBrowser(btn.dataset.id, btn.dataset.note === '1');
                    return;
                }
                utOpenWorkInSystemBrowser(btn.dataset.id, btn.dataset.note === '1');
            });
        });
        tbody.querySelectorAll('.ut-preadd-del-btn').forEach((btn) => {
            btn.addEventListener('click', (event) => {
                event.stopPropagation();
                if (!btn.dataset.id) return;
                utPreAddWorksStore.delete(btn.dataset.id);
                utPreAddWorksAfterMutate();
            });
        });
    }

    function renderUtVideoResults(videos, sourceKeyword) {
        const kw = (sourceKeyword || '').trim();
        if (!kw || kw === '未分类') return { added: 0, total: 0, limitReached: false };
        const maxWorks = getUtAuthorMaxWorksPerAuthor();
        const unlimited = !maxWorks || maxWorks < 1;
        let currentCount = countUtPreAddWorksForKeyword(kw);
        const existingIds = new Set(utPreAddWorksStore.keys());
        let added = 0;
        for (const v of videos) {
            if (!unlimited && currentCount >= maxWorks) break;
            const aweme = v && v.aweme ? v.aweme : v;
            const id = aweme?.aweme_id || '';
            if (!id || existingIds.has(id)) continue;
            existingIds.add(id);
            storeUtPreAddWork(v, kw, true);
            currentCount++;
            added++;
        }
        if (!unlimited) trimUtPreAddWorksForKeyword(kw, maxWorks);
        currentCount = countUtPreAddWorksForKeyword(kw);
        renderUtPreAddWorksTable();
        saveUtPreAddWorksStore();
        return { added, total: currentCount, limitReached: !unlimited && currentCount >= maxWorks };
    }

    window.__utHandleAuthorPostApi = function handleUtAuthorPostApi(data) {
        const aps = window._utAuthorPostState || {};
        if (!aps.running || !data?.data) return;
        const videos = typeof parseAwemeListFromApi === 'function' ? parseAwemeListFromApi(data.data) : [];
        if (!videos.length) {
            if ((data.data.has_more === 0 || data.data.has_more === false) && (aps.inFlight || 1) <= 1) {
                ipcRenderer.send('author-post-no-more');
            }
            return;
        }
        const authorObj = videos[0]?.aweme?.author || videos[0]?.author || {};
        const nick = String(authorObj.nickname || '').trim();
        const uid = String(authorObj.sec_uid || authorObj.sec_user_id || '').trim();
        const groupLabel = nick
            ? '@' + nick
            : (uid ? '作者主页:' + uid.slice(0, 12) : (aps.authorLabel || '作者主页'));
        if (nick && aps.authorLabel === '作者主页' && (aps.inFlight || 0) <= 1) {
            utRenameKeywordGroup('作者主页', groupLabel);
        }
        aps.authorLabel = groupLabel;
        const before = utPreAddWorksStore.size;
        const ingest = renderUtVideoResults(videos, groupLabel);
        aps.collected = utPreAddWorksStore.size;
        const added = utPreAddWorksStore.size - before;
        const total = aps.queueTotal || 1;
        const doneN = (aps.okCount || 0) + (aps.failCount || 0);
        const conc = aps.concurrency || 1;
        const tag = conc > 1
            ? `并发 ${Math.min(conc, aps.inFlight || conc)} 路 · 已完成 ${doneN}/${total}`
            : (total > 1 ? `作者 ${doneN + 1}/${total}` : groupLabel);
        const authorCnt = countUtPreAddWorksForKeyword(groupLabel);
        const authorMax = getUtAuthorMaxWorksPerAuthor();
        const limitLabel = (!authorMax || authorMax < 1) ? '无上限' : String(authorMax);
        setUtBatchProgress(`采集中：${tag}（${groupLabel} ${authorCnt}/${limitLabel}），本批 +${added}`, doneN, total);
        if (ingest?.limitReached && (aps.inFlight || 1) <= 1) ipcRenderer.send('author-post-no-more');
        if ((data.data.has_more === 0 || data.data.has_more === false) && (aps.inFlight || 1) <= 1) {
            ipcRenderer.send('author-post-no-more');
        }
    };

    function loadUtMonitorGroupsData() {
        if (_utMonitorGroupsDataCache) return _utMonitorGroupsDataCache;
        try {
            const raw = localStorage.getItem(UT_MONITOR_GROUPS_KEY);
            _utMonitorGroupsDataCache = raw ? JSON.parse(raw) : { groups: [] };
        } catch (e) {
            _utMonitorGroupsDataCache = { groups: [] };
        }
        if (!Array.isArray(_utMonitorGroupsDataCache.groups)) _utMonitorGroupsDataCache.groups = [];
        return _utMonitorGroupsDataCache;
    }

    function saveUtMonitorGroupsData(data) {
        _utMonitorGroupsDataCache = data;
        try { localStorage.setItem(UT_MONITOR_GROUPS_KEY, JSON.stringify(data)); } catch (e) {}
    }

    function utGetMonitorGroups() {
        return loadUtMonitorGroupsData().groups || [];
    }
    window.utGetMonitorGroups = utGetMonitorGroups;

    function utGetMonitorGroupById(id) {
        return utGetMonitorGroups().find(g => g.id === id) || null;
    }
    window.utGetMonitorGroupById = utGetMonitorGroupById;

    function utGetMonitorGroupWorksList(group, sortMode) {
        return typeof getMonitorGroupWorksList === 'function'
            ? getMonitorGroupWorksList(group, sortMode)
            : Object.values(group?.works || {});
    }
    window.utGetMonitorGroupWorksList = utGetMonitorGroupWorksList;

    function utResolveMonitorWorkAweme(work) {
        return typeof resolveMonitorWorkAweme === 'function' ? resolveMonitorWorkAweme(work) : work?.aweme;
    }
    window.utResolveMonitorWorkAweme = utResolveMonitorWorkAweme;

    function utGetMonitorStats() {
        const groups = utGetMonitorGroups();
        let works = 0;
        groups.forEach(g => { works += Object.keys(g.works || {}).length; });
        return { groupCount: groups.length, works };
    }

    function utSaveMonitorGroup(group) {
        const data = loadUtMonitorGroupsData();
        const idx = data.groups.findIndex(g => g.id === group.id);
        if (idx >= 0) data.groups[idx] = group;
        else data.groups.push(group);
        saveUtMonitorGroupsData(data);
    }

    function utAddWorksToMonitorGroup(groupId, items) {
        const group = utGetMonitorGroupById(groupId);
        if (!group) return { added: 0, total: 0 };
        if (!group.works) group.works = {};
        let added = 0;
        items.forEach(item => {
            const id = item.aweme?.aweme_id;
            if (!id) return;
            if (!group.works[id]) added++;
            const slim = (typeof slimAwemeForStore === 'function' ? slimAwemeForStore(item.aweme) : null) || item.aweme;
            if (slim?.author && item.aweme?.author?.sec_uid && !slim.author.sec_uid) {
                slim.author.sec_uid = item.aweme.author.sec_uid;
            }
            group.works[id] = {
                aweme: slim,
                rawItem: null,
                sourceKeyword: item.sourceKeyword || '',
                collectedAt: item.collectedAt || Date.now(),
                transferredAt: Date.now(),
                paused: false,
            };
        });
        utSaveMonitorGroup(group);
        return { added, total: Object.keys(group.works).length };
    }

    function utCreateMonitorGroupPrompt() {
        const name = prompt('请输入监控分组名称：');
        if (!name || !name.trim()) return null;
        const data = loadUtMonitorGroupsData();
        const g = {
            id: 'utg_' + Date.now(),
            name: name.trim(),
            description: '',
            filter: typeof defaultGroupFilter === 'function' ? defaultGroupFilter() : {},
            works: {},
            createdAt: Date.now(),
        };
        data.groups.push(g);
        saveUtMonitorGroupsData(data);
        refreshUtMonitorGroupSelect();
        return g.id;
    }

    function getUtFilterFormValues() {
        return {
            descKw: (utGi('utWfDescKw')?.value || '').trim(),
            authorKw: (utGi('utWfAuthorKw')?.value || '').trim(),
            likeMin: utGi('utWfLikeMin')?.value ?? '',
            likeMax: utGi('utWfLikeMax')?.value ?? '',
            commentMin: utGi('utWfCommentMin')?.value ?? '',
            commentMax: utGi('utWfCommentMax')?.value ?? '',
            collectMin: utGi('utWfCollectMin')?.value ?? '',
            collectMax: utGi('utWfCollectMax')?.value ?? '',
            storeStart: utGi('utWfStoreStart')?.value || '',
            storeEnd: utGi('utWfStoreEnd')?.value || '',
            pubStart: utGi('utWfPubStart')?.value || '',
            pubEnd: utGi('utWfPubEnd')?.value || '',
        };
    }

    function applyUtWorksFilter() {
        const f = getUtFilterFormValues();
        const results = [];
        for (const item of utPreAddWorksStore.values()) {
            const aweme = item.aweme;
            const stats = aweme.statistics || {};
            if (!textContainsAll(aweme.desc || '', f.descKw)) continue;
            if (!textContainsAll(getAuthorText(aweme), f.authorKw)) continue;
            if (!inNumRange(stats.digg_count, f.likeMin, f.likeMax)) continue;
            if (!inNumRange(stats.comment_count, f.commentMin, f.commentMax)) continue;
            if (!inNumRange(stats.collect_count, f.collectMin, f.collectMax)) continue;
            if (!inDateRange(item.collectedAt, f.storeStart, f.storeEnd)) continue;
            const pubTs = aweme.create_time ? aweme.create_time * 1000 : null;
            if (pubTs && !inDateRange(pubTs, f.pubStart, f.pubEnd)) continue;
            if ((f.pubStart || f.pubEnd) && !pubTs) continue;
            results.push(item);
        }
        utLastFilteredWorks = results;
        renderUtFilteredWorks(results);
        return results;
    }

    function removeUtFilteredGroup(keyword) {
        const kw = (keyword || '').trim() || '未分类';
        utLastFilteredWorks = utLastFilteredWorks.filter(item => (item.sourceKeyword || '未分类').trim() !== kw);
        renderUtFilteredWorks(utLastFilteredWorks);
    }

    function renderUtFilteredWorks(items) {
        const container = utGi('utWf-results-container');
        const countEl = utGi('utWfResultCount');
        if (!container) return;
        container.innerHTML = '';
        if (!items.length) {
            container.innerHTML = '<div class="vr-empty">没有符合条件的作品</div>';
            if (countEl) countEl.textContent = '筛选结果：0 条';
            return;
        }
        const byKw = new Map();
        items.forEach(item => {
            const kw = item.sourceKeyword || '未分类';
            if (!byKw.has(kw)) byKw.set(kw, []);
            byKw.get(kw).push(item);
        });
        byKw.forEach((list, kw) => {
            const group = document.createElement('div');
            group.className = 'vr-kw-group';
            const noteCount = list.filter(i => {
                const t = i.aweme.aweme_type ?? 0;
                const m = i.aweme.media_type ?? 0;
                return t === 68 || m === 2;
            }).length;
            const kwKey = kw.replace(/"/g, '&quot;');
            const title = escapeHtml(typeof formatPreAddSourceLabel === 'function' ? (formatPreAddSourceLabel(kw) || kw) : kw);
            group.innerHTML = `<div class="vr-kw-group-header">
                <button type="button" class="vr-kw-group-toggle">▼</button>
                <span class="vr-kw-group-title">${title}</span>
                <span class="vr-kw-group-count">共 ${list.length} 条（视频 ${list.length - noteCount} · 图文 ${noteCount}）</span>
                <button type="button" class="btn btn-secondary btn-small preadd-group-clear-btn ut-wf-group-clear-btn" data-kw="${kwKey}">删除此组</button>
            </div><div class="vr-kw-group-body"></div>`;
            group.querySelector('.vr-kw-group-header').addEventListener('click', (e) => {
                if (e.target.closest('.ut-wf-group-clear-btn')) return;
                group.classList.toggle('collapsed');
            });
            group.querySelector('.ut-wf-group-clear-btn')?.addEventListener('click', async (e) => {
                e.stopPropagation();
                const ok = await showAppConfirm(`确定从筛选结果中删除「${kw}」分组的 ${list.length} 条作品？`);
                if (ok) removeUtFilteredGroup(kw);
            });
            const body = group.querySelector('.vr-kw-group-body');
            list.forEach(item => {
                const card = typeof createVideoCard === 'function' ? createVideoCard(item, { externalBrowser: true }) : null;
                if (card) body.appendChild(card);
            });
            container.appendChild(group);
        });
        const notes = items.filter(i => {
            const t = i.aweme.aweme_type ?? 0;
            const m = i.aweme.media_type ?? 0;
            return t === 68 || m === 2;
        }).length;
        if (countEl) countEl.textContent = `筛选结果：${items.length} 条（视频 ${items.length - notes} · 图文 ${notes}）`;
    }

    function transferUtFilteredToTrace() {
        if (!utLastFilteredWorks.length) {
            alert('请先点击「开始筛选」，得到结果后再转入作品留痕');
            return;
        }
        const works = utLastFilteredWorks.map(item => {
            const aweme = item.aweme || {};
            const id = String(aweme.aweme_id || '');
            return {
                awemeId: id,
                isNote: aweme.aweme_type === 68 || aweme.media_type === 2,
                desc: (aweme.desc || id).slice(0, 120),
                url: '',
                selected: true,
            };
        }).filter(w => w.awemeId);
        if (!works.length) {
            alert('筛选结果中没有有效作品');
            return;
        }
        let added = works.length;
        if (typeof window.utImportWorksToTrace === 'function') {
            added = window.utImportWorksToTrace(works, { merge: false });
        }
        utSwitchTab('trace');
        alert(`已转入 ${added} 个作品到「作品留痕」\n请配置账号与话术后点击「开始留痕」`);
    }

    function refreshUtMonitorGroupSelect() {
        const traceSel = utGi('utMonitorGroup');
        if (traceSel) {
            const cur = traceSel.value;
            const groups = utGetMonitorGroups();
            traceSel.innerHTML = '<option value="">— 选择分组 —</option>' +
                groups.map(g => {
                    const n = Object.values(g.works || {}).filter(w => !w.paused).length;
                    return `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}（${n}个作品）</option>`;
                }).join('');
            if (cur && groups.some(g => g.id === cur)) traceSel.value = cur;
            else if (!cur && groups.length === 1) traceSel.value = groups[0].id;
            renderUtMonitorWorksList();
        }
    }
    window.refreshUtMonitorGroupSelect = refreshUtMonitorGroupSelect;

    function syncUtMonitorSelectionFromDom() {
        document.querySelectorAll('#utMonitorWorksList .ut-monitor-work-cb').forEach(cb => {
            const id = String(cb.value || '');
            if (!id) return;
            if (cb.checked) utMonitorSelectedIds.add(id);
            else utMonitorSelectedIds.delete(id);
        });
    }
    window.syncUtMonitorSelectionFromDom = syncUtMonitorSelectionFromDom;

    function getUtMonitorWorksFlat(groupId) {
        const gid = groupId || utGi('utMonitorGroup')?.value;
        if (!gid) return [];
        const group = utGetMonitorGroupById(gid);
        if (!group) return [];
        const out = [];
        utGetMonitorGroupWorksList(group).filter(w => !w.paused).forEach(work => {
            const aweme = utResolveMonitorWorkAweme(work);
            const id = aweme?.aweme_id ? String(aweme.aweme_id) : '';
            if (!id) return;
            out.push({ work, aweme, id });
        });
        return out;
    }
    window.getUtMonitorWorksFlat = getUtMonitorWorksFlat;

    function renderUtMonitorWorksList(opts = {}) {
        const listEl = utGi('utMonitorWorksList');
        const hintEl = utGi('utMonitorWorksHint');
        const groupId = utGi('utMonitorGroup')?.value;
        if (!listEl) return;
        syncUtMonitorSelectionFromDom();
        if (!groupId) {
            listEl.innerHTML = '<div class="bl-monitor-empty">请先选择监控分组</div>';
            if (hintEl) hintEl.textContent = '共 0 个作品';
            utMonitorSelectedIds = new Set();
            utUpdatePagerUi({
                pagerId: 'utMonitorWorksPager', infoId: 'utMonitorWorksPagerInfo',
                prevId: 'utMonitorWorksPrev', nextId: 'utMonitorWorksNext', sizeId: 'utMonitorWorksPageSize',
                pageIndex: 0, pageSize: utMonitorWorksPageSize, total: 0,
            });
            return;
        }
        const items = getUtMonitorWorksFlat(groupId);
        if (hintEl) hintEl.textContent = `共 ${items.length} 个作品`;
        if (!opts.keepPage) utMonitorWorksPageIndex = 0;
        if (!opts.keepSelection) utMonitorSelectedIds = new Set(items.map(it => it.id));
        const pageMeta = utUpdatePagerUi({
            pagerId: 'utMonitorWorksPager', infoId: 'utMonitorWorksPagerInfo',
            prevId: 'utMonitorWorksPrev', nextId: 'utMonitorWorksNext', sizeId: 'utMonitorWorksPageSize',
            pageIndex: utMonitorWorksPageIndex, pageSize: utMonitorWorksPageSize, total: items.length,
        });
        utMonitorWorksPageIndex = pageMeta.pageIndex;
        if (!items.length) {
            listEl.innerHTML = '<div class="bl-monitor-empty">该分组暂无可执行的作品（或均已暂停）</div>';
            return;
        }
        const start = utMonitorWorksPageIndex * utMonitorWorksPageSize;
        const pageItems = items.slice(start, start + utMonitorWorksPageSize);
        let html = '';
        pageItems.forEach(({ aweme, id }) => {
            const fullDesc = aweme.desc || '无标题';
            const desc = fullDesc.slice(0, 56) + (fullDesc.length > 56 ? '…' : '');
            const traced = typeof hasUtTracedWork === 'function' && hasUtTracedWork(id);
            const checked = utMonitorSelectedIds.has(id) ? ' checked' : '';
            html += `<label class="bl-monitor-work-item${traced ? ' is-traced' : ''}">
                <input type="checkbox" class="ut-monitor-work-cb" value="${escapeHtml(id)}"${checked}>
                <span class="bl-monitor-work-title" title="${escapeHtml(fullDesc)}">${escapeHtml(desc)}</span>
                ${traced ? '<span class="ut-work-traced-badge" title="已有账号留痕过，开启跳过时将自动略过">已留痕</span>' : ''}
            </label>`;
        });
        listEl.innerHTML = html || '<div class="bl-monitor-empty">该分组暂无可执行的作品</div>';
    }
    window.renderUtMonitorWorksList = renderUtMonitorWorksList;

    function getUtMonitorEntries() {
        const groupId = utGi('utMonitorGroup')?.value;
        if (!groupId) return { error: '请选择监控库分组' };
        const group = utGetMonitorGroupById(groupId);
        if (!group) return { error: '分组不存在，请刷新后重试' };
        const scope = utGi('utMonitorScope')?.value || 'group';
        syncUtMonitorSelectionFromDom();
        let works = utGetMonitorGroupWorksList(group).filter(w => !w.paused);
        if (scope === 'pick') {
            works = works.filter(w => {
                const id = utResolveMonitorWorkAweme(w)?.aweme_id;
                return id && utMonitorSelectedIds.has(String(id));
            });
            if (!works.length) return { error: '请至少勾选一个作品' };
        } else if (!works.length) {
            return { error: '该分组内没有可执行的作品（已暂停的除外）' };
        }
        return {
            entries: works.map(work => {
                const aweme = utResolveMonitorWorkAweme(work);
                return {
                    awemeId: String(aweme.aweme_id),
                    isNote: aweme.aweme_type === 68 || aweme.media_type === 2,
                    desc: (aweme.desc || aweme.aweme_id || '').slice(0, 48),
                };
            }),
        };
    }
    window.getUtMonitorEntries = getUtMonitorEntries;

    function updateUtMonitorWorksWrapVisibility() {
        const wrap = utGi('utMonitorWorksWrap');
        const scope = utGi('utMonitorScope')?.value || 'group';
        if (wrap) wrap.style.display = scope === 'pick' ? '' : 'none';
    }
    window.updateUtMonitorWorksWrapVisibility = updateUtMonitorWorksWrapVisibility;

    function utUpdatePagerUi({ pagerId, infoId, prevId, nextId, sizeId, pageIndex, pageSize, total }) {
        const pager = document.getElementById(pagerId);
        const info = document.getElementById(infoId);
        const prev = document.getElementById(prevId);
        const next = document.getElementById(nextId);
        const sizeSel = document.getElementById(sizeId);
        if (sizeSel && String(pageSize) !== sizeSel.value) sizeSel.value = String(pageSize);
        const t = Math.max(0, Number(total) || 0);
        const size = Math.max(1, Number(pageSize) || 20);
        const pages = Math.max(1, Math.ceil(t / size) || 1);
        let idx = Number(pageIndex) || 0;
        if (idx >= pages) idx = pages - 1;
        if (idx < 0) idx = 0;
        if (pager) pager.style.display = t > 0 ? 'flex' : 'none';
        if (info) {
            const from = t ? idx * size + 1 : 0;
            const to = Math.min(t, (idx + 1) * size);
            info.textContent = t ? `第 ${idx + 1}/${pages} 页 · 显示 ${from}-${to} / 共 ${t} 条` : '';
        }
        if (prev) prev.disabled = idx <= 0;
        if (next) next.disabled = idx >= pages - 1;
        return { pageIndex: idx, pages, pageSize: size };
    }
    window.utUpdatePagerUi = utUpdatePagerUi;

    function loadUtTraceHistory() {
        if (_utTraceHistoryCache) return _utTraceHistoryCache;
        try {
            const raw = localStorage.getItem(UT_TRACE_HISTORY_KEY);
            const parsed = raw ? JSON.parse(raw) : null;
            _utTraceHistoryCache = Array.isArray(parsed) ? parsed : [];
        } catch (e) {
            _utTraceHistoryCache = [];
        }
        return _utTraceHistoryCache;
    }

    function saveUtTraceHistory(list) {
        _utTraceHistoryCache = list;
        try { localStorage.setItem(UT_TRACE_HISTORY_KEY, JSON.stringify(list)); } catch (e) {}
    }

    function recordUtTraceSuccess(rec = {}) {
        const list = loadUtTraceHistory();
        const message = String(rec.message || '');
        list.unshift({
            sentAt: Date.now(),
            awemeId: String(rec.awemeId || ''),
            workDesc: String(rec.workDesc || '').slice(0, 120),
            message: message.slice(0, 300),
            withImage: !!rec.withImage,
            viaApi: !!rec.viaApi,
            source: rec.source === 'link' ? '链接' : '监控库',
            accountId: String(rec.accountId || ''),
            accountName: String(rec.accountName || ''),
        });
        if (list.length > UT_TRACE_HISTORY_MAX) list.length = UT_TRACE_HISTORY_MAX;
        saveUtTraceHistory(list);
        if (rec.accountId && typeof utRl_record === 'function') utRl_record(rec.accountId);
        if (message && typeof pmGetTplSource === 'function' && pmGetTplSource('uttrace') === 'ai'
            && typeof pmAiIsNoRepeatEnabled === 'function' && pmAiIsNoRepeatEnabled()
            && typeof pmAiMarkScriptUsed === 'function') {
            try { pmAiMarkScriptUsed(message, 'uttrace'); } catch (e) {}
        }
        if (typeof renderUtTraceHistoryPanel === 'function') renderUtTraceHistoryPanel();
        if (typeof renderUtMonitorWorksList === 'function') {
            try { renderUtMonitorWorksList({ keepPage: true, keepSelection: true }); } catch (e) {}
        }
    }
    window.recordUtTraceSuccess = recordUtTraceSuccess;

    function getUtTraceHistoryList() {
        return loadUtTraceHistory().slice().sort((a, b) => (b.sentAt || 0) - (a.sentAt || 0));
    }

    function hasUtTracedWork(awemeId, accountId) {
        const wid = String(awemeId || '');
        if (!wid) return false;
        const aid = String(accountId || '');
        return loadUtTraceHistory().some(r => {
            if (String(r.awemeId || '') !== wid) return false;
            if (!aid) return true;
            const rid = String(r.accountId || '');
            return !rid || rid === aid;
        });
    }
    window.hasUtTracedWork = hasUtTracedWork;

    function getUtTraceHistoryStats() {
        const list = loadUtTraceHistory();
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayTs = today.getTime();
        let todayCount = 0;
        const works = new Set();
        list.forEach(r => {
            if ((r.sentAt || 0) >= todayTs) todayCount++;
            if (r.awemeId) works.add(r.awemeId);
        });
        return { total: list.length, todayCount, workCount: works.size };
    }

    function utFilterTraceHistory(list) {
        const acc = utGi('utHistoryAccFilter')?.value || '';
        const q = String(utGi('utHistorySearch')?.value || '').trim().toLowerCase();
        return (list || []).filter(r => {
            if (acc && String(r.accountId || '') !== acc) return false;
            if (q) {
                const hay = `${r.workDesc || ''} ${r.message || ''} ${r.accountName || ''} ${r.awemeId || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }

    function utRenderHistoryRow(r) {
        const t = r.sentAt ? new Date(r.sentAt).toLocaleString('zh-CN') : '';
        const accLabel = r.accountName || r.accountId || '';
        const work = escapeHtml(r.workDesc || r.awemeId || '—');
        const msg = escapeHtml(r.message || '—');
        return `<div class="dmm-user-row">
            <div style="min-width:0;flex:1;">
                <div class="name">${work}
                    ${accLabel ? `<span class="dmm-chip acc" style="margin-left:6px;font-weight:400;">${escapeHtml(accLabel)}</span>` : ''}
                    <span style="font-weight:400;color:var(--text-tertiary);font-size:11px;margin-left:6px;">${escapeHtml(t)}</span>
                </div>
                <div class="snip">评论：${msg}</div>
                ${r.withImage ? '<div class="snip" style="color:#2563eb;">附带图片</div>' : ''}
            </div>
            <span class="tag replied">已留痕</span>
        </div>`;
    }

    function utRefreshHistoryAccFilter(list) {
        const sel = utGi('utHistoryAccFilter');
        if (!sel) return;
        const cur = sel.value || '';
        const ids = new Map();
        (list || []).forEach(r => {
            const id = String(r.accountId || '');
            if (!id) return;
            if (!ids.has(id)) ids.set(id, r.accountName || id);
        });
        sel.innerHTML = '<option value="">全部账号</option>' +
            [...ids.entries()].map(([id, name]) =>
                `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`).join('');
        if (cur && ids.has(cur)) sel.value = cur;
    }

    function renderUtTraceHistoryPanel(opts = {}) {
        const countEl = utGi('utHistoryCount');
        const listEl = utGi('utHistoryList');
        if (!listEl) return;
        const all = getUtTraceHistoryList();
        utRefreshHistoryAccFilter(all);
        const filtered = utFilterTraceHistory(all);
        const stats = getUtTraceHistoryStats();
        if (countEl) {
            countEl.textContent = filtered.length === all.length
                ? `${all.length}`
                : `${filtered.length}/${all.length}`;
            countEl.title = `共 ${stats.total} 条 · 今日 ${stats.todayCount} 条 · 覆盖 ${stats.workCount} 个作品`;
        }
        if (!opts.keepPage) utHistoryPageIndex = 0;
        const pageMeta = utUpdatePagerUi({
            pagerId: 'utHistoryPager', infoId: 'utHistoryPagerInfo',
            prevId: 'utHistoryPrev', nextId: 'utHistoryNext',
            sizeId: null, pageIndex: utHistoryPageIndex, pageSize: utHistoryPageSize, total: filtered.length,
        });
        utHistoryPageIndex = pageMeta.pageIndex;
        if (!filtered.length) {
            listEl.innerHTML = '<div class="dmm-empty">暂无记录</div>';
            return;
        }
        const start = utHistoryPageIndex * utHistoryPageSize;
        const pageList = filtered.slice(start, start + utHistoryPageSize);
        listEl.innerHTML = pageList.map(utRenderHistoryRow).join('');
    }
    window.renderUtTraceHistoryPanel = renderUtTraceHistoryPanel;

    function clearUtTraceHistory() {
        if (!confirm('确定清空全部用户留痕记录？此操作不可撤销。')) return;
        saveUtTraceHistory([]);
        renderUtTraceHistoryPanel();
        renderUtMonitorWorksList({ keepPage: true, keepSelection: true });
    }
    window.clearUtTraceHistory = clearUtTraceHistory;

    function loadUtTracePoolRaw() {
        try {
            const raw = localStorage.getItem(UT_TRACE_POOL_KEY);
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : null;
        } catch (e) {
            return null;
        }
    }

    function saveUtTracePool() {
        try { localStorage.setItem(UT_TRACE_POOL_KEY, JSON.stringify(utTracePool)); } catch (e) {}
        syncUtTraceBrowseAccountsToMain();
    }

    function syncUtTraceBrowseAccountsToMain() {
        try {
            const pool = typeof getUtTraceAccountPool === 'function' ? getUtTraceAccountPool() : [];
            const accounts = pool
                .map(id => (typeof buildCtAccountPayload === 'function' ? buildCtAccountPayload(id) : null))
                .filter(p => p && !p.error);
            ipcRenderer.send('trace-sync-browse-accounts', { accounts });
        } catch (e) {}
    }

    function initUtTracePool() {
        let legacy = {};
        try { legacy = JSON.parse(localStorage.getItem('ut_send_image_settings') || '{}'); } catch (e) {}
        const saved = loadUtTracePoolRaw();
        if (saved && saved.length) {
            utTracePool = saved.map(row => normalizeUtTracePoolRow({
                ...row,
                sendImage: row.sendImage != null ? row.sendImage : !!legacy.sendImage,
                skipCommented: row.skipCommented != null ? row.skipCommented : (legacy.skipCommented !== false),
            }));
        } else {
            const workId = typeof getWorkAccountId === 'function' ? getWorkAccountId() : '';
            utTracePool = workId
                ? [normalizeUtTracePoolRow({ accountId: workId, enabled: true, sendImage: !!legacy.sendImage, skipCommented: legacy.skipCommented !== false })]
                : [normalizeUtTracePoolRow({ accountId: '', enabled: true })];
        }
        window.utTracePool = utTracePool;
        const first = utTracePool.find(r => r.accountId)?.accountId || '';
        if (!utTraceEditAccountId || !getUtTracePoolRow(utTraceEditAccountId)) {
            utTraceEditAccountId = first;
            window.utTraceEditAccountId = utTraceEditAccountId;
        }
    }
    window.initUtTracePool = initUtTracePool;

    function getUtTraceAccountPool() {
        const enabled = utTracePool.filter(r => r.enabled !== false && r.accountId);
        const seen = new Set();
        const pool = [];
        for (const row of enabled) {
            const id = row.accountId;
            const acc = getDmHubAccount(id);
            if (!acc || !acc.ctLoggedIn) continue;
            if (seen.has(id)) continue;
            seen.add(id);
            pool.push(id);
        }
        return pool;
    }
    window.getUtTraceAccountPool = getUtTraceAccountPool;

    function utCountDuplicateTraceAccounts() {
        const ids = utTracePool
            .filter(r => r.enabled !== false && r.accountId)
            .map(r => r.accountId)
            .filter(id => getDmHubAccount(id)?.ctLoggedIn);
        return Math.max(0, ids.length - new Set(ids).size);
    }
    window.utCountDuplicateTraceAccounts = utCountDuplicateTraceAccounts;

    function buildUtAccIpcOpts(accountId) {
        return typeof buildCtAccIpcOpts === 'function' ? buildCtAccIpcOpts(accountId) : null;
    }
    window.buildUtAccIpcOpts = buildUtAccIpcOpts;

    async function ensureUtPoolSyncedFromPm(accountIds) {
        const ids = Array.isArray(accountIds) ? accountIds : [];
        const results = [];
        for (const id of ids) {
            const acc = getDmHubAccount(id);
            if (!acc) continue;
            if (acc.ctLoggedIn) {
                results.push({ id, ok: true, skipped: true });
                continue;
            }
            if (!acc.pmLoggedIn) {
                results.push({ id, ok: false, error: `「${acc.name}」私信未登录` });
                continue;
            }
            const r = typeof syncCtLoginFromPm === 'function'
                ? await syncCtLoginFromPm(id, { silent: true })
                : { ok: false, error: 'sync unavailable' };
            results.push({ id, ...r });
        }
        return results;
    }
    window.ensureUtPoolSyncedFromPm = ensureUtPoolSyncedFromPm;

    function updateUtTraceAccSummary() {
        const badge = utGi('utTraceAccBadge');
        const pool = getUtTraceAccountPool();
        if (!pool.length) {
            if (badge) {
                badge.textContent = '未就绪';
                badge.classList.add('is-empty');
                badge.title = '请添加账号并同步私信 Cookie';
            }
            return;
        }
        const ready = pool.filter(id => getDmHubAccount(id)?.ctLoggedIn).length;
        const names = pool.map(id => getDmHubAccount(id)?.name || id).join('、');
        if (badge) {
            badge.textContent = ready === pool.length
                ? `${pool.length} 个已就绪`
                : `${ready}/${pool.length} 已同步`;
            badge.classList.toggle('is-empty', ready === 0);
            badge.title = names;
        }
    }
    window.updateUtTraceAccSummary = updateUtTraceAccSummary;

    function renderUtTraceAccList() {
        const list = utGi('utTraceAccList');
        if (!list) return;
        if (!utTracePool.length) {
            list.innerHTML = '<p class="pm-account-hint" style="margin:0;">暂无留痕账号，点击下方「添加账号」</p>';
            updateUtTraceAccSummary();
            return;
        }
        list.innerHTML = utTracePool.map((row, idx) => {
            const acc = row.accountId ? getDmHubAccount(row.accountId) : null;
            const ctOk = !!acc?.ctLoggedIn;
            const pmOk = !!acc?.pmLoggedIn;
            let statusText = '未同步';
            let statusColor = '#f59e0b';
            if (ctOk) { statusText = '已登'; statusColor = '#16a34a'; }
            else if (pmOk) { statusText = '可同步'; statusColor = '#2563eb'; }
            const opts = pmBuildAccSelectOptions(row.accountId || '');
            const editing = row.accountId && row.accountId === utTraceEditAccountId;
            return `<div class="pm-rotate-row ut-trace-acc-row${editing ? ' pm-rotate-editing' : ''}" data-idx="${idx}" data-account-id="${escapeHtml(row.accountId || '')}">
                <label title="参与并行留痕" style="display:inline-flex;align-items:center;gap:4px;font-size:11px;flex-shrink:0;">
                    <input type="checkbox" class="ut-trace-acc-enable" data-idx="${idx}"${row.enabled !== false ? ' checked' : ''}>
                </label>
                <span class="pm-rotate-order">账号 ${idx + 1}</span>
                <select class="pm-account-select ut-trace-acc-select" data-idx="${idx}">${opts}</select>
                <span class="ut-trace-acc-status" style="font-size:10px;color:${statusColor};flex-shrink:0;">${statusText}</span>
                <button type="button" class="btn btn-ghost btn-small ut-trace-sync-pm-btn" data-idx="${idx}">同步</button>
                <button type="button" class="btn btn-ghost btn-small pm-rotate-config ut-trace-acc-config" data-idx="${idx}"${row.accountId ? '' : ' disabled'}>配置</button>
                <span class="pm-rotate-countdown ut-trace-countdown" data-account-id="${escapeHtml(row.accountId || '')}" data-idx="${idx}" style="display:none;"></span>
                ${utTracePool.length > 1 ? `<button type="button" class="btn btn-ghost btn-small ut-trace-acc-remove" data-idx="${idx}" style="color:#ef4444;">✕</button>` : ''}
            </div>`;
        }).join('');

        list.querySelectorAll('.ut-trace-acc-row').forEach(rowEl => {
            rowEl.addEventListener('click', (e) => {
                if (e.target?.closest?.('select,button,input')) return;
                const accId = rowEl.dataset.accountId;
                if (accId) utTraceSelectForEdit(accId);
            });
        });
        list.querySelectorAll('.ut-trace-acc-enable').forEach(cb => {
            cb.addEventListener('change', () => {
                const idx = parseInt(cb.dataset.idx, 10);
                if (idx >= 0 && idx < utTracePool.length) {
                    utTracePool[idx].enabled = cb.checked;
                    saveUtTracePool();
                    updateUtTraceAccSummary();
                }
            });
        });
        list.querySelectorAll('.ut-trace-acc-select').forEach(sel => {
            sel.dataset.lastVal = sel.value || '';
            sel.addEventListener('change', () => {
                const idx = parseInt(sel.dataset.idx, 10);
                if (idx < 0 || idx >= utTracePool.length) return;
                const newId = sel.value || '';
                const prevVal = sel.dataset.lastVal || '';
                if (newId && utTracePool.some((r, i) => i !== idx && r.accountId === newId)) {
                    alert('该账号已在并行留痕列表中，请勿重复添加');
                    sel.value = prevVal;
                    return;
                }
                if (utTraceEditAccountId === utTracePool[idx].accountId) utTraceEditAccountId = newId;
                utTracePool[idx].accountId = newId;
                sel.dataset.lastVal = newId;
                saveUtTracePool();
                updateUtTraceAccSummary();
                renderUtTraceAccList();
            });
        });
        list.querySelectorAll('.ut-trace-sync-pm-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.dataset.idx, 10);
                const id = utTracePool[idx]?.accountId;
                if (!id) { alert('请先选择账号'); return; }
                btn.disabled = true;
                const oldText = btn.textContent;
                btn.textContent = '…';
                try {
                    const r = typeof syncCtLoginFromPm === 'function' ? await syncCtLoginFromPm(id) : { ok: false };
                    if (!r.ok) alert('同步失败：' + (r.error || '未知错误'));
                } finally {
                    btn.disabled = false;
                    btn.textContent = oldText;
                    renderUtTraceAccList();
                }
            });
        });
        list.querySelectorAll('.ut-trace-acc-config').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.dataset.idx, 10);
                const id = utTracePool[idx]?.accountId;
                if (!id) { alert('请先选择账号'); return; }
                utTraceOpenAccConfig(id);
            });
        });
        list.querySelectorAll('.ut-trace-acc-remove').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.dataset.idx, 10);
                if (idx >= 0 && idx < utTracePool.length) {
                    const removed = utTracePool[idx].accountId;
                    utTracePool.splice(idx, 1);
                    if (utTraceEditAccountId === removed) {
                        utTraceEditAccountId = utTracePool.find(r => r.accountId)?.accountId || '';
                        window.utTraceEditAccountId = utTraceEditAccountId;
                    }
                    saveUtTracePool();
                    renderUtTraceAccList();
                }
            });
        });
        updateUtTraceAccSummary();
        if (typeof pmUpdateRotateCountdowns === 'function') pmUpdateRotateCountdowns();
    }

    function utTracePoolAddSlot() {
        const accounts = loadDmHubAccounts().filter(a => a.loggedIn);
        const used = new Set(utTracePool.map(r => r.accountId).filter(Boolean));
        const next = accounts.find(a => !used.has(a.id));
        const row = normalizeUtTracePoolRow({ accountId: next ? next.id : '', enabled: true });
        utTracePool.push(row);
        saveUtTracePool();
        if (row.accountId) utTraceSelectForEdit(row.accountId);
        else renderUtTraceAccList();
    }

    function pmRestoreUtTemplatesFromStorage() {
        pmInitTemplateList('utAiTemplateList', 'utAiTemplateAdd', ['']);
        pmInitTemplateList('utTemplateList', 'utTemplateAdd', [
            '路过支持一下，内容很不错！',
            '学到了，感谢分享～',
        ]);
    }
    window.pmRestoreUtTemplatesFromStorage = pmRestoreUtTemplatesFromStorage;

    function updateUtFilterWorksPendingTip() {
        const el = utGi('utWfPendingTip');
        if (el) {
            const n = utPreAddWorksStore.size;
            el.textContent = n
                ? `待筛选作品：${n} 条（已本地保存，崩溃可恢复）`
                : '待筛选作品：0 条';
        }
        refreshUtMonitorGroupSelect();
    }

    function parseUtAuthorProfileUrls(text) {
        const items = [];
        const seen = new Set();
        for (const line of String(text || '').split(/[\r\n]+/)) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            const secUid = typeof extractDouyinSecUid === 'function'
                ? extractDouyinSecUid(trimmed)
                : '';
            if (!secUid || seen.has(secUid)) continue;
            seen.add(secUid);
            items.push({ url: 'https://www.douyin.com/user/' + secUid, secUid });
        }
        return items;
    }

    function getUtAuthorCollectMode() {
        const el = utGi('utPreaddAuthorModeSelect');
        return el && el.value === 'api' ? 'api' : 'protocol';
    }

    function getUtAuthorMaxWorksPerAuthor() {
        const el = utGi('utPreaddAuthorLimit');
        const n = el ? parseInt(el.value, 10) : 100;
        if (n === 0) return 0;
        if (n <= 50) return 50;
        if (n >= 200) return 200;
        return 100;
    }

    function getUtAuthorConcurrency() {
        const el = utGi('utPreaddAuthorConcurrency');
        let n = el ? parseInt(el.value, 10) : 1;
        if (!Number.isFinite(n) || n < 1) n = 1;
        if (n > UT_AUTHOR_CONCURRENCY_MAX) n = UT_AUTHOR_CONCURRENCY_MAX;
        return n;
    }

    function utAuthorLog(msg) {
        if (typeof appendBatchCollectLog === 'function') appendBatchCollectLog(msg);
    }

    async function runUtAuthorConcurrencyPool(items, concurrency, workerFn) {
        const list = Array.isArray(items) ? items : [];
        if (!list.length) return;
        const pool = Math.max(1, Math.min(Number(concurrency) || 1, UT_AUTHOR_CONCURRENCY_MAX, list.length));
        let next = 0;
        async function lane(laneIdx) {
            if (laneIdx > 0) await new Promise((resolve) => setTimeout(resolve, 180 * laneIdx));
            while (true) {
                const index = next++;
                if (index >= list.length) return;
                await workerFn(list[index], index, list.length);
            }
        }
        await Promise.all(Array.from({ length: pool }, (_, laneIdx) => lane(laneIdx)));
    }

    function getUtAuthorPublishTimeFilter() {
        const el = utGi('utPreaddAuthorPubSelect');
        const n = el ? parseInt(el.value, 10) : 0;
        return [0, 1, 2, 3].includes(n) ? n : 0;
    }

    function getUtAuthorSortType() {
        const el = utGi('utPreaddAuthorSortSelect');
        const n = el ? parseInt(el.value, 10) : 1;
        return n === 2 ? 2 : 1;
    }

    function describeUtAuthorCollectOpts() {
        const max = getUtAuthorMaxWorksPerAuthor();
        const pubLabels = ['不限', '一天内', '一周内', '半年内'];
        const sortLabels = { 1: '最新发布', 2: '最多点赞' };
        const conc = getUtAuthorConcurrency();
        const concTip = conc > 1 ? ` · 并发${conc}路` : '';
        return `每作者${max > 0 ? max + '条' : '无上限'} · 发布${pubLabels[getUtAuthorPublishTimeFilter()] || '不限'} · ${sortLabels[getUtAuthorSortType()] || '最新发布'}${concTip}`;
    }

    function describeUtAuthorStopReason(reason) {
        const map = {
            'no-more': '已无更多',
            'no-more-empty': '接口已空',
            'reached-target': '达到条数上限',
            'publish-time': '发布时间边界',
            'max-pages': '翻页达上限（可能还有更多）',
            'aborted': '手动停止',
            'page-html': '接口被拒，已用作者主页当前页补上',
            'first-page-fail': '首页失败',
            'page-retry-exhausted': '这一页重试后仍失败，已保留前面的',
            'cursor-stuck': '翻页位置没有前进',
            'page-timeout': '单页超时，已保留已采结果',
            'no-window': '窗口已关闭，已保留已采结果',
        };
        return map[reason] || reason || '';
    }

    function buildUtAuthorPostFetchOpts(secUid) {
        return {
            secUid,
            maxWorks: getUtAuthorMaxWorksPerAuthor(),
            publishTime: getUtAuthorPublishTimeFilter(),
            sortType: getUtAuthorSortType(),
            accountId: (typeof getWorkAccountId === 'function' ? getWorkAccountId() : '') || '',
            keepAbortFlag: true,
        };
    }

    function setUtAuthorPostRunningUI(running) {
        const startBtn = utGi('utStartAuthorPostBtn');
        const stopBtn = utGi('utStopAuthorPostBtn');
        const urlInput = utGi('utAuthorProfileUrl');
        if (startBtn) startBtn.style.display = running ? 'none' : '';
        if (stopBtn) {
            stopBtn.style.display = running ? '' : 'none';
            stopBtn.disabled = false;
            stopBtn.textContent = '停止';
        }
        if (urlInput) urlInput.disabled = running;
        utGi('utPreaddAuthorModeSelect') && (utGi('utPreaddAuthorModeSelect').disabled = running);
        utGi('utPreaddAuthorConcurrency') && (utGi('utPreaddAuthorConcurrency').disabled = running);
        ['utPreaddAuthorLimit', 'utPreaddAuthorPubSelect', 'utPreaddAuthorSortSelect'].forEach(id => {
            const el = utGi(id);
            if (el) el.disabled = running;
        });
    }

    function finishUtAuthorPostQueueUI(reason) {
        const aps = window._utAuthorPostState;
        aps.running = false;
        aps.inFlight = 0;
        _utAuthorPostFastInflight = 0;
        _utAuthorPostProtocolInflight = 0;
        setUtAuthorPostRunningUI(false);
        const count = aps.collected || utPreAddWorksStore.size;
        const total = aps.queueTotal || 1;
        const doneN = aps.okCount + aps.failCount;
        if (reason === 'stopped') {
            setUtBatchProgress(`已停止：完成 ${doneN}/${total} 位作者，共采到 ${count} 个作品`, doneN, total);
        } else if (reason === 'no-window' || reason === 'bad-url') {
            setUtBatchProgress('打开作者主页失败，请检查链接', doneN, total);
            alert('无法打开作者主页，请确认链接格式正确');
        } else {
            const failTip = aps.failCount ? `，失败 ${aps.failCount} 位` : '';
            setUtBatchProgress(`作者采集完成：成功 ${aps.okCount}/${total} 位${failTip}，共 ${count} 个作品`, total, total);
        }
        setTimeout(() => setUtBatchProgress(null), 6000);
    }

    function stopUtAuthorPost() {
        const aps = window._utAuthorPostState;
        if (!aps.running) return;
        aps.stopped = true;
        const accountId = (typeof getWorkAccountId === 'function' ? getWorkAccountId() : '') || '';
        ipcRenderer.send('author-post-fetch-protocol-abort', { accountId });
        ipcRenderer.send('author-post-fetch-fast-abort', { accountId });
        ipcRenderer.send('author-post-stop');
        const stopBtn = utGi('utStopAuthorPostBtn');
        if (stopBtn) {
            stopBtn.disabled = false;
            stopBtn.textContent = '正在停止…';
        }
        setUtBatchProgress('正在停止…', (aps.okCount || 0) + (aps.failCount || 0), aps.queueTotal || 0);
        utAuthorLog('已请求停止，当前这一页结束后就停');
    }

    function refreshUtAuthorPostProgress(tag, extra) {
        const aps = window._utAuthorPostState;
        const total = aps.queueTotal || 1;
        const doneN = (aps.okCount || 0) + (aps.failCount || 0);
        const inflight = aps.inFlight || 0;
        const conc = aps.concurrency || 1;
        const prefix = conc > 1
            ? `并发 ${Math.min(conc, inflight || conc)} 路 · 已完成 ${doneN}/${total}`
            : (tag || `作者 ${doneN + 1}/${total}`);
        setUtBatchProgress(extra ? `${prefix}：${extra}` : prefix, doneN, total);
    }

    async function tryUtAuthorPostFetchFast(secUid) {
        const aps = window._utAuthorPostState;
        _utAuthorPostFastInflight++;
        try {
            const res = await ipcRenderer.invoke('author-post-fetch-fast', buildUtAuthorPostFetchOpts(secUid));
            if (res?.aborted || aps.stopped) {
                utAuthorLog('接口直连采集已手动停止');
                return { done: true, reason: 'stopped' };
            }
            if (res?.ok && res.itemCount > 0) {
                const stopHint = res.stopReason ? `，停因:${describeUtAuthorStopReason(res.stopReason)}` : '';
                const tip = res.tip ? `，${res.tip}` : '';
                utAuthorLog(`接口直连采集完成：共 ${res.itemCount} 个作品（${res.pages || 0} 页，${describeUtAuthorCollectOpts()}${stopHint}${tip}）`);
                aps.collected = utPreAddWorksStore.size;
                return { done: true, reason: 'done' };
            }
            const tip = res?.tip ? `，${res.tip}` : '';
            utAuthorLog(`接口直连未命中（${res?.error || '无数据'}${res?.stopReason ? ' / ' + res.stopReason : ''}）${tip}`);
            return { done: false, noRetry: !!res?.noRetry, tip: res?.tip || '' };
        } catch (e) {
            utAuthorLog(`接口直连异常（${e.message || e}）`);
            return { done: false };
        } finally {
            _utAuthorPostFastInflight = Math.max(0, _utAuthorPostFastInflight - 1);
        }
    }

    async function tryUtAuthorPostFetchProtocol(secUid) {
        const aps = window._utAuthorPostState;
        _utAuthorPostProtocolInflight++;
        try {
            const res = await ipcRenderer.invoke('author-post-fetch-protocol', buildUtAuthorPostFetchOpts(secUid));
            if (res?.aborted || aps.stopped) {
                utAuthorLog('极速采集已手动停止');
                return { done: true, reason: 'stopped' };
            }
            if (res?.ok && res.itemCount > 0) {
                const stopHint = res.stopReason ? `，停因:${describeUtAuthorStopReason(res.stopReason)}` : '';
                const tip = res.tip ? `，${res.tip}` : '';
                utAuthorLog(`极速采集完成：共 ${res.itemCount} 个作品（${res.pages || 0} 页，${describeUtAuthorCollectOpts()}${stopHint}${tip}）`);
                aps.collected = utPreAddWorksStore.size;
                return { done: true, reason: 'done' };
            }
            const tip = res?.tip ? `：${res.tip}` : '';
            utAuthorLog(`极速采集未命中（${res?.error || '无数据'}）${tip}`);
            return { done: false, tip: res?.tip || '' };
        } catch (e) {
            utAuthorLog(`极速采集异常（${e.message || e}）`);
            return { done: false };
        } finally {
            _utAuthorPostProtocolInflight = Math.max(0, _utAuthorPostProtocolInflight - 1);
        }
    }

    async function crawlUtOneAuthor(item, index, total) {
        const aps = window._utAuthorPostState;
        if (aps.stopped || !aps.running) return { reason: 'stopped' };
        aps.inFlight = (aps.inFlight || 0) + 1;
        aps.profileUrl = item.url;
        aps.queueIndex = index;
        const tag = total > 1 ? `作者 ${index + 1}/${total}` : '作者';
        utAuthorLog(`${tag}：开始采集 ${item.secUid.slice(0, 12)}…`);
        try {
            if (getUtAuthorCollectMode() === 'protocol') {
                refreshUtAuthorPostProgress(tag, '极速采集拉取中…');
                const proto = await tryUtAuthorPostFetchProtocol(item.secUid);
                if (aps.stopped || proto.reason === 'stopped') return { reason: 'stopped' };
                if (proto.done) return { reason: 'done' };
                utAuthorLog(proto.tip
                    ? `${tag}：${proto.tip}`
                    : `${tag}：极速采集未命中，已跳过该作者`);
                return { reason: 'fetch-failed' };
            }
            let fast = null;
            let attemptsUsed = 0;
            for (let attempt = 1; attempt <= UT_AUTHOR_FAST_MAX_ATTEMPTS; attempt++) {
                attemptsUsed = attempt;
                refreshUtAuthorPostProgress(
                    tag,
                    attempt === 1 ? '接口直连拉取中…' : `接口直连重试中（第 ${attempt}/${UT_AUTHOR_FAST_MAX_ATTEMPTS} 次）…`
                );
                fast = await tryUtAuthorPostFetchFast(item.secUid);
                if (aps.stopped || fast.reason === 'stopped') return { reason: 'stopped' };
                if (fast.done) return { reason: 'done' };
                if (!aps.running) return { reason: 'stopped' };
                if (fast.noRetry) break;
                if (attempt < UT_AUTHOR_FAST_MAX_ATTEMPTS) {
                    utAuthorLog(`${tag}：接口直连第 ${attempt} 次失败，准备重试…`);
                    await new Promise((resolve) => setTimeout(resolve, 1200 + Math.floor(Math.random() * 1000)));
                }
            }
            utAuthorLog(fast?.noRetry
                ? `${tag}：${fast.tip || '采集未完成，请稍后重试'}`
                : `${tag}：接口直连已重试 ${attemptsUsed} 次仍失败，跳过该作者`);
            return { reason: 'fetch-failed' };
        } finally {
            aps.inFlight = Math.max(0, (aps.inFlight || 1) - 1);
        }
    }

    async function startUtAuthorPostCrawl() {
        if (typeof topWorkAccountUnselected === 'function' && topWorkAccountUnselected()) {
            if (typeof alertPickTopWorkAccount === 'function') return alertPickTopWorkAccount();
            return;
        }
        if (window._batchState?.running) { alert('关键词批量采集进行中，请先停止'); return; }
        if (window._authorPostState?.running) { alert('评论区「指定作者采集」进行中，请先停止'); return; }
        if (window._linkAddState?.running) { alert('链接添加进行中，请先停止'); return; }
        const authors = parseUtAuthorProfileUrls(utGi('utAuthorProfileUrl')?.value);
        if (!authors.length) {
            alert('请至少粘贴一条有效的作者主页链接或用户ID（一行一个）\n例如：https://www.douyin.com/user/MS4wLjABAAAA...\n或直接粘贴：MS4wLjABAAAA...');
            return;
        }
        const aps = window._utAuthorPostState;
        const concurrency = getUtAuthorConcurrency();
        aps.running = true;
        aps.stopped = false;
        aps.authorLabel = '作者主页';
        aps.collected = 0;
        aps.queueIndex = 0;
        aps.queueTotal = authors.length;
        aps.okCount = 0;
        aps.failCount = 0;
        aps.inFlight = 0;
        aps.concurrency = concurrency;
        removeUtPreAddWorksByKeyword('作者主页');
        ipcRenderer.sendSync('author-post-fetch-protocol-reset-abort', {});
        ipcRenderer.sendSync('author-post-fetch-fast-reset-abort', {});
        setUtAuthorPostRunningUI(true);
        if (typeof setBatchCollectLogVisible === 'function') setBatchCollectLogVisible(true);
        const modeLabel = getUtAuthorCollectMode() === 'protocol' ? '极速采集' : '接口模式';
        utAuthorLog(`开始采集 ${authors.length} 位作者（${modeLabel}，${describeUtAuthorCollectOpts()}）…`);
        setUtBatchProgress(`开始采集 ${authors.length} 位作者（${modeLabel}，${describeUtAuthorCollectOpts()}）…`, 0, authors.length);

        let endReason = 'done';
        await runUtAuthorConcurrencyPool(authors, concurrency, async (item, index, total) => {
            if (aps.stopped || !aps.running) {
                endReason = 'stopped';
                return;
            }
            const result = await crawlUtOneAuthor(item, index, total);
            if (!aps.running || result?.reason === 'stopped') {
                endReason = 'stopped';
                return;
            }
            if (result?.reason === 'fetch-failed' || result?.reason === 'no-window' || result?.reason === 'bad-url') {
                aps.failCount++;
                utAuthorLog(`作者 ${index + 1}/${total} 采集失败（${result.reason}），跳过`);
                if (total === 1) endReason = result.reason;
                refreshUtAuthorPostProgress();
                return;
            }
            aps.okCount++;
            aps.collected = utPreAddWorksStore.size;
            utAuthorLog(`作者 ${index + 1}/${total} 完成`);
            refreshUtAuthorPostProgress();
            const remain = total - ((aps.okCount || 0) + (aps.failCount || 0));
            if (!aps.stopped && remain > 0) {
                await new Promise((resolve) => setTimeout(resolve, 800 + Math.floor(Math.random() * 700)));
            }
        });
        if (aps.stopped) endReason = 'stopped';
        utAuthorLog(`本轮结束：成功 ${aps.okCount} 位，失败 ${aps.failCount} 位`);
        finishUtAuthorPostQueueUI(endReason);
    }

    function utSwitchTab(tabId) {
        document.querySelectorAll('#panel-user-trace .lg-tab-bar [data-ut-tab]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.utTab === tabId);
        });
        document.querySelectorAll('#panel-user-trace .ut-tab-pane').forEach(pane => {
            pane.classList.toggle('active', pane.dataset.utTab === tabId);
        });
        if (tabId === 'filter') updateUtFilterWorksPendingTip();
        if (tabId === 'collect') renderUtPreAddWorksTable();
        if (tabId === 'trace') {
            renderUtTraceAccList();
            try { if (typeof renderUtLinkWorksList === 'function') renderUtLinkWorksList(); } catch (e) {}
        }
        if (tabId === 'history') renderUtTraceHistoryPanel();
    }
    window.utSwitchTab = utSwitchTab;

    function bindUserTraceEvents() {
        document.querySelectorAll('#panel-user-trace .lg-tab-bar [data-ut-tab]').forEach(btn => {
            btn.addEventListener('click', () => utSwitchTab(btn.dataset.utTab));
        });
        utGi('utStartAuthorPostBtn')?.addEventListener('click', startUtAuthorPostCrawl);
        utGi('utPreaddBackToUsersBtn')?.addEventListener('click', () => {
            utPreAddViewKw = null;
            utPreAddPageIndex = 0;
            renderUtPreAddWorksTable();
        });
        utGi('utPreaddPagerPrev')?.addEventListener('click', () => {
            if (utPreAddPageIndex <= 0) return;
            utPreAddPageIndex -= 1;
            renderUtPreAddWorksTable();
        });
        utGi('utPreaddPagerNext')?.addEventListener('click', () => {
            utPreAddPageIndex += 1;
            renderUtPreAddWorksTable();
        });
        utGi('utPreaddPageSize')?.addEventListener('change', (event) => {
            const n = parseInt(event.target && event.target.value, 10);
            utPreAddPageSize = Number.isFinite(n) && n > 0 ? n : 20;
            utPreAddPageIndex = 0;
            renderUtPreAddWorksTable();
        });
        utGi('utStopAuthorPostBtn')?.addEventListener('click', stopUtAuthorPost);
        utGi('utVrGoFilter')?.addEventListener('click', () => {
            if (typeof activateAppPanel === 'function') activateAppPanel('user-trace', { utTab: 'filter' });
            else utSwitchTab('filter');
        });
        utGi('utVrClear')?.addEventListener('click', async () => {
            if (utPreAddWorksStore.size) {
                const ok = await showAppConfirm('确定清空全部待筛选作品？');
                if (!ok) return;
            }
            clearUtPreAddWorksStore();
        });
        utGi('utWfToggleMore')?.addEventListener('click', () => {
            const box = utGi('utWfMoreFilters');
            const btn = utGi('utWfToggleMore');
            if (!box) return;
            const show = box.style.display === 'none';
            box.style.display = show ? '' : 'none';
            if (btn) btn.textContent = show ? '收起更多筛选 ▴' : '展开更多筛选 ▾';
        });
        utGi('utWfApplyFilter')?.addEventListener('click', applyUtWorksFilter);
        utGi('utWfResetFilter')?.addEventListener('click', () => {
            ['utWfDescKw', 'utWfAuthorKw', 'utWfLikeMin', 'utWfLikeMax', 'utWfCommentMin', 'utWfCommentMax',
                'utWfCollectMin', 'utWfCollectMax', 'utWfStoreStart', 'utWfStoreEnd', 'utWfPubStart', 'utWfPubEnd']
                .forEach(id => { const el = utGi(id); if (el) el.value = ''; });
        });
        utGi('utWfTransferTrace')?.addEventListener('click', transferUtFilteredToTrace);
        utGi('utWfClearResult')?.addEventListener('click', () => {
            utLastFilteredWorks = [];
            const container = utGi('utWf-results-container');
            const countEl = utGi('utWfResultCount');
            if (container) container.innerHTML = '<div class="vr-empty">请设置筛选条件后点击「开始筛选」</div>';
            if (countEl) countEl.textContent = '';
        });
        utGi('utTraceAddAcc')?.addEventListener('click', utTracePoolAddSlot);
        utGi('utGoFilterImport')?.addEventListener('click', () => utSwitchTab('filter'));
        utGi('utTraceCfgModalClose')?.addEventListener('click', utCloseTraceCfgModal);
        utGi('utTraceCfgModalDone')?.addEventListener('click', utCloseTraceCfgModal);
        utGi('utTraceCfgModalOverlay')?.addEventListener('click', (e) => {
            if (e.target?.id === 'utTraceCfgModalOverlay') utCloseTraceCfgModal();
        });
        utGi('utAccSendImage')?.addEventListener('change', updateUtTraceImageFolderPanelVisibility);
        utGi('utAccLikeCollectOnly')?.addEventListener('change', updateUtTraceCfgModePanels);
        utGi('utHistoryAccFilter')?.addEventListener('change', () => renderUtTraceHistoryPanel());
        utGi('utHistorySearch')?.addEventListener('input', () => renderUtTraceHistoryPanel());
        utGi('utHistoryRefreshBtn')?.addEventListener('click', () => renderUtTraceHistoryPanel({ keepPage: true }));
        utGi('utHistoryClearBtn')?.addEventListener('click', () => clearUtTraceHistory());
        utGi('utHistoryPrev')?.addEventListener('click', () => {
            if (utHistoryPageIndex <= 0) return;
            utHistoryPageIndex--;
            renderUtTraceHistoryPanel({ keepPage: true });
        });
        utGi('utHistoryNext')?.addEventListener('click', () => {
            utHistoryPageIndex++;
            renderUtTraceHistoryPanel({ keepPage: true });
        });
    }

    function initUserTraceOnReady() {
        loadUtPreAddWorksStore();
        loadUtMonitorGroupsData();
        initUtTracePool();
        renderUtPreAddWorksTable();
        updateUtFilterWorksPendingTip();
        bindUserTraceEvents();
        try { renderUtTraceHistoryPanel(); } catch (e) {}
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initUserTraceOnReady);
    } else {
        initUserTraceOnReady();
    }

    window.addEventListener('beforeunload', () => {
        saveUtPreAddWorksStore();
        try { localStorage.setItem(UT_MONITOR_GROUPS_KEY, JSON.stringify(_utMonitorGroupsDataCache || { groups: [] })); } catch (e) {}
        saveUtTracePool();
    });
})();


(function initUtWorkTrace() {
    const $g = id => document.getElementById(id);
    let utIsRunning = false;
    window._utIsRunning = false;
    let utDone = 0;
    let utSourceMode = 'monitor';
    let utLinkWorks = [];
    const utLogs = [];
    const UT_IMAGE_SETTINGS_KEY = 'ut_send_image_settings';

    const utGi = $g;
    const utN = (id, def) => Math.max(1, parseInt(utGi(id)?.value || def, 10));
    const utRand = (min, max) => {
        let lo = Math.floor(min);
        let hi = Math.floor(max);
        if (lo > hi) { const t = lo; lo = hi; hi = t; }
        return Math.floor(Math.random() * (hi - lo + 1)) + lo;
    };
    const utSleep = (ms) => new Promise(r => setTimeout(r, ms));

    function utRenderLogLines() {
        const lines = utGi('utLogLines');
        if (!lines) return;
        if (!utLogs.length) {
            lines.innerHTML = '';
            return;
        }
        lines.innerHTML = utLogs.slice().reverse().map(line => {
            const color = line.includes('✓') ? '#4ade80'
                : (line.includes('✗') || line.includes('⚠')) ? '#f87171'
                : '#a8b4c8';
            return `<div style="color:${color}">${escapeHtml(line)}</div>`;
        }).join('');
        const wrap = utGi('utLogLinesWrap');
        if (wrap) wrap.scrollTop = wrap.scrollHeight;
    }

    function utLog(msg) {
        const now = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        utLogs.unshift(`[${now}] ${msg}`);
        if (utLogs.length > 200) utLogs.pop();
        utRenderLogLines();
    }
    window.utLog = utLog;

    function utOpenLogPanel() {
        utRenderLogLines();
        utGi('utLogModalOverlay')?.classList.add('open');
        const wrap = utGi('utLogLinesWrap');
        if (wrap) wrap.scrollTop = wrap.scrollHeight;
    }

    function utCloseLogPanel() {
        utGi('utLogModalOverlay')?.classList.remove('open');
    }

    function utClearLog() {
        utLogs.length = 0;
        utRenderLogLines();
    }

    function utCopyLog() {
        const lines = utGi('utLogLines');
        if (!lines) return;
        const text = lines.innerText || lines.textContent || '';
        if (!text.trim()) { alert('暂无日志可复制'); return; }
        navigator.clipboard.writeText(text).then(() => {
            const btn = utGi('utLogCopyBtn');
            if (btn) {
                const orig = btn.textContent;
                btn.textContent = '已复制 ✓';
                setTimeout(() => { btn.textContent = orig; }, 2000);
            }
        }).catch(() => alert('复制失败，请手动选中日志复制'));
    }

    function utSetStatus(msg, cls = 'status-info') {
        const el = utGi('utStatus');
        if (!el) return;
        el.textContent = msg;
        el.className = 'status ' + cls;
    }

    function utUpdateCounter(total) {
        // const el = utGi('utCounter');
        // if (el) el.textContent = utIsRunning ? `进度 ${utDone}/${total}` : (utDone ? `已完成 ${utDone} 个` : '');
    }

    function utGetMessage() {
        const useAi = typeof pmGetTplSource === 'function' && pmGetTplSource('uttrace') === 'ai';
        if (useAi && typeof pmAiIsNoRepeatEnabled === 'function' && pmAiIsNoRepeatEnabled()
            && typeof pmAiGetUnusedTemplates === 'function') {
            const unused = pmAiGetUnusedTemplates('uttrace');
            if (!unused.length) return '';
            return unused[Math.floor(Math.random() * unused.length)];
        }
        const listId = useAi ? 'utAiTemplateList' : 'utTemplateList';
        const templates = pmGetTemplatesFromList(listId);
        if (!templates.length) return '';
        return templates[Math.floor(Math.random() * templates.length)];
    }

    function utMarkAiScriptUsedIfNeeded(message) {
        if (typeof pmGetTplSource !== 'function' || pmGetTplSource('uttrace') !== 'ai') return;
        if (typeof pmAiIsNoRepeatEnabled !== 'function' || !pmAiIsNoRepeatEnabled()) return;
        if (typeof pmAiMarkScriptUsed !== 'function') return;
        try { pmAiMarkScriptUsed(message, 'uttrace'); } catch (e) {}
    }

    function utHasSendableTemplates() {
        const useAi = typeof pmGetTplSource === 'function' && pmGetTplSource('uttrace') === 'ai';
        if (useAi && typeof pmAiIsNoRepeatEnabled === 'function' && pmAiIsNoRepeatEnabled()) {
            if (typeof pmAiGetUnusedTemplates === 'function' && pmAiGetUnusedTemplates('uttrace').length) return true;
            try {
                const cat = String(localStorage.getItem('wk_ai_dm_category') || '').trim();
                const prod = String(localStorage.getItem('wk_ai_dm_product') || '').trim();
                return !!(cat && prod);
            } catch (e) {
                return false;
            }
        }
        const listId = useAi ? 'utAiTemplateList' : 'utTemplateList';
        return pmGetTemplatesFromList(listId).length > 0;
    }

    function utLoadImageSettings() {
        try {
            return JSON.parse(localStorage.getItem(UT_IMAGE_SETTINGS_KEY) || '{}');
        } catch (e) {
            return {};
        }
    }

    function utSaveImageSettings() {
        try {
            localStorage.setItem(UT_IMAGE_SETTINGS_KEY, JSON.stringify({
                imageFolder: utGi('utImageFolder')?.value?.trim() || '',
                apiTextMode: !!utGi('utApiTextMode')?.checked,
            }));
        } catch (e) {}
    }

    function utUpdateImageFolderPanel() {
        if (typeof updateUtTraceImageFolderPanelVisibility === 'function') updateUtTraceImageFolderPanelVisibility();
    }

    async function utRefreshImageFolderHint() {
        const hint = utGi('utImageFolderHint');
        const folder = utGi('utImageFolder')?.value?.trim();
        if (!hint) return;
        if (!folder) {
            hint.textContent = '请先选择图片文件夹';
            return;
        }
        try {
            const res = await ipcRenderer.invoke('trace-list-image-folder', folder);
            hint.textContent = res?.count
                ? `当前文件夹共 ${res.count} 张可用图片`
                : '文件夹内暂无可用图片，请放入 png/jpg/jpeg/webp/gif';
        } catch (e) {
            hint.textContent = '';
        }
    }
    window.utRefreshImageFolderHint = utRefreshImageFolderHint;

    async function utInitImageFolderSettings() {
        const saved = utLoadImageSettings();
        const folderInput = utGi('utImageFolder');
        const apiCb = utGi('utApiTextMode');
        if (apiCb && typeof saved.apiTextMode === 'boolean') apiCb.checked = saved.apiTextMode;
        let folder = saved.imageFolder || '';
        if (!folder) {
            try {
                const def = await ipcRenderer.invoke('trace-get-default-image-folder');
                folder = def?.path || '';
            } catch (e) {}
        }
        if (folderInput && folder) folderInput.value = folder;
        if (typeof updateUtTraceImageFolderPanelVisibility === 'function') updateUtTraceImageFolderPanelVisibility();
    }

    function utGetSendImageOpts(accountId) {
        let sendImage = false;
        if (accountId && typeof getUtAccSendCfg === 'function') {
            sendImage = !!getUtAccSendCfg(accountId).sendImage;
        } else {
            const pool = (typeof window !== 'undefined' && window.utTracePool) || [];
            sendImage = pool.some(r => r.enabled !== false && r.accountId
                && typeof getUtAccSendCfg === 'function'
                && !!getUtAccSendCfg(r.accountId).sendImage);
        }
        const saved = utLoadImageSettings();
        const folder = utGi('utImageFolder')?.value?.trim() || saved.imageFolder || '';
        return { sendImage, imageFolder: folder };
    }

    /** 强制纯 JS 点击发评（不再走接口） */
    function utUseApiTextMode() {
        return false;
    }

    function utSetRunning(on) {
        utIsRunning = on;
        window._utIsRunning = !!on;
        const startBtn = utGi('utStart');
        const stopBtn = utGi('utStop');
        if (startBtn) startBtn.style.display = on ? 'none' : '';
        if (stopBtn) stopBtn.style.display = on ? '' : 'none';
    }

    function utStopTrace(msg) {
        utIsRunning = false;
        window._utIsRunning = false;
        try { ipcRenderer.send('trace-comment-stop'); } catch (_) {}
        utSetRunning(false);
        if (typeof clearTraceAccountCountdowns === 'function') {
            clearTraceAccountCountdowns(getUtTraceAccountPool);
        }
        if (msg) utSetStatus(msg, 'status-error');
    }

    function syncUtLinkSelectionFromDom() {
        document.querySelectorAll('#utLinkWorksList .ut-link-work-cb').forEach(cb => {
            const i = Number(cb.dataset.idx);
            if (!Number.isFinite(i) || !utLinkWorks[i]) return;
            utLinkWorks[i].selected = !!cb.checked;
        });
    }

    function renderUtLinkWorksList(opts = {}) {
        const listEl = utGi('utLinkWorksList');
        const hintEl = utGi('utLinkWorksHint');
        if (!listEl) return;
        syncUtLinkSelectionFromDom();
        if (hintEl) hintEl.textContent = `共 ${utLinkWorks.length} 个`;
        if (!opts.keepPage) utLinkWorksPageIndex = 0;
        const pageMeta = utUpdatePagerUi({
            pagerId: 'utLinkWorksPager',
            infoId: 'utLinkWorksPagerInfo',
            prevId: 'utLinkWorksPrev',
            nextId: 'utLinkWorksNext',
            sizeId: 'utLinkWorksPageSize',
            pageIndex: utLinkWorksPageIndex,
            pageSize: utLinkWorksPageSize,
            total: utLinkWorks.length,
        });
        utLinkWorksPageIndex = pageMeta.pageIndex;
        if (!utLinkWorks.length) {
            listEl.innerHTML = '<div class="bl-monitor-empty">请粘贴链接后点击「解析并加入列表」</div>';
            return;
        }
        const start = utLinkWorksPageIndex * utLinkWorksPageSize;
        const pagePairs = utLinkWorks
            .map((w, i) => ({ w, i }))
            .slice(start, start + utLinkWorksPageSize);
        listEl.innerHTML = pagePairs.map(({ w, i }) => {
            const fullDesc = String(w.desc || w.awemeId || '无标题');
            const traced = typeof hasUtTracedWork === 'function' && hasUtTracedWork(w.awemeId);
            const maxLen = traced ? 22 : 50;
            const desc = fullDesc.length > maxLen ? fullDesc.slice(0, maxLen) + '…' : fullDesc;
            return `<label class="dm-user-item ut-trace-work-item${traced ? ' is-traced' : ''}">
                <input type="checkbox" class="ut-link-work-cb" data-idx="${i}" ${w.selected !== false ? 'checked' : ''}>
                <span class="ut-trace-work-title" title="${escapeHtml(fullDesc)}">${escapeHtml(desc)}</span>
                ${traced ? '<span class="ut-work-traced-badge" title="已有账号留痕过">已留痕</span>' : ''}
            </label>`;
        }).join('');
    }
    window.renderUtLinkWorksList = renderUtLinkWorksList;

    function getUtWorkQueue() {
        syncUtLinkSelectionFromDom();
        const entries = utLinkWorks
            .filter(w => w.selected !== false)
            .map(w => ({
                awemeId: w.awemeId,
                isNote: !!w.isNote,
                desc: w.desc || w.awemeId,
            }));
        if (!entries.length) return { error: '请先在「筛选作品」转入并勾选至少一个作品' };
        return { entries };
    }

    async function utWaitCaptchaIfNeeded(accountId) {
        try {
            const accOpts = accountId ? (buildUtAccIpcOpts(accountId) || {}) : {};
            // 验证码之外，顺手也查一下掉登录——两者性质不同（一个是滑块，一个是要重新扫码），
            // 但对留痕来说都得先停手，不查的话会一直对着登录框空转
            const loginChk = await ipcRenderer.invoke('check-douyin-login-required', accOpts).catch(() => null);
            if (loginChk?.needLogin) {
                const accName = accountId ? (getDmHubAccount(accountId)?.name || accountId) : '工作账号';
                utLog(`⚠ [${accName}] 检测到掉登录，本账号本轮留痕已跳过，请到「账号运行与监控」重新登录`);
                return false;
            }
            const chk = await ipcRenderer.invoke('check-douyin-captcha', accOpts);
            if (!chk?.visible) return true;
            const accName = accountId ? (getDmHubAccount(accountId)?.name || accountId) : '工作账号';
            utLog(`⚠ [${accName}] 检测到验证码，请完成滑块…`);
            utSetStatus('等待手动完成验证码…', 'status-info');
            if (accountId) {
                await ipcRenderer.invoke('trace-focus-account-browser', { ...accOpts, visible: true }).catch(() => {});
            } else if (ensureWorkAccountOrWarn()) {
                await ipcRenderer.invoke('work-account-open-browser', { visible: true });
            }
            const ok = await ipcRenderer.invoke('wait-captcha-cleared');
            if (!ok?.ok) {
                utLog('✗ 验证码等待超时，已停止');
                utStopTrace('验证码未完成');
                return false;
            }
            return true;
        } catch (e) {
            return true;
        }
    }

    async function utProcessOneWork(entry, index, total, accountId, accOpts, captchaRetry = 0) {
        const { awemeId, isNote, desc } = entry;
        const label = `${index + 1}/${total}`;
        const accName = accountId ? (getDmHubAccount(accountId)?.name || accountId) : '工作账号';
        const accPrefix = accountId ? `[${accName}] ` : '';
        const ipcAcc = accOpts || (accountId ? buildUtAccIpcOpts(accountId) : null) || {};
        const _utAccCfgEarly = typeof getUtAccSendCfg === 'function' ? getUtAccSendCfg(accountId) : {};
        const likeCollectOnly = !!_utAccCfgEarly.likeCollectOnly;
        let message = '';
        let msgLabel = '';
        if (!likeCollectOnly) {
            if (typeof pmGetTplSource === 'function' && pmGetTplSource('uttrace') === 'ai'
                && typeof pmAiEnsureUnusedReady === 'function') {
                const ready = await pmAiEnsureUnusedReady(utLog, 'uttrace');
                if (!ready) {
                    utStopTrace('AI 话术已用完且自动生成失败，请检查类目/产品后重试');
                    return false;
                }
            }
            message = utGetMessage();
            if (message && typeof pmExpandContentVars === 'function') {
                message = pmExpandContentVars(message, {
                    nickname: entry.authorName || entry.nickname || entry.authorNickname || '',
                    authorName: entry.authorName || entry.authorNickname || '',
                    awemeTitle: desc,
                    title: desc,
                });
            }
            if (!message) {
                utStopTrace('请至少添加一条留痕话术');
                return false;
            }
            msgLabel = `评论「${message.slice(0, 48)}${message.length > 48 ? '…' : ''}」`;
        }

        const workLabel = `作品「${(desc || awemeId || '').slice(0, 36)}${(desc || '').length > 36 ? '…' : ''}」`;
        const idHint = awemeId ? `（ID ${awemeId}）` : '';

        // —— 纯 JS：沉浸打开 + 点占位 + 输入话术 + 点发送（接口模式已停用）——
        if (false && utUseApiTextMode()) {
            utLog(`${accPrefix}→ [${label}] 接口发评 ${workLabel}${idHint}`);
            utLog(`${accPrefix}  · 将发送 ${msgLabel}`);
            utSetStatus(`${accPrefix}接口留痕 ${label}…`, 'status-info');
            if (!await utWaitCaptchaIfNeeded(accountId)) return false;
            if (!utIsRunning) return false;

            const waitSec = utRand(utN('utMinWait', 1), utN('utMaxWait', 3));
            if (waitSec > 0) {
                utLog(`${accPrefix}  → 等待 ${waitSec}s…`);
                await utSleep(waitSec * 1000);
            }
            if (!utIsRunning) return false;

            utLog(`${accPrefix}  → 正在接口发送：${workLabel} · ${msgLabel}`);
            let sendRes;
            try {
                sendRes = await ipcRenderer.invoke('trace-post-comment-api', {
                    message,
                    awemeId,
                    isNote: !!isNote,
                    ...ipcAcc,
                });
            } catch (e) {
                sendRes = { ok: false, error: e.message };
            }

            if (!utIsRunning || sendRes?.aborted) return false;
            if (sendRes?.ok) {
                utDone++;
                utUpdateCounter(total);
                try {
                    const acc = accountId ? getDmHubAccount(accountId) : null;
                    recordUtTraceSuccess({
                        awemeId,
                        workDesc: desc,
                        message,
                        withImage: false,
                        source: utSourceMode,
                        accountId: accountId || '',
                        accountName: acc?.name || '',
                        viaApi: true,
                    });
                } catch (e) {}
                utLog(`${accPrefix}  ✓ 已发送 ${workLabel} · ${msgLabel}${sendRes.commentId ? `（cid ${sendRes.commentId}）` : ''}`);
                return true;
            }

            // status_8 / 登录态曾被清（已自动回写）：改走 UI 发评，不再要求重新登录
            const needUiFallback = sendRes?.status_code === 8
                || sendRes?.status_code === '8'
                || sendRes?.restoredLogin
                || /status_8|签名|风控|登录态曾被清|已自动回写/.test(String(sendRes?.error || ''));
            if (needUiFallback) {
                utLog(`${accPrefix}  ⚠ 接口未成功（${sendRes?.error || 'status_8'}）：${workLabel} · ${msgLabel}`);
                if (sendRes?.restoredLogin) {
                    utLog(`${accPrefix}  ✓ 登录态已被自动回写，改用页面发评继续`);
                } else {
                    utLog(`${accPrefix}  → 改用页面 UI 发评…`);
                }
                try {
                    const openRes = await ipcRenderer.invoke('trace-open-work', {
                        awemeId, isNote, background: true, ...ipcAcc,
                        ...(typeof getUtAccSendCfg === 'function' ? {
                            likeChance: getUtAccSendCfg(accountId).likeChance || 0,
                            collectChance: getUtAccSendCfg(accountId).collectChance || 0,
                            followChance: getUtAccSendCfg(accountId).followChance || 0,
                        } : {}),
                    });
                    if (!utIsRunning) return false;
                    if (openRes?.ok) {
                        const waitSec2 = utRand(2, 4);
                        await utSleep(waitSec2 * 1000);
                        if (!utIsRunning) return false;
                        const uiRes = await ipcRenderer.invoke('trace-post-work-comment', {
                            message,
                            sendImage: !!(utGetSendImageOpts(accountId).sendImage && utGetSendImageOpts(accountId).imageFolder),
                            imageFolder: utGetSendImageOpts(accountId).imageFolder || '',
                            awemeId,
                            ...ipcAcc,
                        });
                        if (!utIsRunning || uiRes?.aborted) return false;
                        if (uiRes?.ok) {
                            utDone++;
                            utUpdateCounter(total);
                            try {
                                const acc = accountId ? getDmHubAccount(accountId) : null;
                                recordUtTraceSuccess({
                                    awemeId,
                                    workDesc: desc,
                                    message,
                                    withImage: !!(utGetSendImageOpts(accountId).sendImage && utGetSendImageOpts(accountId).imageFolder),
                                    source: utSourceMode,
                                    accountId: accountId || '',
                                    accountName: acc?.name || '',
                                    viaApi: false,
                                });
                            } catch (e) {}
                            utLog(`${accPrefix}  ✓ UI 回退成功：${workLabel} · ${msgLabel}`);
                            return true;
                        }
                        utLog(`${accPrefix}  ✗ UI 回退失败：${workLabel} · ${msgLabel} → ${uiRes?.error || '未知错误'}`);
                        return true;
                    }
                    utLog(`${accPrefix}  ✗ 回退打开失败：${workLabel} → ${openRes?.msg || openRes?.error || '未知'}`);
                } catch (e) {
                    utLog(`${accPrefix}  ✗ 回退异常：${e.message || e}`);
                }
                return true;
            }

            utLog(`${accPrefix}  ✗ 接口发评失败：${workLabel} · ${msgLabel} → ${sendRes?.error || '未知错误'}${sendRes?.status_code != null ? `（status ${sendRes.status_code}）` : ''}`);
            return true;
        }

        // —— 沉浸打开 + 纯 JS 点占位/输入/发送 ——
        utLog(`${accPrefix}→ [${label}] 沉浸打开 ${workLabel}${idHint}${likeCollectOnly ? '（仅点赞收藏）' : ''}`);
        if (!likeCollectOnly) utLog(`${accPrefix}  · 将发送 ${msgLabel}`);
        utSetStatus(`${accPrefix}正在处理 ${label}…`, 'status-info');

        const openBg = { background: true, ...ipcAcc };
        const _utOpenEngage = (() => {
            const c = typeof getUtAccSendCfg === 'function' ? getUtAccSendCfg(accountId) : {};
            return {
                likeChance: c.likeChance || 0,
                collectChance: c.collectChance || 0,
                followChance: c.followChance || 0,
                skipComment: !!c.likeCollectOnly,
            };
        })();
        const OPEN_CLIENT_TIMEOUT_MS = 36000;
        let openRes = null;
        try {
            const openInvoke = () => ipcRenderer.invoke('trace-open-work', {
                awemeId, isNote, ...openBg, ..._utOpenEngage,
            });
            const withClientTimeout = (p, ms) => Promise.race([
                p,
                new Promise((resolve) => setTimeout(() => resolve({
                    ok: false, error: 'timeout', timedOut: true,
                    msg: `打开作品超时（前端 ${Math.round(ms / 1000)}s）`,
                }), ms)),
            ]);

            openRes = await withClientTimeout(openInvoke(), OPEN_CLIENT_TIMEOUT_MS);
            if (!utIsRunning) return false;
            if (openRes?.captcha || openRes?.error === 'captcha') {
                if (captchaRetry >= 3) {
                    utLog(`${accPrefix}  ⚠ 多次触发验证码仍未通过，跳过本作品`);
                    return true;
                }
                if (!await utWaitCaptchaIfNeeded(accountId)) return false;
                if (!utIsRunning) return false;
                return utProcessOneWork(entry, index, total, accountId, accOpts, captchaRetry + 1);
            }
            if (!openRes?.ok && !openRes?.timedOut) {
                utLog(`${accPrefix}  → 重试打开…`);
                await utSleep(1200);
                openRes = await withClientTimeout(
                    ipcRenderer.invoke('trace-open-work', {
                        awemeId, isNote, retry: true, ...openBg, ..._utOpenEngage,
                    }),
                    OPEN_CLIENT_TIMEOUT_MS
                );
            }
            if (!utIsRunning) return false;
            if (!openRes?.ok) {
                if (openRes?.timedOut) {
                    utLog(`${accPrefix}  ⚠ 打开作品卡住超时，放回队列让其他账号重试`);
                    return 'requeue';
                }
                const openFails = (entry.__openFailCount || 0) + 1;
                entry.__openFailCount = openFails;
                if (openRes?.error === 'immersive-failed' && openFails <= 2) {
                    utLog(`${accPrefix}  ⚠ 打开失败：${openRes?.msg || '作品未真正打开'}（第${openFails}次），放回队列重试`);
                    return 'requeue';
                }
                utLog(`${accPrefix}  ⚠ 打开作品失败：${openRes?.msg || openRes?.error || '未知错误'}，跳过`);
                return true;
            }

            if (openRes?.liked || openRes?.collected || openRes?.followed) {
                const acts = [openRes.liked && '点赞', openRes.collected && '收藏', openRes.followed && '关注'].filter(Boolean).join('、');
                utLog(`${accPrefix}  · 随机互动：${acts}`);
            }
            if (likeCollectOnly) {
                utLog(`${accPrefix}  · 作品已打开，跳过评论区（仅点赞收藏模式）`);
            } else {
                const tabHint = openRes?.commentTabActive ? '评论区已展开' : '评论区展开中';
                utLog(`${accPrefix}  · 作品已打开并已按 X（${tabHint}），准备发评…`);
                if (!openRes?.commentTabActive) {
                    utLog(`${accPrefix}  ⚠ 打开结果异常：评论区未确认展开，仍继续尝试发送`);
                }
            }
        } catch (e) {
            utLog(`${accPrefix}  ⚠ 打开异常：${e.message || e}，放回队列重试`);
            return 'requeue';
        }

        const _utAccCfg = typeof getUtAccSendCfg === 'function' ? getUtAccSendCfg(accountId) : {};
        const waitSec = utRand(_utAccCfg.minWait ?? 3, _utAccCfg.maxWait ?? 6);
        if (likeCollectOnly) {
            utLog(`${accPrefix}  → 等待 ${waitSec}s 后完成互动…`);
            await utSleep(waitSec * 1000);
            if (!utIsRunning) return false;
            utDone++;
            utUpdateCounter(total);
            try {
                const acc = accountId ? getDmHubAccount(accountId) : null;
                recordUtTraceSuccess({
                    awemeId,
                    workDesc: desc,
                    message: '(仅点赞收藏)',
                    withImage: false,
                    source: utSourceMode,
                    accountId: accountId || '',
                    accountName: acc?.name || '',
                    viaApi: false,
                    likeCollectOnly: true,
                });
                if (typeof window.utRl_record === 'function') window.utRl_record(accountId);
            } catch (e) {}
            const acts = [openRes?.liked && '点赞', openRes?.collected && '收藏', openRes?.followed && '关注'].filter(Boolean);
            utLog(`${accPrefix}  ✓ 已完成 ${workLabel}${acts.length ? ` · ${acts.join('、')}` : ' · 未触发随机互动'}`);
            return true;
        }

        utLog(`${accPrefix}  → 等待 ${waitSec}s 后开始留痕…`);
        await utSleep(waitSec * 1000);
        if (!utIsRunning) return false;
        if (!await utWaitCaptchaIfNeeded(accountId)) return false;

        utLog(`${accPrefix}  → 发评：点输入框 → 逐字输入 → Enter · ${workLabel} · ${msgLabel}`);
        let sendRes;
        const imgOpts = utGetSendImageOpts(accountId);
        try {
            sendRes = await ipcRenderer.invoke('trace-post-work-comment', {
                message,
                sendImage: !!(imgOpts.sendImage && imgOpts.imageFolder),
                imageFolder: imgOpts.imageFolder || '',
                awemeId,
                ...ipcAcc,
            });
        } catch (e) {
            sendRes = { ok: false, error: e.message };
        }

        if (!utIsRunning || sendRes?.aborted) return false;
        if (sendRes?.ok) {
            utDone++;
            utUpdateCounter(total);
            try {
                const acc = accountId ? getDmHubAccount(accountId) : null;
                recordUtTraceSuccess({
                    awemeId,
                    workDesc: desc,
                    message,
                    withImage: !!(imgOpts.sendImage && imgOpts.imageFolder),
                    source: utSourceMode,
                    accountId: accountId || '',
                    accountName: acc?.name || '',
                    viaApi: false,
                });
            } catch (e) {}
            utLog(`${accPrefix}  ✓ 已发送 ${workLabel} · ${msgLabel}`);
            return true;
        }
        utLog(`${accPrefix}  ✗ 发评失败：${workLabel} · ${msgLabel} → ${sendRes?.error || '未知错误'}`);
        return true;
    }

    async function runUtTraceWorker(accountId, queue, stats) {
        const accName = getDmHubAccount(accountId)?.name || accountId;
        const accOpts = buildUtAccIpcOpts(accountId);
        if (!accOpts) {
            utLog(`✗ [${accName}] 账号无效或未登录，跳过`);
            return { processed: 0, done: 0 };
        }
        const _utWorkerCfg = typeof getUtAccSendCfg === 'function' ? getUtAccSendCfg(accountId) : {};
        const skipCommented = _utWorkerCfg.skipCommented !== false;
        let localDone = 0;

        while (utIsRunning) {
            if (window._accountAttentionSkipSet?.has(accountId)) {
                utLog(`[${accName}] 账号异常，本账号已跳过，其余账号继续留痕`);
                break;
            }
            const claimed = ctClaimNextWork(queue);
            if (!claimed) {
                utLog(`[${accName}] 本队列为空，结束`);
                break;
            }

            const { entry, id, idx, total, isRetry } = claimed;
            const label = `${idx + 1}/${total}${isRetry ? '·重试' : ''}`;

            if (skipCommented && typeof hasUtTracedWork === 'function' && hasUtTracedWork(id)) {
                stats.skipped = (stats.skipped || 0) + 1;
                ctReleaseWorkClaim(queue, id);
                utLog(`[${accName}] → [${label}] 已有账号留痕过，跳过「${entry.desc || id}」`);
                continue;
            }

            if (typeof window.utRl_check === 'function') {
                const rl = window.utRl_check(accountId);
                if (!rl.ok) {
                    if (rl.reason === 'daily') {
                        utLog(`[${accName}] 已达今日留痕上限（${rl.dailyCount}/${rl.dLimit}），本账号结束`);
                        break;
                    }
                    if (rl.reason === 'hourly') {
                        const waitSec = Math.max(1, Math.ceil((rl.waitMs || 60000) / 1000));
                        utLog(`[${accName}] 已达每小时上限（${rl.hourlyCount}/${rl.hLimit}），等待 ${waitSec}s…`);
                        if (typeof traceSleepHourlyWait === 'function') {
                            await traceSleepHourlyWait(accountId, rl.waitMs || 60000, () => utIsRunning);
                        } else {
                            await utSleep(rl.waitMs || 60000);
                        }
                        continue;
                    }
                }
            }

            if (!await utWaitCaptchaIfNeeded(accountId)) break;

            const ok = await utProcessOneWork(entry, idx, total, accountId, accOpts);
            if (!utIsRunning) {
                ctFailWorkClaim(queue, id);
                break;
            }

            if (ok === 'requeue') {
                ctFailWorkClaim(queue, id);
                ctRequeueWork(queue, entry);
                utLog(`[${accName}] [${label}] 已放回队尾，本账号继续领取下一个`);
                await utSleep(1500);
                continue;
            }

            if (ok) {
                ctReleaseWorkClaim(queue, id);
                localDone++;
            } else {
                ctFailWorkClaim(queue, id);
                ctRequeueWork(queue, entry);
                utLog(`[${accName}] [${label}] 处理中断，已放回队尾待重试`);
                break;
            }

            if (!utIsRunning) break;
            if (typeof traceSleepSendInterval === 'function') {
                await traceSleepSendInterval(
                    accountId,
                    _utWorkerCfg.minInterval,
                    _utWorkerCfg.maxInterval,
                    () => utIsRunning,
                    (gapMin) => utLog(`[${accName}]   → 发送间隔 ${gapMin} 分钟…`)
                );
            }
        }

        if (localDone > 0) {
            utLog(`[${accName}] 本账号共成功留痕 ${localDone} 个作品`);
        }
        return { done: localDone };
    }

    async function utRunLoop() {
        const pack = getUtWorkQueue();
        if (pack.error) {
            utSetStatus(pack.error, 'status-error');
            utLog(`✗ ${pack.error}`);
            utSetRunning(false);
            return;
        }
        const { entries } = pack;
        const accountPool = getUtTraceAccountPool();
        if (!accountPool.length) {
            utSetStatus('请先配置并行留痕账号并用 Cookie 登录', 'status-error');
            utLog('✗ 没有可用的留痕 Cookie 已登录账号');
            utSetRunning(false);
            return;
        }

        const payloads = accountPool.map(id => buildCtAccountPayload(id)).filter(p => !p.error);
        if (!payloads.length) {
            utSetStatus('并行留痕账号均未 Cookie 登录，请先在配置里完成留痕 Cookie 登录', 'status-error');
            utLog('✗ 并行留痕账号均未 Cookie 登录');
            utSetRunning(false);
            return;
        }

        utDone = 0;
        utUpdateCounter(entries.length);
        const accNames = payloads.map(p => p.accountName || p.accountId).join('、');
        const dupN = utCountDuplicateTraceAccounts();
        const parallelHint = payloads.length > 1 ? `，${payloads.length} 账号并行抢单` : '';
        const modeHint = '逐字输入发评';
        utLog(`== 开始留痕评论，共 ${entries.length} 个作品${parallelHint}（${modeHint}，后台运行）==`);
        if (dupN > 0) utLog(`⚠ 已忽略 ${dupN} 个重复的并行留痕账号（同一账号只保留 1 个）`);
        {
            const skipAccounts = payloads.filter(p => (typeof getUtAccSendCfg === 'function' ? getUtAccSendCfg(p.accountId).skipCommented !== false : true));
            if (skipAccounts.length) {
                const tracedN = entries.filter(e => {
                    const id = String(e.awemeId || e.id || '');
                    return id && hasUtTracedWork(id);
                }).length;
                if (tracedN > 0) {
                    utLog(`ℹ ${skipAccounts.length} 个账号已开启「跳过已留痕」：队列中约 ${tracedN} 个作品已有留痕记录（任一账号留过即跳过）`);
                } else {
                    utLog(`ℹ ${skipAccounts.length} 个账号已开启「跳过已留痕作品」`);
                }
            } else {
                utLog('⚠ 所有账号均未开启「跳过已留痕作品」，可能对同一作品重复留痕');
            }
        }
        utLog(`留痕账号：${accNames}`);
        utSetStatus(`留痕进行中 0/${entries.length}…`, 'status-info');

        try { ipcRenderer.send('trace-comment-reset-abort'); } catch (_) {}
        let sess = null;
        try {
            sess = await ipcRenderer.invoke('trace-start-session', { accounts: payloads });
        } catch (e) {
            console.warn('[留痕] 启动账号浏览器失败', e);
            utLog(`✗ 启动留痕专窗异常：${e.message || e}`);
            utSetRunning(false);
            return;
        }
        const boot = typeof window.applyTraceSessionBootResult === 'function'
            ? window.applyTraceSessionBootResult(sess, payloads, utLog)
            : { ok: true, active: payloads };
        if (!boot.ok) {
            utSetStatus('留痕专窗未能启动，请重试', 'status-error');
            utSetRunning(false);
            try { ipcRenderer.send('trace-comment-end-session'); } catch (_) {}
            return;
        }
        const runPayloads = boot.active && boot.active.length ? boot.active : payloads;

        _utWorkQueue = ctCreateWorkQueue(entries);
        const stats = { skipped: 0 };

        try {
            if (runPayloads.length === 1) {
                await runUtTraceWorker(runPayloads[0].accountId, _utWorkQueue, stats);
            } else {
                const workers = runPayloads.map(p => runUtTraceWorker(p.accountId, _utWorkQueue, stats));
                await Promise.all(workers);
            }

            if (stats.skipped > 0) utLog(`（本次跳过 ${stats.skipped} 个已留痕作品）`);

            if (utIsRunning) {
                utUpdateCounter(entries.length);
                utLog(`== 留痕完成，成功处理 ${utDone}/${entries.length} 个作品 ==`);
                utSetStatus(`留痕完成 ${utDone}/${entries.length}`, 'status-success');
            }
        } finally {
            _utWorkQueue = null;
            utSetRunning(false);
            try { ipcRenderer.send('trace-comment-end-session'); } catch (_) {}
            // 兜底：再对池内账号发一次立即释放（主进程 end-session 会直接关留痕专窗）
            for (const p of runPayloads) {
                try {
                    await ipcRenderer.invoke('browser-release-busy', {
                        accountId: p.accountId,
                        role: 'ct',
                        force: true,
                        immediate: true,
                        delayMs: 0,
                    });
                } catch (e) {}
            }
        }
    }

    utGi('utLinkSelectAll')?.addEventListener('click', () => {
        syncUtLinkSelectionFromDom();
        utLinkWorks.forEach(w => { w.selected = true; });
        renderUtLinkWorksList({ keepPage: true });
    });
    utGi('utLinkSelectNone')?.addEventListener('click', () => {
        syncUtLinkSelectionFromDom();
        utLinkWorks.forEach(w => { w.selected = false; });
        renderUtLinkWorksList({ keepPage: true });
    });
    utGi('utLinkClear')?.addEventListener('click', () => {
        if (utIsRunning) return;
        utLinkWorks = [];
        renderUtLinkWorksList();
    });
    utGi('utLinkWorksPrev')?.addEventListener('click', () => {
        if (utLinkWorksPageIndex <= 0) return;
        syncUtLinkSelectionFromDom();
        utLinkWorksPageIndex--;
        renderUtLinkWorksList({ keepPage: true });
    });
    utGi('utLinkWorksNext')?.addEventListener('click', () => {
        syncUtLinkSelectionFromDom();
        utLinkWorksPageIndex++;
        renderUtLinkWorksList({ keepPage: true });
    });
    utGi('utLinkWorksPageSize')?.addEventListener('change', (e) => {
        syncUtLinkSelectionFromDom();
        utLinkWorksPageSize = Math.max(20, Math.min(100, parseInt(e.target.value, 10) || 20));
        utLinkWorksPageIndex = 0;
        renderUtLinkWorksList({ keepPage: true });
    });
    document.getElementById('utLinkWorksList')?.addEventListener('change', (e) => {
        if (e.target?.classList?.contains('ut-link-work-cb')) syncUtLinkSelectionFromDom();
    });

    utGi('utStart')?.addEventListener('click', async () => {
        if (utIsRunning) return;
        // 启动前：对已选账号若留痕未登但私信已登，自动从私信同步 Cookie
        const pendingIds = utTracePool
            .filter(r => r.enabled !== false && r.accountId)
            .map(r => r.accountId)
            .filter((id, i, arr) => arr.indexOf(id) === i);
        const needSync = pendingIds.filter(id => {
            const a = getDmHubAccount(id);
            return a && !a.ctLoggedIn && a.pmLoggedIn;
        });
        if (needSync.length) {
            utSetStatus(`正在从私信同步 ${needSync.length} 个账号的 Cookie…`, 'status-info');
            await ensureUtPoolSyncedFromPm(needSync);
        }
        const accountPool = getUtTraceAccountPool();
        if (!accountPool.length) {
            const hasPmOnly = pendingIds.some(id => {
                const a = getDmHubAccount(id);
                return a && a.pmLoggedIn && !a.ctLoggedIn;
            });
            const hasNoPm = pendingIds.some(id => {
                const a = getDmHubAccount(id);
                return a && !a.pmLoggedIn;
            });
            if (hasNoPm) {
                utSetStatus('请先在「私信登录」完成 Cookie 直登，再同步到留痕', 'status-error');
            } else if (hasPmOnly) {
                utSetStatus('私信 Cookie 同步失败，请在并行账号里点「同步私信Cookie」', 'status-error');
            } else {
                utSetStatus('请先配置并行留痕账号，并同步私信 Cookie', 'status-error');
            }
            return;
        }
        if (utTraceNeedsCommentTemplates() && !utHasSendableTemplates()) {
            utSetStatus(
                (typeof pmGetTplSource === 'function' && pmGetTplSource('uttrace') === 'ai')
                    ? '请先在 AI 话术库生成/添加话术，或填写类目与产品以便自动生成'
                    : '请至少添加一条留痕话术',
                'status-error'
            );
            return;
        }
        const pack = getUtWorkQueue();
        if (pack.error) {
            utSetStatus(pack.error, 'status-error');
            return;
        }
        const imgOpts = utGetSendImageOpts();
        if (imgOpts.sendImage) {
            if (!imgOpts.imageFolder) {
                utSetStatus('已勾选发送图片，请先选择图片文件夹', 'status-error');
                return;
            }
            try {
                const listRes = await ipcRenderer.invoke('trace-list-image-folder', imgOpts.imageFolder);
                if (!listRes?.count) {
                    utSetStatus('图片文件夹内没有可用图片', 'status-error');
                    return;
                }
            } catch (e) {
                utSetStatus('无法读取图片文件夹', 'status-error');
                return;
            }
        }
        utSaveImageSettings();
        utLogs.length = 0;
        utRenderLogLines();
        utSetRunning(true);
        await utRunLoop();
    });

    utGi('utStop')?.addEventListener('click', () => {
        utIsRunning = false;
        window._utIsRunning = false;
        try { ipcRenderer.send('trace-comment-stop'); } catch (_) {}
        utLog('== 用户手动停止 ==');
        utSetStatus('已停止', 'status-info');
        utSetRunning(false);
    });

    utGi('utOpenLogBtn')?.addEventListener('click', () => utOpenLogPanel());
    utGi('utLogModalClose')?.addEventListener('click', () => utCloseLogPanel());
    utGi('utLogCloseBtn')?.addEventListener('click', () => utCloseLogPanel());
    utGi('utLogClearBtn')?.addEventListener('click', () => utClearLog());
    utGi('utLogCopyBtn')?.addEventListener('click', () => utCopyLog());
    utGi('utLogModalOverlay')?.addEventListener('click', (e) => {
        if (e.target?.id === 'utLogModalOverlay') utCloseLogPanel();
    });

    
    utGi('utApiTextMode')?.addEventListener('change', utSaveImageSettings);

    utGi('utImageFolderBrowse')?.addEventListener('click', async () => {
        if (utIsRunning) return;
        try {
            const res = await ipcRenderer.invoke('trace-pick-image-folder');
            if (res?.ok && res.path) {
                const input = utGi('utImageFolder');
                if (input) input.value = res.path;
                utSaveImageSettings();
                await utRefreshImageFolderHint();
            }
        } catch (e) {
            alert('选择文件夹失败：' + (e.message || e));
        }
    });

    utGi('utImageFolderOpen')?.addEventListener('click', async () => {
        const folder = utGi('utImageFolder')?.value?.trim();
        try {
            const res = await ipcRenderer.invoke('trace-open-image-folder', folder || '');
            if (res?.path && utGi('utImageFolder') && !folder) {
                utGi('utImageFolder').value = res.path;
                utSaveImageSettings();
            }
            await utRefreshImageFolderHint();
        } catch (e) {
            alert('打开文件夹失败：' + (e.message || e));
        }
    });


    window.utImportWorksToTrace = function(works, opts = {}) {
        if (!Array.isArray(works) || !works.length) return 0;
        const merge = opts.merge !== false;
        if (!merge) utLinkWorks.length = 0;
        let added = 0;
        for (const w of works) {
            const id = String(w.awemeId || '');
            if (!id) continue;
            if (utLinkWorks.some(x => x.awemeId === id)) continue;
            utLinkWorks.push({
                awemeId: id,
                isNote: !!w.isNote,
                desc: w.desc || id,
                url: w.url || '',
                selected: w.selected !== false,
            });
            added++;
        }
        if (added > 0 || !merge) renderUtLinkWorksList();
        return added;
    };

    function utTraceInitOnReady() {
        pmRestoreUtTemplatesFromStorage();
        utInitImageFolderSettings();
        renderUtLinkWorksList();
        if (typeof initUtTracePool === 'function') initUtTracePool();
        if (typeof renderUtTraceAccList === 'function') renderUtTraceAccList();
        if (typeof updateUtTraceAccSummary === 'function') updateUtTraceAccSummary();
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', utTraceInitOnReady);
    } else {
        utTraceInitOnReady();
    }
})();
