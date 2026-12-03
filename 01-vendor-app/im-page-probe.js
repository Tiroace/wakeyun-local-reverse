'use strict';

/** 页面内提取 security-sdk / webid / uid 的脚本 */
function securityMaterialProbeScript() {
    return `(() => {
        const out = {
            privateKeyPem: '',
            publicKeyRaw: '',
            ticket: '',
            tsSign: '',
            clientCert: '',
            webid: '',
            selfUid: '',
            identityToken: '',
            msToken: '',
            verifyFp: '',
            source: {},
        };
        function tryParse(v) {
            try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return null; }
        }
        function digData(wrapper) {
            const w = tryParse(wrapper) || wrapper;
            if (!w) return null;
            if (typeof w.data === 'string') {
                const inner = tryParse(w.data);
                return inner || w.data;
            }
            return w.data || w;
        }
        function absorb(key, raw, src) {
            const data = digData(raw);
            if (!data) return;
            if (key.indexOf('crypt_sdk') >= 0 || (data.ec_privateKey)) {
                if (data.ec_privateKey) {
                    out.privateKeyPem = String(data.ec_privateKey);
                    out.source.pem = src;
                }
                if (data.ec_publicKey) out.source.pubPem = src;
            }
            if (key.indexOf('cert_key') >= 0 || (typeof data === 'string' && data.indexOf('pub.') === 0)) {
                const s = typeof data === 'string' ? data : (data.data || '');
                if (String(s).indexOf('pub.') === 0) {
                    out.publicKeyRaw = String(s).replace(/^pub\\./, '');
                    out.clientCert = out.publicKeyRaw;
                    out.source.cert = src;
                }
            }
            if (key.indexOf('sign_data') >= 0 || data.ts_sign || data.ticket) {
                if (data.ticket) out.ticket = String(data.ticket);
                if (data.ts_sign) out.tsSign = String(data.ts_sign);
                if (data.client_cert) {
                    out.clientCert = String(data.client_cert).replace(/^pub\\./, '');
                    out.publicKeyRaw = out.publicKeyRaw || out.clientCert;
                }
                out.source.sign = src;
            }
            if (typeof data === 'string' && /^Cj[A-Za-z0-9_\\-]{16,}/.test(data)) {
                out.identityToken = data;
                out.source.token = src;
            }
            if (data && (data.token || data.identity_token || data.im_token || data.ws_token)) {
                const tok = String(data.token || data.identity_token || data.im_token || data.ws_token || '').trim();
                if (tok.length >= 16 && tok[0] !== '{' && tok[0] !== '<') {
                    out.identityToken = tok;
                    out.source.token = src;
                }
            }
        }
        function grabToken(raw, src) {
            if (out.identityToken || raw == null) return;
            try {
                const blob = typeof raw === 'string' ? raw : JSON.stringify(raw);
                const m = blob.match(/Cj[A-Za-z0-9_\\-]{16,}/)
                    || blob.match(/"(?:token|identity_token|im_token|ws_token)"\\s*:\\s*"([^"]{16,})"/i);
                if (m) {
                    const tok = String(m[1] || m[0] || '').trim();
                    if (tok.length >= 16 && tok[0] !== '{' && tok[0] !== '<') {
                        out.identityToken = tok;
                        out.source.token = src;
                    }
                }
            } catch (e) {}
        }
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i) || '';
                const raw = localStorage.getItem(k);
                if (/security-sdk|s_sdk_|ticket|identity|token|webid|uid/i.test(k)) {
                    absorb(k, raw, 'ls:' + k);
                }
                grabToken(raw, 'ls:' + k);
                if (/webid/i.test(k)) {
                    if (/^\\d{15,}$/.test(String(raw||''))) out.webid = String(raw);
                }
            }
        } catch (e) {}
        try {
            for (let i = 0; i < sessionStorage.length; i++) {
                const k = sessionStorage.key(i) || '';
                grabToken(sessionStorage.getItem(k), 'ss:' + k);
            }
        } catch (e) {}
        try {
            const cookies = String(document.cookie || '').split(';');
            for (const c of cookies) {
                const i = c.indexOf('=');
                if (i < 0) continue;
                const k = c.slice(0, i).trim();
                const v = decodeURIComponent(c.slice(i + 1).trim());
                if (k === 'msToken') out.msToken = v;
                if (k === 's_v_web_id' || k === 'verifyFp') out.verifyFp = v;
                if (k === 'uid_tt' && !out.selfUid) out.source.uidtt = v.slice(0, 12);
                // PhoneResumeUidCacheV1 形如 {"7584...":{...}}
                if (/PhoneResumeUidCache/i.test(k) && v) {
                    try {
                        const j = JSON.parse(v);
                        const id = Object.keys(j || {})[0];
                        if (/^\\d{8,20}$/.test(id || '')) out.selfUid = id;
                    } catch (e) {}
                }
                // web_sign_token 是 JWT，payload.id 才是数字 UID
                if (k === 'web_sign_token' && v && !out.selfUid) {
                    try {
                        const part = String(v).split('.')[1] || '';
                        let b64 = part.replace(/-/g, '+').replace(/_/g, '/');
                        while (b64.length % 4) b64 += '=';
                        const json = JSON.parse(atob(b64));
                        const id = String((json && (json.id || json.uid || json.user_id)) || '');
                        if (/^\\d{5,20}$/.test(id)) out.selfUid = id;
                    } catch (e) {}
                }
            }
        } catch (e) {}
        try {
            const html = document.documentElement && document.documentElement.innerHTML || '';
            const m = html.match(/"user_id"\\s*:\\s*"?(\\d{8,20})"?/)
                || html.match(/"uid"\\s*:\\s*"?(\\d{8,20})"?/)
                || html.match(/"uid_str"\\s*:\\s*"(\\d{8,20})"/);
            if (m && !out.selfUid) out.selfUid = m[1];
            const w = html.match(/"webid"\\s*:\\s*"?(\\d{15,})"?/);
            if (w) out.webid = w[1];
        } catch (e) {}
        // IndexedDB secure-store 异步，这里同步路径先返回 ls/cookie；主进程可再跑 async 版
        out.ready = !!(out.privateKeyPem && out.tsSign && out.ticket);
        return out;
    })()`;
}

/** 异步读取 IndexedDB secure-store */
function securityMaterialIdbScript() {
    return `(async () => {
        const out = { privateKeyPem: '', publicKeyRaw: '', ticket: '', tsSign: '', clientCert: '', identityToken: '', idbKeys: [] };
        function grabToken(blob) {
            if (out.identityToken || blob == null) return;
            try {
                const s = typeof blob === 'string' ? blob : JSON.stringify(blob);
                const m = s && (s.match(/Cj[A-Za-z0-9_\\-]{16,}/)
                    || s.match(/"(?:token|identity_token|im_token|ws_token)"\\s*:\\s*"([^"]{16,})"/i));
                if (m) {
                    const tok = String(m[1] || m[0] || '').trim();
                    if (tok.length >= 16 && tok[0] !== '{' && tok[0] !== '<') out.identityToken = tok;
                }
            } catch (e) {}
        }
        function dig(wrapper) {
            try {
                const w = typeof wrapper === 'string' ? JSON.parse(wrapper) : wrapper;
                if (!w) return null;
                if (typeof w.data === 'string') {
                    try { return JSON.parse(w.data); } catch (e) { return w.data; }
                }
                return w.data || w;
            } catch (e) { return null; }
        }
        try {
            if (!indexedDB.databases) return out;
            const dbs = await indexedDB.databases();
            for (const info of dbs || []) {
                const name = info && info.name;
                if (!name) continue;
                if (!/secure|security|sdk|im|ticket|identity|token/i.test(name) && name !== 'secure-store') continue;
                const db = await new Promise((resolve, reject) => {
                    const req = indexedDB.open(name);
                    req.onerror = () => resolve(null);
                    req.onsuccess = () => resolve(req.result);
                });
                if (!db) continue;
                const stores = Array.from(db.objectStoreNames || []);
                for (const storeName of stores) {
                    try {
                        const rows = await new Promise((resolve) => {
                            const tx = db.transaction(storeName, 'readonly');
                            const st = tx.objectStore(storeName);
                            const req = st.getAllKeys ? st.getAll() : null;
                            if (!req) { resolve([]); return; }
                            req.onsuccess = () => resolve(req.result || []);
                            req.onerror = () => resolve([]);
                        });
                        // also key-value walk
                        await new Promise((resolve) => {
                            try {
                                const tx = db.transaction(storeName, 'readonly');
                                const st = tx.objectStore(storeName);
                                const cursorReq = st.openCursor();
                                cursorReq.onsuccess = (ev) => {
                                    const cursor = ev.target.result;
                                    if (!cursor) { resolve(); return; }
                                    const key = String(cursor.key);
                                    const val = cursor.value;
                                    out.idbKeys.push(name + '/' + storeName + '/' + key);
                                    const data = dig(val) || dig(val && val.value) || val;
                                    if (key.indexOf('crypt_sdk') >= 0 || (data && data.ec_privateKey)) {
                                        if (data && data.ec_privateKey) out.privateKeyPem = String(data.ec_privateKey);
                                    }
                                    if (key.indexOf('cert_key') >= 0) {
                                        const s = (data && data.data) || data;
                                        if (typeof s === 'string' && s.indexOf('pub.') === 0) out.publicKeyRaw = s.replace(/^pub\\./, '');
                                    }
                                    if (key.indexOf('sign_data') >= 0 || (data && data.ts_sign)) {
                                        if (data.ticket) out.ticket = String(data.ticket);
                                        if (data.ts_sign) out.tsSign = String(data.ts_sign);
                                        if (data.client_cert) out.clientCert = String(data.client_cert).replace(/^pub\\./, '');
                                    }
                                    grabToken(val);
                                    grabToken(data);
                                    const blob = typeof val === 'string' ? val : JSON.stringify(val || '');
                                    grabToken(blob);
                                    cursor.continue();
                                };
                                cursorReq.onerror = () => resolve();
                            } catch (e) { resolve(); }
                        });
                    } catch (e) {}
                }
                try { db.close(); } catch (e) {}
            }
        } catch (e) {}
        out.ready = !!(out.privateKeyPem && out.tsSign);
        return out;
    })()`;
}

module.exports = { securityMaterialProbeScript, securityMaterialIdbScript };
