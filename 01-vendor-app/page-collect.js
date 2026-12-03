/**
 * 页面里只做测量和转发。选择器由服务器在这一步给出，判断留在服务器。
 */
'use strict';

function captureHookScript() {
    return `(function(){
        if (window.__wk_raw_capture__) return true;
        window.__wk_raw_capture__ = true;
        var bridge = window.__douyinBridge__;
        if (!bridge || typeof bridge.sendApiData !== 'function') {
            bridge = {
                sendApiData: function(payload) {
                    try { if (typeof window.__wakeyunSendApiData === 'function') window.__wakeyunSendApiData(payload); } catch (e) {}
                }
            };
            window.__douyinBridge__ = bridge;
        }
        function hostOk(url) {
            return /douyin\\.com|amemv\\.com|iesdouyin\\.com|snssdk\\.com|douyinpic\\.com|bytedance\\.com/i.test(url);
        }
        function skipAsset(url) {
            return /\\.(?:js|css|png|jpe?g|gif|webp|svg|ico|mp4|m3u8|woff2?)(?:\\?|$)/i.test(url);
        }
        function toB64(u8) {
            var s = '';
            for (var i = 0; i < u8.length; i += 8192) {
                s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
            }
            return btoa(s);
        }
        function safeBody(body) {
            try {
                if (body == null) return null;
                if (typeof body === 'string') return body.slice(0, 200000);
                if (body instanceof URLSearchParams) return body.toString().slice(0, 200000);
                if (typeof Blob !== 'undefined' && body instanceof Blob) return '[Blob]';
                if (typeof FormData !== 'undefined' && body instanceof FormData) return '[FormData]';
                if (body instanceof ArrayBuffer) return 'base64:' + toB64(new Uint8Array(body));
                if (ArrayBuffer.isView(body)) return 'base64:' + toB64(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
                return String(body).slice(0, 200000);
            } catch (e) { return null; }
        }
        function forward(url, method, requestBody, text) {
            if (!hostOk(url) || skipAsset(url)) return;
            try {
                bridge.sendApiData({ wkRaw: 1, url: url, method: method || 'GET', requestBody: requestBody, text: String(text || '').slice(0, 200000) });
            } catch (e) {}
        }
        if (!window.__douyin_original_fetch__) window.__douyin_original_fetch__ = window.fetch.bind(window);
        var nativeFetch = window.__douyin_original_fetch__;
        window.fetch = function() {
            var args = arguments;
            var reqUrl = (args[0] instanceof Request) ? args[0].url : String(args[0] || '');
            var method = 'GET';
            var requestBody = null;
            try {
                if (args[0] instanceof Request) method = args[0].method || 'GET';
                if (args[1] && typeof args[1] === 'object') {
                    method = args[1].method || method;
                    requestBody = safeBody(args[1].body);
                }
            } catch (e) {}
            return nativeFetch.apply(this, args).then(function(response) {
                try {
                    if (hostOk(reqUrl)) response.clone().text().then(function(text) { forward(reqUrl, method, requestBody, text); }).catch(function(){});
                } catch (e) {}
                return response;
            });
        };
        if (!window.__wk_xhr_raw__) {
            window.__wk_xhr_raw__ = true;
            var xhrProto = XMLHttpRequest.prototype;
            var origOpen = xhrProto.open;
            var origSend = xhrProto.send;
            xhrProto.open = function(method, url) {
                this.__wk_url__ = typeof url === 'string' ? url : String(url || '');
                this.__wk_method__ = method || 'GET';
                return origOpen.apply(this, arguments);
            };
            xhrProto.send = function(body) {
                this.__wk_body__ = safeBody(body);
                if (!this.__wk_bound__) {
                    this.__wk_bound__ = true;
                    this.addEventListener('load', function() {
                        forward(this.__wk_url__ || '', this.__wk_method__ || 'GET', this.__wk_body__ || null, this.responseText || '');
                    });
                }
                return origSend.apply(this, arguments);
            };
        }
        return true;
    })()`;
}

function summarizeFn() {
    return `function wkSum(el){
        var r = el.getBoundingClientRect();
        var hidden = false;
        try {
            var st = getComputedStyle(el);
            hidden = st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0;
        } catch (e) {}
        var path = null;
        try { path = el.querySelector && el.querySelector('svg path'); } catch (e) {}
        var fill = '';
        var styleFill = '';
        var d = '';
        if (path) {
            d = (path.getAttribute('d') || '').slice(0, 240);
            fill = (path.getAttribute('fill') || '').slice(0, 40);
            try { styleFill = (getComputedStyle(path).fill || '').slice(0, 40); } catch (e) {}
        }
        return {
            text: ((el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim()).slice(0, 240),
            w: r.width, h: r.height, top: r.top, left: r.left, bottom: r.bottom,
            hidden: hidden,
            active: !!(el.classList && (el.classList.contains('active') || el.classList.contains('liked'))),
            ariaPressed: el.getAttribute ? (el.getAttribute('aria-pressed') || '') : '',
            dataDigg: el.getAttribute ? (el.getAttribute('data-digg') || el.getAttribute('data-liked') || '') : '',
            d: d, fill: fill, styleFill: styleFill
        };
    }`;
}

function editorCollectScript() {
    return `(function(){
        ${summarizeFn()}
        var sels = ['div[contenteditable="true"]', 'textarea', '[role="textbox"]'];
        var items = [];
        for (var s = 0; s < sels.length; s++) {
            var nodes = [];
            try { nodes = Array.from(document.querySelectorAll(sels[s])).slice(0, 20); } catch (e) {}
            for (var i = 0; i < nodes.length; i++) {
                var one = wkSum(nodes[i]);
                one.sel = sels[s];
                one.i = i;
                items.push(one);
            }
        }
        return { ih: window.innerHeight || 800, items: items };
    })()`;
}

function editorApplySnippet(sel, index) {
    const selector = JSON.stringify(String(sel || ''));
    const i = Number.isFinite(Number(index)) ? Number(index) : -1;
    return `let target = null; try { const nodes = Array.from(document.querySelectorAll(${selector})); target = nodes[${i}] || null; } catch (e) { target = null; }`;
}

function autolikeCollectScript(spec) {
    const payload = JSON.stringify(spec && typeof spec === 'object' ? spec : {});
    return `(function(){
        var spec = ${payload};
        ${summarizeFn()}
        function q(root, sel, limit) {
            var nodes = [];
            try { nodes = Array.from(root.querySelectorAll(sel)).slice(0, limit || 8); } catch (e) {}
            return nodes.map(wkSum);
        }
        function qPaths(root) {
            var nodes = [];
            try { nodes = Array.from(root.querySelectorAll('svg path')).slice(0, 6); } catch (e) {}
            return nodes.map(function(p) {
                var host = p.closest ? (p.closest('button, span, div, p') || p) : p;
                var one = wkSum(host);
                one.d = (p.getAttribute('d') || '').slice(0, 240);
                one.fill = (p.getAttribute('fill') || '').slice(0, 40);
                try { one.styleFill = (getComputedStyle(p).fill || '').slice(0, 40); } catch (e) {}
                return one;
            });
        }
        var ih = window.innerHeight || 800;
        var cards = [];
        var sels = Array.isArray(spec.commentSelectors) ? spec.commentSelectors : [];
        for (var s = 0; s < sels.length && cards.length < 120; s++) {
            var nodes = [];
            try { nodes = Array.from(document.querySelectorAll(sels[s])); } catch (e) {}
            for (var n = 0; n < nodes.length && cards.length < 120; n++) {
                var el = nodes[n];
                var rect = el.getBoundingClientRect();
                if (rect.width <= 0 || rect.height <= 0) continue;
                if (rect.bottom < 0 || rect.top > ih + 200) continue;
                var uid = el.getAttribute('data-auto-like-uid');
                if (!uid) {
                    uid = 'al-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
                    try { el.setAttribute('data-auto-like-uid', uid); } catch (e) {}
                }
                var card = wkSum(el);
                card.uid = uid;
                card.nicks = [];
                (spec.nicknameSelectors || []).forEach(function(sel) { card.nicks = card.nicks.concat(q(el, sel, 2)); });
                card.contents = [];
                (spec.contentSelectors || []).forEach(function(sel) { card.contents = card.contents.concat(q(el, sel, 2)); });
                card.likes = [];
                (spec.likeButtonSelectors || []).forEach(function(sel) { card.likes = card.likes.concat(q(el, sel, 3)); });
                card.paths = qPaths(el);
                card.authorTags = [];
                [spec.authorTagSelector, spec.authorE2eSelector, spec.authorBadgeSelector].forEach(function(sel) {
                    if (sel) card.authorTags = card.authorTags.concat(q(el, sel, 4));
                });
                card.small = q(el, 'span, em, i, small, b', 20).map(function(x) { return x.text; });
                card.replyTexts = [];
                if (spec.replyContainerSelector) {
                    var reply = null;
                    try { reply = el.querySelector(spec.replyContainerSelector); } catch (e) {}
                    if (reply) card.replyTexts = q(reply, 'span, em, i, small, b', 12).map(function(x) { return x.text; });
                }
                cards.push(card);
            }
        }
        var panel = [];
        (spec.panelSelectors || []).forEach(function(sel) {
            var nodes = [];
            try { nodes = Array.from(document.querySelectorAll(sel)).slice(0, 8); } catch (e) {}
            var vis = nodes.filter(function(el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
            if (vis.length) panel.push(sel + '#' + vis.length);
        });
        var hearts = [];
        document.querySelectorAll('svg path').forEach(function(p) {
            if (hearts.length >= 80) return;
            hearts.push((p.getAttribute('d') || '').slice(0, 80));
        });
        var placeholders = [];
        document.querySelectorAll('textarea, input, [contenteditable="true"]').forEach(function(el) {
            if (placeholders.length >= 8) return;
            var text = (el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || '').trim();
            if (text) placeholders.push(text.slice(0, 40));
        });
        function firstText(list) {
            for (var i = 0; i < (list || []).length; i++) {
                var el = null;
                try { el = document.querySelector(list[i]); } catch (e) {}
                if (el && (el.textContent || '').trim()) return (el.textContent || '').trim().slice(0, 120);
                if (el && el.content) return String(el.content).slice(0, 120);
            }
            return '';
        }
        var loading = false;
        try { loading = !!(spec.loadingSelector && document.querySelector(spec.loadingSelector)); } catch (e) {}
        if (!loading) {
            var marks = document.querySelectorAll('div, span');
            for (var i = 0; i < marks.length; i++) {
                if ((marks[i].textContent || '').trim() === '加载中' && marks[i].getBoundingClientRect().width > 0) { loading = true; break; }
            }
        }
        var authorLinks = Array.from(document.querySelectorAll('a[href*="/user/"]')).slice(0, 6).map(function(a) {
            return { href: a.href || '', text: (a.textContent || '').trim().slice(0, 40) };
        });
        var og = document.querySelector('meta[property="og:title"]');
        return {
            ih: ih,
            search: location.search || '',
            path: location.pathname || '',
            panel: panel,
            hearts: hearts,
            placeholders: placeholders,
            pageAuthor: firstText(spec.pageAuthorSelectors),
            videoDesc: firstText(spec.descSelectors),
            ogTitle: og ? (og.content || '') : '',
            authorLinks: authorLinks,
            cards: cards,
            loading: loading
        };
    })()`;
}

const DOM_ROWS_SCRIPT = `(function(){
    function secOf(el) {
        var link = null;
        try { link = el.closest && (el.closest('a[href*="/user/"]') || el.querySelector('a[href*="/user/"]')); } catch (e) {}
        if (link) {
            var m = (link.getAttribute('href') || link.href || '').match(/\\/user\\/([^/?#]+)/);
            if (m) return m[1];
        }
        return '';
    }
    var rows = [];
    var items = document.querySelectorAll('.webcast-chatroom___item');
    if (items.length) {
        items.forEach(function(el) {
            if (rows.length >= 80) return;
            var nickEl = el.querySelector('.webcast-chatroom___nickname, .v8LY0gZF');
            var contentEl = el.querySelector('.webcast-chatroom___content-with-emoji-text');
            var text = (el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 300);
            rows.push({
                nickname: nickEl ? (nickEl.innerText || '').trim() : '',
                content: contentEl ? (contentEl.innerText || '').trim() : text,
                text: text,
                secUid: secOf(el),
                type: 'chat'
            });
        });
        return rows;
    }
    var scopes = document.querySelectorAll('[class*="chatroom"], [class*="Chatroom"], aside');
    var root = scopes[0] || document.body;
    var nodes = root.querySelectorAll('div, li');
    for (var i = 0; i < nodes.length && rows.length < 80; i++) {
        var el = nodes[i];
        if (el.children && el.children.length > 6) continue;
        var t = (el.innerText || '').trim();
        if (!t || t.length > 200) continue;
        rows.push({ text: t.slice(0, 200), content: t.slice(0, 200), secUid: secOf(el), type: 'chat' });
    }
    return rows;
})()`;

const LIVE_PAGE_SCRIPT = `(function () {
  try {
    var rd = document.getElementById('RENDER_DATA');
    var renderRaw = '';
    if (rd) {
      try { renderRaw = decodeURIComponent(rd.textContent || ''); } catch (e) { renderRaw = rd.textContent || ''; }
    }
    var ogEl = document.querySelector('meta[property="og:title"]');
    var ogImgEl = document.querySelector('meta[property="og:image"]');
    var bodyText = (document.body && document.body.innerText || '').slice(0, 3000);
    var webRid = (location.pathname.replace(/^\\//, '').split('/')[0] || '').replace(/\\D/g, '');
    var anchorId = new URLSearchParams(location.search).get('anchor_id') || '';
    var hasVideo = !!document.querySelector('video');
    var isLive = /在线观众|人观看|说点什么|与大家互动|本场点赞|遗漏排行榜|粉丝团/.test(bodyText) || hasVideo;
    var barAnchorName = '';
    var barAnchorAvatar = '';
    var barAnchorSecUid = '';
    try {
      var bar = document.querySelector('[data-e2e="rooom-info-bar-anchor"]');
      if (bar) {
        var nickEl = bar.querySelector('[data-e2e="live-room-nickname"]');
        if (nickEl) barAnchorName = (nickEl.textContent || '').trim();
        var avImg = bar.querySelector('[data-e2e="live-avatar"] img');
        if (avImg && avImg.src && /^https?:/i.test(avImg.src)) barAnchorAvatar = avImg.src;
        var userLink = bar.querySelector('a[href*="/user/"]');
        if (userLink) {
          var hm = (userLink.getAttribute('href') || userLink.href || '').match(/\\/user\\/([^/?#]+)/);
          if (hm && hm[1]) barAnchorSecUid = hm[1];
        }
      }
    } catch (e) {}
    return {
      renderRaw: renderRaw,
      ogTitle: ogEl ? (ogEl.content || '') : '',
      ogImage: ogImgEl ? (ogImgEl.content || '') : '',
      documentTitle: document.title || '',
      bodyText: bodyText,
      webRid: webRid,
      anchorId: anchorId || '',
      pageUrl: location.href,
      hasVideo: hasVideo,
      isLive: isLive,
      hasRenderData: !!renderRaw,
      barAnchorName: barAnchorName,
      barAnchorAvatar: barAnchorAvatar,
      barAnchorSecUid: barAnchorSecUid
    };
  } catch (e) {
    return { __collectError: (e && e.message) || String(e) };
  }
})()`;

module.exports = {
    captureHookScript,
    editorCollectScript,
    editorApplySnippet,
    autolikeCollectScript,
    DOM_ROWS_SCRIPT,
    LIVE_PAGE_SCRIPT,
};
