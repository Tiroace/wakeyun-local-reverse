/**
 * 打包版藏创作者外壳。本文件不要进混淆名单。
 * tools.js 混淆后 toString() 注进页面会坏；这里用 <webview>.insertCSS，页面删不掉。
 */
const fs = require('fs');
const path = require('path');

let cachedCss = '';
function getCss() {
    if (cachedCss) return cachedCss;
    try {
        cachedCss = fs.readFileSync(path.join(__dirname, 'creator-shell-hide.css'), 'utf8');
    } catch (e) {
        cachedCss = '';
    }
    return cachedCss;
}

function safeUrl(wv) {
    try { return String(wv.getURL() || ''); } catch (e) { return ''; }
}

function applyToWebview(wv) {
    if (!wv || typeof wv.insertCSS !== 'function') return;
    const url = safeUrl(wv);
    if (!/creator\.douyin\.com/i.test(url)) return;
    if (wv.__wkShellCssUrl === url) return;
    const css = getCss();
    if (!css) return;
    try {
        const ret = wv.insertCSS(css);
        if (ret && typeof ret.then === 'function') {
            ret.then(function () { wv.__wkShellCssUrl = url; }).catch(function () {});
        } else {
            wv.__wkShellCssUrl = url;
        }
    } catch (e) {}
}

function attachToWebview(wv) {
    if (!wv || wv.__wkShellCssAttached) return;
    wv.__wkShellCssAttached = true;
    const applyFresh = function () {
        try { wv.__wkShellCssUrl = ''; } catch (e) {}
        applyToWebview(wv);
        injectHideJs(wv);
    };
    try { wv.addEventListener('dom-ready', applyFresh); } catch (e) {}
    try { wv.addEventListener('did-finish-load', applyFresh); } catch (e) {}
    try { wv.addEventListener('did-navigate-in-page', function () {
        applyToWebview(wv);
        injectHideJs(wv);
    }); } catch (e) {}
    applyToWebview(wv);
    injectHideJs(wv);
}

function getHideJs() {
    try { return fs.readFileSync(path.join(__dirname, 'creator-shell-hide.js'), 'utf8'); } catch (e) { return ''; }
}

let cachedCardQuickBarJs = '';
function getCardQuickBarJs() {
    if (cachedCardQuickBarJs) return cachedCardQuickBarJs;
    try {
        cachedCardQuickBarJs = fs.readFileSync(path.join(__dirname, 'card-quick-bar.js'), 'utf8');
    } catch (e) {
        cachedCardQuickBarJs = '';
    }
    return cachedCardQuickBarJs;
}

function injectCardQuickBar(wv, cards) {
    if (!wv || typeof wv.executeJavaScript !== 'function') return;
    const url = safeUrl(wv);
    if (!url || url === 'about:blank' || !/douyin\.com/i.test(url)) return;
    if (/creator\.douyin\.com/i.test(url)) return;
    const js = getCardQuickBarJs();
    if (!js) return;
    let payload = '[]';
    try { payload = JSON.stringify(Array.isArray(cards) ? cards : []); } catch (e) { payload = '[]'; }
    try { wv.executeJavaScript('(' + js + ')(' + payload + ')', true).catch(function () {}); } catch (e) {}
}

function injectHideJs(wv) {
    if (!wv || typeof wv.executeJavaScript !== 'function') return;
    if (!/creator\.douyin\.com/i.test(safeUrl(wv))) return;
    const js = getHideJs();
    if (!js) return;
    try { wv.executeJavaScript(js, true).catch(function () {}); } catch (e) {}
}

module.exports = {
    getCss,
    applyToWebview,
    attachToWebview,
    injectHideJs,
    injectCardQuickBar
};
