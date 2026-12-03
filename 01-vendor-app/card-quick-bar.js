/**
 * 账号聚合聊天页快捷卡片条。本文件不要进混淆名单。
 * tools.js 混淆后 toString() 注进页面会坏。
 */
function wkInstallCardQuickBar(cards) {
    try {
        window.__wkCardQuickBarCards = Array.isArray(cards) ? cards : [];
        var css = [
            '#wk-card-quick-bar{position:fixed;z-index:2147483646;display:none;align-items:flex-end;',
            'padding:0 0 4px;box-sizing:border-box;pointer-events:auto;background:transparent;border:none;',
            'box-shadow:none;font-family:inherit;color:#fff}',
            '#wk-card-quick-bar .wk-cqb-list{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:center;',
            'align-content:flex-start;gap:6px;overflow:visible}',
            '#wk-card-quick-bar .wk-cqb-list::-webkit-scrollbar{display:none}',
            '#wk-card-quick-bar .wk-cqb-item{flex:0 0 auto;height:22px;padding:0 8px;',
            'border:1px solid rgba(255,255,255,.12);border-radius:5px;cursor:pointer;',
            'background:rgba(255,255,255,.06);color:rgba(255,255,255,.88);font:11px/22px inherit;',
            'font-weight:500;white-space:nowrap}',
            '#wk-card-quick-bar .wk-cqb-item:hover{background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.2)}',
            '#wk-card-quick-bar .wk-cqb-item.is-flash{background:rgba(254,44,85,.22);border-color:rgba(254,44,85,.55);color:#fff}',
        ].join('');
        var st = document.getElementById('wk-card-quick-style');
        if (!st) {
            st = document.createElement('style');
            st.id = 'wk-card-quick-style';
            (document.head || document.documentElement).appendChild(st);
        }
        st.textContent = css;
        var firstBoot = !window.__wkCardQuickBarBooted;
        window.__wkCardQuickBarBooted = true;

        function esc(s) {
            return String(s || '').replace(/[&<>"']/g, function (ch) {
                return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
            });
        }

        function findComposer() {
            var SH = window.innerHeight || 800;
            var SW = window.innerWidth || 1200;
            var leftMin = Math.min(SW * 0.28, 220);
            var nodes = [];
            try {
                nodes = Array.prototype.slice.call(document.querySelectorAll(
                    'div[contenteditable="true"], textarea, [placeholder*="发送"], [placeholder*="消息"], [placeholder*="发消息"]'
                ));
            } catch (e) { return null; }
            var cands = nodes.filter(function (el) {
                if (!el || el.id === 'wk-card-quick-bar') return false;
                if (el.closest && el.closest('#wk-card-quick-bar')) return false;
                var r = el.getBoundingClientRect();
                if (r.width < 80 || r.height < 14) return false;
                if (r.bottom < SH * 0.55) return false;
                if (r.left < leftMin) return false;
                try {
                    var cs = getComputedStyle(el);
                    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
                } catch (e2) {}
                return true;
            });
            if (!cands.length) return null;
            cands.sort(function (a, b) {
                return b.getBoundingClientRect().top - a.getBoundingClientRect().top;
            });
            return cands[0];
        }

        function findFooter(editor) {
            if (!editor) return null;
            var SH = window.innerHeight || 800;
            var el = editor;
            var best = editor;
            var bestW = 0;
            for (var i = 0; i < 14 && el; i++) {
                var r = el.getBoundingClientRect();
                if (r.bottom > SH - 48 && r.height >= 32 && r.height <= 130 && r.width > bestW && r.left > 80) {
                    best = el;
                    bestW = r.width;
                }
                el = el.parentElement;
            }
            return best;
        }

        function editorHasLink(el, link) {
            if (!el) return false;
            var raw = String(el.value || el.innerText || el.textContent || '').replace(/\s+/g, '');
            return raw.indexOf(String(link || '').replace(/\s+/g, '')) >= 0;
        }

        function fillComposer(link) {
            var text = String(link || '').trim();
            if (!text) return false;
            var target = findComposer();
            if (target) {
                try { target.focus(); } catch (e) {}
                try { target.click(); } catch (e) {}
                try { document.execCommand('selectAll', false, null); } catch (e) {}
                try { document.execCommand('delete', false, null); } catch (e) {}
                var ok = false;
                try { ok = document.execCommand('insertText', false, text); } catch (e) {}
                if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') {
                    try {
                        target.value = text;
                        target.dispatchEvent(new Event('input', { bubbles: true }));
                        ok = true;
                    } catch (e) {}
                }
                if (ok && editorHasLink(target, text)) return true;
            }
            if (typeof window.__wkRequestFillComposer === 'function') {
                window.__wkRequestFillComposer(text);
                return true;
            }
            return false;
        }

        function ensureBar() {
            var bar = document.getElementById('wk-card-quick-bar');
            if (bar) return bar;
            bar = document.createElement('div');
            bar.id = 'wk-card-quick-bar';
            bar.innerHTML = '<div class="wk-cqb-list"></div>';
            (document.body || document.documentElement).appendChild(bar);
            bar.addEventListener('mousedown', function (e) {
                e.stopPropagation();
            }, true);
            bar.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                var btn = e.target && e.target.closest ? e.target.closest('[data-wk-card-link]') : null;
                if (!btn) return;
                var link = btn.getAttribute('data-wk-card-link') || '';
                if (!link) return;
                btn.classList.add('is-flash');
                setTimeout(function () { try { btn.classList.remove('is-flash'); } catch (err) {} }, 420);
                fillComposer(link);
            }, true);
            return bar;
        }

        function layout() {
            var list = window.__wkCardQuickBarCards || [];
            var bar = document.getElementById('wk-card-quick-bar');
            if (!list.length) {
                if (bar) bar.style.display = 'none';
                return;
            }
            var editor = findComposer();
            if (!editor) {
                if (bar) bar.style.display = 'none';
                return;
            }
            bar = ensureBar();
            var box = findFooter(editor) || editor;
            var r = box.getBoundingClientRect();
            var er = editor.getBoundingClientRect();
            var left = Math.max(8, Math.round(Math.max(r.left, er.left) + 12));
            var right = Math.max(r.right, er.right) - 8;
            var width = Math.max(240, Math.round(right - left));
            var maxW = Math.max(240, (window.innerWidth || width) - left - 12);
            if (width > maxW) width = maxW;
            bar.style.display = 'flex';
            bar.style.left = left + 'px';
            bar.style.width = width + 'px';
            bar.style.bottom = Math.max(4, Math.round((window.innerHeight || 0) - Math.min(r.top, er.top) + 6)) + 'px';
        }

        window.__wkCardQuickBarRender = function () {
            var list = window.__wkCardQuickBarCards || [];
            if (!list.length) {
                var old = document.getElementById('wk-card-quick-bar');
                if (old) old.style.display = 'none';
                return;
            }
            var bar = ensureBar();
            var oldLabel = bar.querySelector('.wk-cqb-label');
            if (oldLabel) oldLabel.remove();
            var wrap = bar.querySelector('.wk-cqb-list');
            if (!wrap) {
                wrap = document.createElement('div');
                wrap.className = 'wk-cqb-list';
                bar.appendChild(wrap);
            }
            wrap.innerHTML = list.map(function (c) {
                var title = esc(c.title || '未命名卡片');
                var link = esc(c.link || '');
                return '<button type="button" class="wk-cqb-item" data-wk-card-link="' + link + '" title="' + title + '">' + title + '</button>';
            }).join('');
            layout();
        };

        window.__wkCardQuickBarRender();
        if (firstBoot) {
            try {
                var mo = new MutationObserver(function () { layout(); });
                mo.observe(document.documentElement || document.body, { childList: true, subtree: true });
            } catch (e) {}
            window.addEventListener('resize', layout);
            if (!window.__wkCardQuickBarTimer) {
                window.__wkCardQuickBarTimer = setInterval(layout, 700);
            }
        }
        return true;
    } catch (e) {
        return false;
    }
}
