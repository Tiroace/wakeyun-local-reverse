/**
 * 依赖解析：一律从原程序 node_modules 复用，不联网安装。
 */
'use strict';
const path = require('path');
const fs = require('fs');
const P = require('./paths');

function requireApp(name) {
  const direct = path.join(P.APP_MODULES, name);
  if (fs.existsSync(direct)) return require(direct);
  // 退路：把原程序 node_modules 加入解析路径后按包名加载
  if (!module.paths.includes(P.APP_MODULES)) module.paths.push(P.APP_MODULES);
  return require(name);
}

function appPath(...segs) { return path.join(P.APP_MODULES, ...segs); }
function appSrc(...segs) { return path.join(P.APP_SRC, ...segs); }

/** 复用原程序 L2 明文零件（page-collect / cn-city-geo / socks-http-bridge） */
function requireAppSrc(file) {
  const p = appSrc(file);
  if (!fs.existsSync(p)) return null;
  try { return require(p); } catch (e) { return { __loadError: String(e && e.message || e) }; }
}

module.exports = { requireApp, appPath, appSrc, requireAppSrc };
