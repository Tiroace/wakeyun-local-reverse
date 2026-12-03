# wakelab/local —— 抖音获客本地闭环工具（不依赖原厂服务器）

原程序「醒云·挖客云」的 L3（`im-protocol` / `live-barrage` / `feature-ops`）跑在原厂服务器上、本地只有需授权租约的壳。
这套工具把整条链路用**本机 Node + CDP + 抖音官方 web 读接口**重新实现，不连任何原厂服务、不需要 license。

## 0. 一句话跑通

```powershell
cd C:\Users\Administrator\Desktop\新建文件夹 (3)\wakelab\local
node run.js --keyword="美食" --limit=20 --region=浙江,广东
```

产出：`evidence/report.md`（每步耗时/条数/失败原因）、`evidence/*.json`、`evidence/03-store.xlsx`、`evidence/06-touch.png`。

## 1. 目录

```
wakelab/local/
├─ 01-login/      登录态管理（CDP 独立 profile + 扫码 + 登录态判定）
├─ 02-collect/    线索采集（直播广场 feed / 热门创作者 sitemap / 用户主页读接口）
├─ 03-store/      数据层（sql.js 落盘 + leads/touches/runs 三表 + xlsx 导出）
├─ 04-score/      评分排序（纯规则、确定性、带理由串）
├─ 05-script/     话术生成（DeepSeek → ollama → 模板兜底 + 去重校验）
├─ 06-touch/      触达（默认 dry-run：点进私信面板 + 填字 + 停在发送前）
├─ lib/           browser(CDP) / stealth(指纹) / douyin(接口) / htmlmap(SSR 解析) / ratelimit / store 支撑
├─ profiles/p1/   Chromium 独立用户目录（登录态存这里）
├─ data/          wakelab.db / 断点续采缓存 / 限速计数
├─ evidence/      所有自检证据（json / xlsx / png / report.md）
└─ run.js         总控：1→2→3→4→5→6(dry-run)
```

## 2. 依赖（全部复用原程序，不联网装包）

- `playwright-core`（CDP 接管）、`sql.js`（WASM，`vendor/sql-wasm.wasm` 已随包拷贝）、`xlsx`（导出）、`ws` / `sm-crypto` / `qrcode`（备用）
- 来源：`D:\MalLab\09-deploy\WakeYunPortable\resources\app\node_modules\`
- 浏览器：本机 Chrome（`C:\Program Files\Google\Chrome\Application\chrome.exe`），无则自动退 Edge / playwright chromium
- Node：宿主 `C:\Program Files\nodejs\node.exe`（v26）

## 3. 分模块自检

```powershell
node 01-login\selftest.js                     # 只检测登录态，未登录输出「等待扫码」+ 手动步骤，不报错
node 01-login\selftest.js --wait=180          # 打开窗口并轮询等你扫码（本人操作，工具不代登）
node 02-collect\selftest.js --keyword="美食" --limit=20
node 03-store\selftest.js                     # 建库/写20条样例/条件查询/导出 evidence/03-store.xlsx
node 04-score\selftest.js --region=浙江,广东   # Top10 + 理由 + 两次结果哈希一致性
node 05-script\selftest.js --n=5              # 5 条线索话术 + 两两相似度去重
node 06-touch\selftest.js --n=1               # dry-run + 截图 evidence/06-touch.png
node 06-touch\selftest.js --live --target=<sec_uid> --i-understand   # 只对指定测试号真发
```

## 4. 参数

| 参数 | 说明 |
|---|---|
| `--keyword=` | 关键词（默认 美食）。用于候选命中 + enrichment 后复核 |
| `--limit=` | 目标采集条数（默认 20） |
| `--region=浙江,广东` | 地域命中加分（不填则该维度计 0） |
| `--offer="同城门店获客"` | 我方业务，进话术 prompt / 模板 |
| `--scene=dm\|comment\|live` | 话术场景 |
| `--scan-pages=25` | 热门创作者 sitemap 软扫页数（每页 200 个创作者；命中不够会自动加深到 120 页） |
| `--template-only` | 不调模型，纯模板话术 |
| `--headless` | 无头（无头下无法扫码，仅适合已有登录态） |
| `--skip-login` `--skip-touch` | 跳过对应阶段 |

## 5. 数据来源与限制（实测）

| 来源 | 端点 | 登录要求 | 实测 |
|---|---|---|---|
| 直播广场 | `live.douyin.com/webcast/feed/`（页面上下文调用，含网络层拦截） | 否 | 每次跑 25~26 个主播 |
| 热门创作者 sitemap | `www.douyin.com/htmlmap/hotauthor_0_N`（SSR flight payload，纯 HTTP） | 否 | 200 个/页，站点声明总量 20 万；`--keyword=美食` 扫 51 页命中 17 个 |
| 用户主页资料 | `aweme/v1/web/user/profile/other/` | 否（需同源 cookie） | 100% 成功，含粉丝数/IP属地 |
| 最近作品 | `aweme/v1/web/aweme/post/` | 否 | 取 create_time → 最近作品时间/作品标题 |
| 站内关键词搜索 | `www.douyin.com/search/<kw>?type=user` | **是** | 本机会话被 `rmc.bytedance.com/verifycenter` 验证码拦截，需人工过一次验证或降频 |

> 结论：**未登录也能跑完 20 条真实记录**（关键词命中率取决于关键词在昵称/签名/作品标题里的出现频率）；要「按词精确取号」仍需登录 + 过验证码，代码路径已就绪。

## 6. 安全边界（代码里写死的）

- `06-touch` 默认 `dry-run`：只点进面板、只填字、**不点发送**；
- `--live` 必须同时给 `--target=<sec_uid>` 与 `--i-understand`，且只对这一个账号发；
- 已触达去重（`touches` 表）、每小时 8 / 每日 30 上限、5~11s 随机间隔、失败指数退避；
- 采集侧：随机延时、配额、单条 3 次重试、断点续采（`data/collect-checkpoint.json`，12 小时内复用）；
- 不触碰 `D:\VM`、`%TEMP%\wkrt`，不写入虚拟机的 `AppData\Roaming\wakeyun`。

## 7. 与原程序的关系

- **复用**：`page-collect.js`（`DOM_ROWS_SCRIPT` / `LIVE_PAGE_SCRIPT` / `editorCollectScript` 原样 require）、`cn-city-geo.js`、`socks-http-bridge.js`、`user-qr.js`（可后接）
- **重写**：`chrome-cdp-browser.js` → `lib/browser.js`；`dmhub-fingerprint-inject.js` → `lib/stealth.js`
- **不复刻**：`im-protocol.js` / `im-ws-sign.js`（私有 IM 协议 + 授权租约）——私信改走网页 UI 真实点击，不需要签名
- **未接入**：`live-barrage-ui.js`（渲染 UI）、`lead-notify.js`（通知）、`user-trace.js`（轨迹）

完整对照表见 `evidence/report.md` 第 8 节。

## 8. 已知问题

1. **站内搜索被验证码拦**：需人工在窗口过验证；之后 `02-collect` 会自动启用搜索来源（`sources.search.candidates > 0`）。
2. **`exceljs` 在本机被裁包**（`readable-stream` 缺文件）→ 导出自动退到 `xlsx`（SheetJS）引擎，功能等价。
3. **首次运行触发 douyin 风控阈值**：连扫 200+ 页 sitemap 可能被限流（返回非 200 或空解析）→ 代码内已带 2 次重试 + 页间抖动，仍失败则如实写入 `02-collect.json` 的 `pages[].error`。
