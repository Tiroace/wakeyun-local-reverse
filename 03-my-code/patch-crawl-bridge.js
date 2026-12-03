
/* ===== MALLAB: 让「指定作者采集 / 关键词采集」走本地桥（替代被 op_sign 拦的 API 路径）=====
 * 原厂 runAuthorPostCrawlFromAuthors() 走接口 → 本地策略按 op_sign 拒绝 → fetch-failed。
 * 这里把它整体替换成：本地桥取数 → 应用自己的 parseAwemeListFromApi 解析 → storePreAddWork 入库。
 * UI 与调用方看到的返回结构保持原样，所以进度条、采集日志、"符合筛选作品 N 条" 都照常工作。
 */
(function () {
    function logc() { try { console.log.apply(console, ['[MALLAB]'].concat(Array.prototype.slice.call(arguments))); } catch (e) { } }

    function bridgeUrl(inner) { return 'http://127.0.0.1:8701/proxy?u=' + encodeURIComponent(inner); }

    function pickAuthors(input) {
        var text = Array.isArray(input) ? input.join('\n') : String(input || '');
        var out = [];
        var re = /MS4wLjABAAAA[A-Za-z0-9_\-]+/g, m;
        while ((m = re.exec(text)) !== null) { if (out.indexOf(m[0]) < 0) out.push(m[0]); }
        if (!out.length) {
            var lines = text.split(/[\s,;]+/).filter(Boolean);
            lines.forEach(function (l) {
                var mm = l.match(/\/user\/(MS4w[A-Za-z0-9_\-]+)/);
                if (mm && out.indexOf(mm[1]) < 0) out.push(mm[1]);
            });
        }
        return out;
    }

    async function collectOne(secUid, keyword, maxPages) {
        var added = 0, pages = 0, cursor = 0;
        for (var p = 0; p < (maxPages || 6); p++) {
            var inner = 'https://www.douyin.com/aweme/v1/web/aweme/post/?sec_user_id=' + secUid +
                '&max_cursor=' + cursor + '&count=20&device_platform=webapp&aid=6383&channel=channel_pc_web';
            var resp = await fetch(bridgeUrl(inner));
            var data = await resp.json();
            var list = (typeof parseAwemeListFromApi === 'function') ? (parseAwemeListFromApi(data) || []) : [];
            if (!list.length) break;
            list.forEach(function (it) { try { storePreAddWork(it, keyword || '指定作者'); added++; } catch (e) { } });
            pages++;
            if (!data.has_more) break;
            cursor = data.max_cursor || 0;
        }
        return { added: added, pages: pages };
    }

    window.runAuthorPostCrawlFromAuthors = function (input, opts) {
        var o = opts || {};
        var authors = pickAuthors(input);
        var keyword = o.keyword || (authors.length ? '指定作者' : '');
        logc('BRIDGE-CRAWL start authors=' + authors.length + ' keyword=' + keyword);
        if (!authors.length) {
            logc('BRIDGE-CRAWL no valid author');
            return Promise.resolve({ ok: false, endReason: 'no-author', okCount: 0, failCount: 1, items: [] });
        }
        var items = [], okCount = 0, failCount = 0;
        return authors.reduce(function (chain, sec) {
            return chain.then(function () {
                return collectOne(sec, keyword).then(function (r) {
                    if (r.added > 0) { okCount++; items.push({ secUid: sec, added: r.added, pages: r.pages }); }
                    else { failCount++; }
                    logc('BRIDGE-CRAWL author ' + sec.slice(0, 20) + ' added=' + r.added + ' pages=' + r.pages);
                }).catch(function (e) {
                    failCount++;
                    logc('BRIDGE-CRAWL author fail ' + (e && e.message));
                });
            });
        }, Promise.resolve()).then(function () {
            try { savePreAddWorksStore(); } catch (e) { }
            try { if (typeof updateFilterWorksPendingTip === 'function') updateFilterWorksPendingTip(); } catch (e) { }
            try { if (typeof renderPreAddWorksTable === 'function') renderPreAddWorksTable(); } catch (e) { }
            var size = 0; try { size = preAddWorksStore ? preAddWorksStore.size : 0; } catch (e) { }
            var res = { ok: okCount > 0, endReason: 'done', okCount: okCount, failCount: failCount, items: items, storeSize: size };
            logc('BRIDGE-CRAWL done ' + JSON.stringify(res));
            return res;
        });
    };

    logc('BRIDGE-CRAWL installed (指定作者采集已改走本地桥)');
})();
