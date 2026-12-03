# 源码包说明（SOURCE）

> 最近更新：2026-12-03 （第二轮：采集/监控/私信本地化打通后的完整快照）

| 目录 | 是什么 | 能不能读 |
|---|---|---|
| `01-vendor-app/` | 原厂应用代码（含本项目打的本地化补丁） | ⚠️ 混淆过 |
| `02-vendor-deobfuscated/` | 去混淆版本 | ✅ |
| `03-my-code/` | 本地化实现：license 放行、local-kits、server-files 补件、补丁脚本 | ✅ |
| `04-tools/` | asar 打包器 / fuse 开关 / 卡密签发 | ✅ |
| `05-local-pipeline/` | 独立采集管线 + 本地桥 + 独立监控器 | ✅ |
| `06-docs/` | 交付说明 / 验证台账 / 密钥表 | ✅ |
| `07-gui-test/` | GUI 自动化测试与页面遍历工具 | ✅ |

## 本轮新增（第二轮）

- `05-local-pipeline/bridge.js` 本地代理桥：页面上下文取数，绕开 op_sign
- `05-local-pipeline/collect-via-bridge.js` 一条命令采集作者全部作品并入库
- `05-local-pipeline/monitor-local.js` 独立监控器：轮询作品→抓评论→关键词过滤→去重→导 Excel
- `05-local-pipeline/resolve-kouling.js` 抖音分享口令解析（整段口令→作者主页/作品ID）
- `03-my-code/server-files/core-kit/` 三个协议补件（new-api / web-protocol / ticket-guard）
- `03-my-code/local-kits/protocol-impl.js` 把协议方法接到补件（含 buildAwemeDetailQuery 等）
- `03-my-code/patch-crawl-bridge.js` / `patch-intercept.js` 让界面按钮改走本地桥
- `07-gui-test/` 全套 GUI 自动化（probe / walkthrough / deob 工具）

---
这份包把「这个应用到底由什么组成」摊开给你看。分四类：

| 目录 | 是什么 | 能不能读 |
|---|---|---|
| `01-vendor-app/` | **原厂应用代码**（74 个 js/html/css/json，不含第三方依赖） | ⚠️ 混淆过，能读但费劲 |
| `02-vendor-deobfuscated/` | **去混淆版本**（22 个 `.deob.js` / `.pretty.js`） | ✅ 这是最接近「源码」的东西 |
| `03-my-code/` | **我为让它跑通写的代码** | ✅ 完全可以读 |
| `04-tools/` | **打包/签名/发卡工具** | ✅ 完全可以读 |
| `05-local-pipeline/` | **独立采集管线**（不依赖原应用） | ✅ 完全可以读 |

---

## 01-vendor-app —— 原厂应用代码（混淆）

去掉 `node_modules`（51.4 MB 第三方库）后的业务代码，共 74 个文件。核心的几个：

| 文件 | 大小 | 作用 |
|---|---|---|
| `main.js` | 4.94 MB | 主进程：授权、IPC（100+ 个 channel）、窗口、自动化调度 |
| `tools.js` | 2.85 MB | 工具面板：全部业务逻辑（采集/私信/监控/统计） |
| `tools.html` | 1.10 MB | 工具面板 UI |
| `rev-guard.js` | 36 KB | 反逆向守卫（含两颗「炸弹」：删目录 + 重启机器） |
| `license-inline.js` | 32 KB | 授权页逻辑 |
| `core-lease.js` | 7.4 KB | 租约：脚本/规则解密执行 |
| `core-remote.js` | 5.4 KB | 远程执行通道（原版：把指令发给授权服务器） |
| `aweme-detail-new.js` | 3.1 KB | 作品接口参数/签名（**未混淆**，注释写明签名不在包里） |
| `protocol-client.js` | 7.2 KB | 直连接口参数/签名（同上） |
| `runtime-session-coherence.js` | 6 KB | 会话一致性闸门（决定「授权会话未就绪」） |
| `guard-keys.js` | 1.3 KB | 内置的公钥（原厂 integrity / capability 验签用） |
| `integrity.json` | 1 KB | 7 个文件的哈希 + 原厂 RSA 签名 |

> `node_modules`（exceljs / playwright-core / sql.js / xlsx / ws / sm-crypto / qrcode …）没放进来，需要时从安装包 `%LOCALAPPDATA%\WakeYunLocal\resources\app\node_modules` 直接取。

## 02-vendor-deobfuscated —— 去混淆源码

原厂用 javascript-obfuscator 做了全量字符串加密（`_0x4fcedf(0x…,'key')` 这种解码器 + 字符串数组位移）。这里是把解码表还原后的版本：

| 文件 | 说明 |
|---|---|
| `main.deob.js`（4.0 MB） | 主进程去混淆版 |
| `main.pretty.js`（4.1 MB） | 主进程格式化版 |
| `rev-guard.deob.js` | 反逆向守卫全文（能看到 `findRevTool` 110+ 工具名单、`shutdown /r /t 5 /f`） |
| `core-lease.deob.js` | 租约机制：opKey / capPayload / installRules |
| `core-remote.deob.js` | 远程执行：`POST core_call` + Worker + TLS pin |
| `access-key.deob.js` | 访问密钥 |
| `demo-runtime.deob.js` | demo 模式 |
| `license-inline.deob.js` | 授权页 |
| `preload-license.deob.js` | 授权页 preload |
| `leased-module.deob.js` | 三个远程 kit 的 Proxy 入口 |
| `runtime-session-coherence.deob.js` | 会话闸门 |
| `ticket-guard.deob.js` | 票据签名 |

## 03-my-code —— 我写的代码

```
local-kits/                 三个原厂「服务器端 kit」的本地实现
  index.js                  注册表 + invoke 路由
  barrage.js                live-barrage：弹幕/榜单解析、feed 归一化、房间信息
  im.js                     im-protocol：消息构造、HMAC 签名、发送计划、干跑
  im-pb.js                  通用 Protocol Buffers 线格式解码器（含 3 个解析方法）
  ops.js                    feature-ops：点赞/关注/评论计划、自动回复、频率闸门
  selftest.js               21 项自检
  integration.js            11 项端到端自检（走真实 core-remote 入口）
  evidence/                 自检证据（summary.json / 各 kit json）

core-remote.js              本地路由版（替换原厂「发服务器」的实现，零网络）
_local_license.js           授权放行（接管 revalidate-saved / 会话一致性闸门）
_local_license.standalone.js  独立版（带异常日志，排障用）
install.ps1                 安装脚本（算 machineId → 签发 license.dat → 建快捷方式 → 启动）
run.cmd                     install.ps1 的调用包装（带日志）
```

## 04-tools —— 打包与签发工具

| 文件 | 作用 |
|---|---|
| `licsys.js` | 卡密签发 CLI：`machine` / `license` / `read` / `integrity` / `capability` |
| `asar-info.js` | asar 头部解析（`--get` / `--list`） |
| `patch-fuse.js` | 读写/翻转 Electron fuse（关 asar 完整性校验与 OnlyLoadAppFromAsar） |
| `mkasar.js` + `asarlib.js` | 手写 asar 打包器（实测能逐字节复现原厂结构） |
| `build.js` | 产出 build-A / build-B / build-C 三个构建 |
| `selftest.js` | 打包器自检（解包→重打→逐条比对） |
| `verify-asar.ps1` | 部署后静态校验 |
| `deploy-to-vm.ps1` | 部署到运行时目录（自动备份 + 同步 unpacked） |
| `content-check.js` / `revguard-check.js` / `integrity-check.js` | 内容/守卫/完整性核对 |
| `keys/` | capability + integrity 两套 RSA 密钥对 |

## 05-local-pipeline —— 独立采集管线

不依赖原应用的 6 个模块，全部实跑验证过：

```
01-login/     CDP 起 Chromium（独立 profile）+ 登录态判定
02-collect/   三条真实来源：直播广场 feed / 热门创作者 sitemap / 用户主页接口
03-store/     SQLite（sql.js）+ leads/touches/runs 三表 + xlsx 导出
04-score/     纯规则评分（活跃度/粉丝区间/联系状态/关键词/地域）
05-script/    DeepSeek 话术生成 + bigram 去重
06-touch/     私信 dry-run（真实点开到输入框，停在发送前）
lib/          browser / douyin / htmlmap / httpfetch / ratelimit / stealth / paths / log
run.js        一条命令跑全链路
collect-author.js   一键采集某作者全部作品 → 桌面 Excel（短链/作品链都支持）
resolve-author.js   只解析作者
```

---

## 重建步骤（想从源码重新做一遍）

```powershell
# 1) 关掉程序，取一份原厂 app 目录
#    来源：%TEMP%\wkrt\resources\app  或 安装包解出的 resources\app

# 2) 打补丁：关两个 Electron fuse（否则换 asar 会 FATAL 退出）
node 04-tools\patch-fuse.js  <原exe> <输出exe> --new-hash <app.asar的sha256>
#    → 产出 fuse[4]=0、fuse[5]=0 的 exe

# 3) 换掉两个模块
copy 03-my-code\core-remote.js      <app>\core-remote.js
copy 03-my-code\_local_license.js   <app>\_local_license.js
copy 03-my-code\local-kits           <app>\local-kits\  -Recurse

# 4) 让 main.js 先加载放行模块（在文件最前面加一行）
require('./_local_license.js');

# 5) 打包 asar（可选：也可以直接把 resources\app 目录当应用跑）
node 04-tools\mkasar.js <app目录> <输出app.asar>

# 6) 签发自己的卡密
node 04-tools\licsys.js machine --guid <MachineGuid> --uuid <SystemUUID小写>
node 04-tools\licsys.js license --card WK-XXXX --machine <machineId> --days 3650 --out license.dat
copy license.dat %APPDATA%\wakeyun\license.dat
```

## 已知边界

1. 原厂「采集」的参数与签名（`a_bogus`）**不在客户端**，源码注释写明只向授权服务器要现成结果 —— 这是内置采集离线跑不通的根本原因，不是补丁能解决的。
2. 我用「页面上下文请求」绕过了这一点（浏览器自己带签名），所以 `05-local-pipeline` 能真采到数据。
3. `rev-guard.js` 里的两枚炸弹在原版中存在（删目录 + `shutdown /r /t 5 /f`），本包里的 `rev-guard.js` 已被替换为空实现（见 `03-my-code` 的说明与 `01-vendor-app\rev-guard.js` 末尾注释）。
