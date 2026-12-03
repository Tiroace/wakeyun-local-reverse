/**
 * 新版创作者首页把「左侧图标栏 / 首页 / AI分身 / 随变 / 世界书 / AI工坊 / 私信管理」
 * 画在子页面或 Shadow DOM 里。主页面 querySelector 看不见，所以要在每个 frame 里单独藏。
 * preload 里会 require 本文件；打包版优先用 webFrame.insertCSS（页面删不掉）。
 * 被 executeJavaScript 注进页面时没有 require，下面这段会静默跳过。
 */
try {
    var __wkWf = require('electron').webFrame;
    var __wkFs = require('fs');
    var __wkPath = require('path');
    var __wkCss = __wkFs.readFileSync(__wkPath.join(__dirname, 'creator-shell-hide.css'), 'utf8');
    if (__wkWf && __wkCss) __wkWf.insertCSS(__wkCss);
} catch (e) {}

(function wkCreatorShellHide() {
    if (window.__wk_creator_shell_compact__) return;

    function shouldHandle() {
        var href = '';
        try { href = String(location.href || ''); } catch (e) {}
        if (/creator\.douyin\.com/i.test(href)) return true;
        try { return window.top !== window; } catch (e) { return true; }
    }
    if (!shouldHandle()) return;
    window.__wk_creator_shell_compact__ = true;

    if (!window.__wk_attach_shadow_patched__) {
        window.__wk_attach_shadow_patched__ = true;
        window.__wkOpenShadows = window.__wkOpenShadows || [];
        try {
            var origAttach = Element.prototype.attachShadow;
            if (typeof origAttach === 'function') {
                Element.prototype.attachShadow = function (init) {
                    var next = { mode: 'open' };
                    try { if (init && init.delegatesFocus) next.delegatesFocus = true; } catch (e) {}
                    var root;
                    try { root = origAttach.call(this, next); }
                    catch (err) { root = origAttach.call(this, init); }
                    try { window.__wkOpenShadows.push(root); } catch (e2) {}
                    return root;
                };
            }
        } catch (e) {}
    }

    var NAV = { '首页': 1, 'AI分身': 1, 'AI工坊': 1, '随变': 1, '世界书': 1 };

    function norm(s) {
        return String(s || '').replace(/[\s\u200b\u200c\u200d\ufeff\u00a0]/g, '');
    }

    function hasChat(el) {
        try {
            return !!(el && el.querySelector && el.querySelector(
                '[class*="box-content-"], [class*="chat-editor-"], [class*="box-container-"], .ReactVirtualized__Grid, .semi-tabs-pane, .semi-list-item, .semi-list'
            ));
        } catch (e) {
            return false;
        }
    }

    function mark(el) {
        if (!el || el === document.body || el === document.documentElement || el === document.head) return;
        if (el.id === 'micro') return;
        if (hasChat(el)) return;
        if (el.getAttribute && el.getAttribute('data-wk-shell-hidden') === '1') return;
        try {
            el.setAttribute('data-wk-shell-hidden', '1');
            el.style.setProperty('display', 'none', 'important');
            el.style.setProperty('height', '0', 'important');
            el.style.setProperty('min-height', '0', 'important');
            el.style.setProperty('margin', '0', 'important');
            el.style.setProperty('padding', '0', 'important');
            el.style.setProperty('overflow', 'hidden', 'important');
            el.style.setProperty('pointer-events', 'none', 'important');
        } catch (e) {}
    }

    function releaseHiddenChatHosts(root) {
        var nodes = [];
        try { nodes = root.querySelectorAll ? root.querySelectorAll('[data-wk-shell-hidden="1"]') : []; } catch (e) { nodes = []; }
        for (var i = 0; i < nodes.length; i++) {
            if (!hasChat(nodes[i])) continue;
            try { nodes[i].removeAttribute('data-wk-shell-hidden'); } catch (e) {}
            ['display', 'height', 'min-height', 'margin', 'padding', 'overflow', 'pointer-events'].forEach(function (prop) {
                try { nodes[i].style.removeProperty(prop); } catch (e) {}
            });
        }
    }

    function visitRoots(fn) {
        var seen = typeof WeakSet === 'function' ? new WeakSet() : [];
        function seenHas(node) {
            if (seen instanceof WeakSet) return seen.has(node);
            return seen.indexOf(node) >= 0;
        }
        function seenAdd(node) {
            if (seen instanceof WeakSet) seen.add(node);
            else seen.push(node);
        }
        function walk(root) {
            if (!root || seenHas(root)) return;
            seenAdd(root);
            fn(root);
            var all = [];
            try { all = root.querySelectorAll ? root.querySelectorAll('*') : []; } catch (e) { all = []; }
            for (var i = 0; i < all.length; i++) {
                if (all[i].shadowRoot) walk(all[i].shadowRoot);
            }
        }
        walk(document);
        var saved = window.__wkOpenShadows || [];
        for (var s = 0; s < saved.length; s++) walk(saved[s]);
    }

    function inMessageRow(el) {
        try {
            return !!(el && el.closest && el.closest('.semi-list-item, .ReactVirtualized__Grid__innerScrollContainer, [class*="box-content-"], [class*="chat-editor-"]'));
        } catch (e) {
            return false;
        }
    }

    function collectTextHits(root, out) {
        var seen = typeof WeakSet === 'function' ? new WeakSet() : [];
        function pushed(el) {
            if (!el) return true;
            if (seen instanceof WeakSet) {
                if (seen.has(el)) return true;
                seen.add(el);
                return false;
            }
            if (seen.indexOf(el) >= 0) return true;
            seen.push(el);
            return false;
        }
        function add(el, text) {
            if (!el || inMessageRow(el) || hasChat(el) || pushed(el)) return;
            out.push({ el: el, text: text });
        }
        var walker;
        try { walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); } catch (e) { walker = null; }
        var n;
        while (walker && (n = walker.nextNode())) {
            var t = norm(n.nodeValue);
            if (!t || t.length > 8) continue;
            if (!NAV[t] && t !== '私信管理') continue;
            add(n.parentElement, t);
        }
        var all = [];
        try {
            all = root.querySelectorAll ? root.querySelectorAll('a,button,span,div,li,p,h1,h2,h3,strong,label') : [];
        } catch (e) { all = []; }
        for (var i = 0; i < all.length; i++) {
            var el = all[i];
            if (el.childElementCount > 4) continue;
            var label = norm(el.innerText || el.textContent || '');
            if (!label || label.length > 8) continue;
            if (!NAV[label] && label !== '私信管理') continue;
            add(el, label);
        }
    }

    function ensureStyle() {
        if (document.getElementById('wk-creator-shell-compact-style')) return;
        var st = document.createElement('style');
        st.id = 'wk-creator-shell-compact-style';
        st.textContent = [
            '[data-wk-shell-hidden="1"]{display:none!important;height:0!important;min-height:0!important;margin:0!important;padding:0!important;overflow:hidden!important;pointer-events:none!important;}',
            'aside.douyin-creator-master-layout-sider,.douyin-creator-master-layout-sider,aside[class*="layout-sider"],',
            '.douyin-creator-master-navigation,nav[aria-label="智能创作"],[class*="ai-navigation-"],',
            '[class*="home-back-"],[class*="header-wrapper-"],[class*="creator-help-"],',
            '#sub-app > div > [class*="title-"]{display:none!important;}',
            '#micro{position:fixed!important;inset:0!important;z-index:2147483646!important;width:100%!important;height:100%!important;margin:0!important;overflow:hidden!important;background:#fff!important;}',
            '[id^="garfish_app_for_douyin_creator"],#sub-app{box-sizing:border-box!important;width:100%!important;min-height:100%!important;background:#fff!important;}'
        ].join('');
        (document.head || document.documentElement).appendChild(st);
    }

    function parentIsCreator() {
        try { return /creator\.douyin\.com/i.test(String(window.parent.location.href || '')); } catch (e) { return false; }
    }

    function pageBlob() {
        var parts = [];
        try { if (document.body) parts.push(String(document.body.innerText || '')); } catch (e) {}
        var saved = window.__wkOpenShadows || [];
        for (var i = 0; i < saved.length; i++) {
            try { parts.push(String(saved[i].textContent || '')); } catch (e) {}
        }
        try {
            var hosts = document.querySelectorAll ? document.querySelectorAll('*') : [];
            for (var h = 0; h < hosts.length; h++) {
                if (!hosts[h].shadowRoot) continue;
                parts.push(String(hosts[h].shadowRoot.textContent || ''));
            }
        } catch (e) {}
        return parts.join('\n');
    }

    function shellKind() {
        var blob = pageBlob();
        var nav = 0;
        ['AI分身', '随变', '世界书', 'AI工坊'].forEach(function (k) {
            if (blob.indexOf(k) >= 0) nav += 1;
        });
        var title = blob.indexOf('私信管理') >= 0
            && (blob.indexOf('朋友私信') >= 0 || blob.indexOf('陌生人私信') >= 0 || blob.indexOf('群消息') >= 0);
        return { nav: nav >= 2, title: title, any: nav >= 2 || title };
    }

    function isNewLayout() {
        try {
            return !!(document.body && (
                document.body.classList.contains('new_layout_1')
                || document.querySelector('nav[aria-label="智能创作"], aside.douyin-creator-master-layout-sider, .douyin-creator-master-layout-sider')
            ));
        } catch (e) {
            return false;
        }
    }

    function hideNewLayoutSiblings() {
        if (!isNewLayout()) return;
        var micro = document.getElementById('micro');
        var sels = [
            'aside.douyin-creator-master-layout-sider',
            '.douyin-creator-master-layout-sider',
            '.douyin-creator-master-navigation',
            'nav[aria-label="智能创作"]',
            '[class*="home-back-"]',
            '[class*="creator-help-"]'
        ];
        for (var i = 0; i < sels.length; i++) {
            var nodes = [];
            try { nodes = document.querySelectorAll(sels[i]); } catch (e) { nodes = []; }
            for (var j = 0; j < nodes.length; j++) {
                if (!hasChat(nodes[j])) mark(nodes[j]);
            }
        }
        if (!micro) return;
        var p = micro.parentElement;
        while (p && p !== document.documentElement) {
            var kids = p.children || [];
            for (var k = 0; k < kids.length; k++) {
                var el = kids[k];
                if (el === micro || (el.contains && el.contains(micro))) continue;
                if (hasChat(el)) continue;
                mark(el);
            }
            if (p.id === 'root' || p === document.body) break;
            p = p.parentElement;
        }
    }

    function hideRail(root) {
        var vh = window.innerHeight || 800;
        var nodes = [];
        try { nodes = root.querySelectorAll('nav,aside,div,section,ul'); } catch (e) { return; }
        for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            if (!el || el === document.body || hasChat(el)) continue;
            var r = el.getBoundingClientRect();
            if (r.width < 1 || r.height < 1) continue;
            if (r.left > 24 || r.top > 80) continue;
            if (r.width < 32 || r.width > 168) continue;
            if (r.height < vh * 0.5) continue;
            var blob = norm(el.innerText || '');
            if (blob.indexOf('朋友私信') >= 0 || blob.indexOf('陌生人') >= 0 || blob.indexOf('群消息') >= 0 || blob.indexOf('全部') >= 0) continue;
            var kids = el.children ? el.children.length : 0;
            var icons = 0;
            try { icons = el.querySelectorAll('svg,img,i').length; } catch (e) {}
            if (icons < 2 && kids < 4) continue;
            mark(el);
        }
    }

    function hideLabelGroup(hits) {
        var navNodes = [];
        var titles = [];
        for (var i = 0; i < hits.length; i++) {
            if (hits[i].text === '私信管理') titles.push(hits[i].el);
            else navNodes.push(hits[i].el);
        }
        titles.forEach(function (el) {
            var r = el.getBoundingClientRect();
            if (r.height > 100 && r.height !== 0) return;
            if (r.top > 360 && r.top !== 0) return;
            var target = el;
            var p = el.parentElement;
            if (p && p !== document.body && !hasChat(p)) {
                var pr = p.getBoundingClientRect();
                var pt = norm(p.innerText || '');
                if ((pr.height === 0 || (pr.height >= 16 && pr.height <= 96)) && pt.length <= 8 && pt.indexOf('朋友私信') < 0) target = p;
            }
            mark(target);
        });
        var fresh = [];
        for (var j = 0; j < navNodes.length; j++) {
            var eln = navNodes[j];
            var rn = eln.getBoundingClientRect();
            if (rn.height > 88 && rn.height !== 0) continue;
            if (rn.top > 260 && rn.top !== 0) continue;
            fresh.push(eln);
        }
        if (!fresh.length) return;
        var bar = null;
        var p = fresh[0].parentElement;
        while (p && p !== document.documentElement) {
            if (hasChat(p)) break;
            var hit = 0;
            for (var k = 0; k < fresh.length; k++) {
                try { if (p.contains(fresh[k])) hit += 1; } catch (e) {}
            }
            if (hit >= 2) {
                var pr = p.getBoundingClientRect();
                if (pr.height > 120 && pr.height !== 0) break;
                if (pr.top > 220 && pr.top !== 0) break;
                if (pr.height === 0 || (pr.height >= 20 && pr.height <= 120)) bar = p;
            }
            p = p.parentElement;
        }
        if (bar) mark(bar);
        fresh.forEach(function (el) {
            if (!bar || !bar.contains(el)) mark(el);
        });
    }

    function fitChatViewport() {
        var vh = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 0;
        if (vh < 200) return;
        var host = document.querySelector('[class*="chat-container-"]') || document.getElementById('sub-app');
        if (!host) return;
        var wrap = document.querySelector('#sub-app > [class*="container-"]');
        if (wrap) {
            wrap.style.setProperty('height', vh + 'px', 'important');
            wrap.style.setProperty('min-height', vh + 'px', 'important');
            wrap.style.setProperty('max-height', 'none', 'important');
        }
        var pane = host.querySelector('.semi-tabs-pane-active') || host;
        var box = host.querySelector('[class*="box-container-"]');
        var boxOpen = !!(box && box.getBoundingClientRect().width > 80);
        var grids = [];
        try {
            pane.querySelectorAll('.ReactVirtualized__Grid').forEach(function (grid) {
                if (grid.closest && grid.closest('[class*="box-content-"]')) return;
                grids.push(grid);
            });
        } catch (e) {}
        var listWrap = pane.querySelector('[class*="list-zrs"]')
            || pane.querySelector('[class*="list-"][class*="collapsed"]')
            || (grids[0] && grids[0].parentElement);
        if (listWrap) {
            var top = listWrap.getBoundingClientRect().top;
            var h = Math.max(240, Math.ceil(vh - Math.max(0, top)));
            listWrap.style.setProperty('height', h + 'px', 'important');
            listWrap.style.setProperty('max-height', h + 'px', 'important');
        }
        grids.forEach(function (grid) {
            var gTop = grid.getBoundingClientRect().top;
            var gh = Math.max(220, Math.ceil(vh - Math.max(0, gTop)));
            grid.style.setProperty('height', gh + 'px', 'important');
            grid.style.setProperty('max-height', gh + 'px', 'important');
        });
        if (!boxOpen) return;
        var boxTop = box.getBoundingClientRect().top;
        var boxH = Math.max(200, Math.ceil(vh - Math.max(0, boxTop)));
        box.style.setProperty('display', 'flex', 'important');
        box.style.setProperty('flex-direction', 'column', 'important');
        box.style.setProperty('height', boxH + 'px', 'important');
        box.style.setProperty('min-height', boxH + 'px', 'important');
        box.style.setProperty('max-height', boxH + 'px', 'important');
        var header = box.querySelector('[class*="box-header-"]');
        var content = box.querySelector('[class*="box-content-"]');
        var editor = box.querySelector('[class*="chat-editor-"]');
        var footer = box.querySelector('[class*="chat-footer-"]');
        if (header) header.style.setProperty('flex-shrink', '0', 'important');
        if (editor) editor.style.setProperty('flex-shrink', '0', 'important');
        if (footer) footer.style.setProperty('flex-shrink', '0', 'important');
        var headerH = header ? Math.ceil(header.getBoundingClientRect().height) : 0;
        var editorH = editor ? Math.ceil(editor.getBoundingClientRect().height) : 0;
        var footerH = footer ? Math.ceil(footer.getBoundingClientRect().height) : 0;
        if (content) {
            var contentH = Math.max(120, boxH - headerH - editorH - footerH);
            content.style.setProperty('flex', '1 1 auto', 'important');
            content.style.setProperty('height', contentH + 'px', 'important');
            content.style.setProperty('max-height', contentH + 'px', 'important');
        }
    }

    function tick() {
        if (!document.body) return;
        var kind = shellKind();
        var neu = isNewLayout();
        if (!kind.any && !neu) return;
        try { ensureStyle(); } catch (e) {}
        try { hideNewLayoutSiblings(); } catch (e) {}
        try { fitChatViewport(); } catch (e) {}
        if (!kind.any) return;
        visitRoots(function (root) {
            releaseHiddenChatHosts(root);
            var hits = [];
            collectTextHits(root, hits);
            var kept = [];
            for (var i = 0; i < hits.length; i++) {
                if (hits[i].text === '私信管理' && !kind.title) continue;
                if (hits[i].text !== '私信管理' && !kind.nav) continue;
                kept.push(hits[i]);
            }
            hideLabelGroup(kept);
            if (kind.nav) hideRail(root);
        });
    }

    var probes = 0;
    function arm() {
        if (window.__wk_creator_shell_compact_timer__) return;
        window.__wk_creator_shell_compact_timer__ = setInterval(function () {
            var href = '';
            try { href = String(location.href || ''); } catch (e) {}
            var onCreator = /creator\.douyin\.com/i.test(href) || parentIsCreator();
            if (!onCreator) {
                probes += 1;
                if (probes > 40 && !shellKind().any) {
                    clearInterval(window.__wk_creator_shell_compact_timer__);
                    window.__wk_creator_shell_compact_timer__ = 0;
                    return;
                }
            }
            try { tick(); } catch (e) {}
        }, 800);
        try { tick(); } catch (e) {}
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arm);
    else arm();
    try {
        document.addEventListener('click', function (e) {
            var t = e && e.target;
            if (!t || !t.closest) return;
            if (t.closest('.semi-list-item, .semi-tabs-tab, .semi-tabs-bar, [class*="box-container-"]')) {
                setTimeout(function () { try { fitChatViewport(); } catch (err) {} }, 80);
                setTimeout(function () { try { fitChatViewport(); } catch (err) {} }, 320);
            }
        }, true);
    } catch (e) {}
})();
