'use strict';
/* ========== MalLab 去服务器化补丁 ==========
 * 原始功能：把 assistAPI.sendWebcamResult / sendMicResult 桥到
 *           ipcRenderer.send('assist-webcam-result' / 'assist-mic-result')
 * 补丁后：暴露同名接口但什么都不发，避免渲染进程报 undefined。
 * ========================================== */
const { contextBridge } = require('electron');
const noop = () => ({ ok: false, error: 'assist-disabled', patched: true });
try {
    contextBridge.exposeInMainWorld('assistAPI', {
        sendWebcamResult: noop,
        sendMicResult: noop
    });
} catch (e) {}
