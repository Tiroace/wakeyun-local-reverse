
/* ===== MALLAB: 拦截「开始采集」点击，改走本地桥 =====
 * 原处理会调接口 → op_sign 拒绝。这里在捕获阶段抢先接管，
 * 阻止事件继续传播，用本地桥取数并入库，再刷新列表。
 */
(function () {
    function logc() { try { console.log.apply(console, ['[MALLAB]'].concat(Array.prototype.slice.call(arguments))); } catch (e) { } }

    function findAuthorBox() {
        var tas = Array.prototype.slice.call(document.querySelectorAll('textarea'));
        for (var i = 0; i < tas.length; i++) {
            var ph = String(tas[i].placeholder || '');
            if (ph.indexOf('主页链接') >= 0 || ph.indexOf('作者主页') >= 0 || ph.indexOf('用户ID') >= 0) {
                if (tas[i].getBoundingClientRect().width > 100) return tas[i];
            }
        }
        // 退路：取可见的第一个大文本框
        for (var j = 0; j < tas.length; j++) {
            var r = tas[j].getBoundingClientRect();
            if (r.width > 300 && r.height > 60) return tas[j];
        }
        return null;
    }

    function bind() {
        var btn = document.getElementById('startAuthorPostBtn');
        if (!btn) return false;
        if (btn.__mallabBound) return true;
        btn.__mallabBound = 1;
        btn.addEventListener('click', function (ev) {
            ev.stopImmediatePropagation();
            ev.preventDefault();
            var box = findAuthorBox();
            var raw = box ? box.value : '';
            logc('INTERCEPT 开始采集 input.len=' + raw.length);
            if (!raw.trim()) { logc('INTERCEPT 输入为空，放过原逻辑'); return; }
            if (typeof window.__mallabCollect !== 'function') { logc('INTERCEPT __mallabCollect 未就绪'); return; }
            window.__mallabCollect(raw, '指定作者').then(function (r) {
                logc('INTERCEPT 完成 ' + JSON.stringify(r));
                try { if (typeof updateFilterWorksPendingTip === 'function') updateFilterWorksPendingTip(); } catch (e) { }
                try { if (typeof renderPreAddWorksTable === 'function') renderPreAddWorksTable(); } catch (e) { }
            }).catch(function (e) { logc('INTERCEPT 异常 ' + (e && e.message)); });
        }, true);
        logc('INTERCEPT 已绑定 startAuthorPostBtn');
        return true;
    }

    var tries = 0;
    var timer = setInterval(function () {
        tries++;
        if (bind() || tries > 60) clearInterval(timer);
    }, 500);
})();
