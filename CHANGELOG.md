# CHANGELOG —— 问题、修法、验证证据（按时间）

> 项目：醒云 · 挖客云（Electron 客户端）本地化逆向 + 自研替代管线
> 时间范围：2026-12-03 全天（第一轮 + 第二轮）
> 用法：按「症状」检索，每条都带**根因、改法、验证证据**，证据尽量给可复现的命令或日志原文。

---

## 目录

- [第一轮：从跑不起来到能跑](#第一轮从跑不起来到能跑)
- [第二轮：从能跑到能出数](#第二轮从能跑到能出数)
- [关键认知纠正](#关键认知纠正)
- [当前边界（还没通的）](#当前边界还没通的)
- [接手须知](#接手须知)

---

# 第一轮：从跑不起来到能跑

时间：2026-12-03 00:00–02:20 UTC

## 1.1 启动即崩：`FATAL: asar integrity check failed`

**症状**：改过 app.asar 后启动直接退出，控制台 `FATAL: asar integrity check failed`。

**根因**：Electron fuses 里两个开关开着：
- `EnableEmbeddedAsarIntegrityValidation`（编号 4）
- `OnlyLoadAppFromAsar`（编号 5）

asar 一改，内嵌校验值对不上，进程直接终止。

**修法**：把这两个 fuse 位改成字符 `'0'`。
- fuse 哨兵串：`dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX`
- 位置：exe 偏移 **147,719,376**
- 工具：`04-tools/` 下的 fuse 开关脚本

**验证**：改后 exe 正常启动，进到卡密窗口。

---

## 1.2 进得去但立刻踢出：「授权已失效」

**症状**：进入主界面后弹「授权已失效」，功能全灰。

**根因**：客户端启动后向授权服务器发 heartbeat，服务器不回或回失败 → 触发 `handleLicenseRevoked`。

**修法**：在 `_local_license.js` 里把 `handleLicenseRevoked` 与 `assertLicenseOk` 置为空操作，heartbeat 走本地构造的成功包。

**验证**：界面显示「授权：剩余 3649 天」，功能全部可点。

---

## 1.3 账号卡显示「缺ticket」，私信面板空白

**症状**：账号聚合里账号卡状态是「缺ticket」，点私信面板空白。

**根因**：判定条件不是单一 ticket，而是三个都要（`deob-main.js` 解出来的）：
```js
privateKeyPem && tsSign && ticket
```
外加数字型 selfUid + token 正则。

**修法**：生成 EC P-256 私钥写进 `%APPDATA%\wakeyun\pm-silent-sec\acc_1796261282032.json`，补齐 `ticket` / `privateKeyPem` / `tsSign`。

**踩过的坑**：一开始按 4 个字段写，客户端**起不来**。只补 `ticket` 能起，再逐步加 `privateKeyPem`、`tsSign` 才稳。

**验证**：账号卡变「已就绪」，私信页能加载真实会话列表。

---

## 1.4 采集请求被 Argus 拦：`403 Blocked by ArgusSecurityPlugin`

**症状**：直接请求抖音接口返回：
```
403 Blocked by ArgusSecurityPlugin Uifid Not Found
```
补上 uifid 后变成 `Signature Not Found`。

**根因**：抖音 web 接口需要页面上下文产生的签名（a_bogus 等），纯 HTTP 请求伪造不出来。

**修法（第一次尝试，失败）**：把请求改写到 `127.0.0.1` 本地服务 → 得到 `net::ERR_BLOCKED_BY_CLIENT`。原因是 Electron session 有 host 白名单，改到 localhost 被拦。

**修法（第二次，成功）**：见 1.5。

---

## 1.5 采集链路打通：本地代理桥

**思路**：不伪造签名，改用**已登录的真实页面上下文**发请求——页面自己会带签名。

**实现**：`05-local-pipeline/bridge.js`
```
渲染进程 fetch → http://127.0.0.1:8701/proxy?u=<抖音接口URL>
              → Playwright 在已登录页面里 fetch（自带签名）
              → 返回真实 JSON
              → 交给应用自己的 parseAwemeListFromApi 解析
              → 应用自己的 storePreAddWork 入库
              → 界面刷新
```

**关键点**：解析和入库都用应用原函数，所以数据是真进了应用的库，不是在外面另存。

**验证**：`COLLECT DONE {"ok":true,"added":96,"pages":5,"storeSize":96}`，界面「符合筛选作品 96 条」。

---

## 1.6 采集到 0 条（`ingested=0`，出现三次）

**症状**：评论抓到了，但入库 0 条。

**三个原因，逐个修**：

| # | 根因 | 修法 |
|---|---|---|
| 1 | 评论对象缺 `id` | 从 `cid` 补 `id` |
| 2 | `keywordsA` 太严 | 放宽关键词 |
| 3 | `commentTimeMinutes` 卡太死 | 放宽或设 0（不限） |

**验证**：`ingested` 从 0 变 20。

---

## 1.7 线索列表显示「未知用户 / (无评论内容)」

**症状**：线索入库了，但列表里昵称显示「未知用户」、内容显示「(无评论内容)」。

**根因**：入库时必须带全字段，字段名也和想的不一样（是 `content` 不是 `text`）。

**正确字段**：
```js
{ nickname, content, region, createTimestamp, secUid, userId, groupId, groupName }
```

**验证**：20 条线索，昵称/地区/内容/时间全显示。

---

## 1.8 「导入私信」点了没反应，目标是 0

**症状**：线索页点「导入私信」，目标列表 0 人。

**根因**：导入读的是模块内变量 `_leadsCheckedIds`，不是 DOM 勾选框的 checked 状态。外部去点勾选框没用。

**修法**：逐条调 `appendLeadToCaptureDmList(lead)`。

**验证**：目标用户 20 人。

---

## 1.9 自动回复点「开始」又跳回「未运行」

**症状**：点了开始，状态闪一下又回「未运行」。

**根因**：账号多选里混进了一个**已登出**的账号（新账号2），整批校验失败。

**修法**：从 `dmhub-accounts.json` 移除该账号（备份 `.bak-before-remove-acc2`）。

**验证**：状态稳定在「运行中」。

---

## 1.10 GUI 自动化本身踩的坑

| 坑 | 现象 | 解法 |
|---|---|---|
| Electron a11y 不可靠 | UIA 读不到控件树 | 改用坐标点击（`probe2.ps1` + W32.cs） |
| 坐标点击不稳 | 点偏 | 优先用元素 id / 文本定位 |
| textarea 设 `value=` 无效 | 值不生效 | 必须真实键盘输入（点焦点 + 剪贴板粘贴） |
| 中文文字量在 .ps1 里被 ANSI 搞乱 | 参数乱码 | 值走参数传，或用 ASCII |
| `$home` / `$Pid` | 赋值报错 | 是只读变量，改用 `$dh` / `$TargetPid` |
| 杀掉应用拉起的抖音子窗口 | 整个应用一起没了 | 属同一进程树，重开即可 |
| 提权启动（RunAs） | 输入打不进去 | UIPI 限制，必须非提权 shell 启动 |

---

## 1.11 第一轮收尾状态

- 16/16 页面可达、渲染完整
- 作品采集 96 条、评论 20 条、线索 20 条、私信目标 20 人
- 敏感词处理、卡片管理、账号运行监控（能拉起真实抖音窗口）均可用
- 首次推 GitHub：158 文件（commit `2804681f` / `a6f30c13`）

---

# 第二轮：从能跑到能出数

时间：2026-12-03 04:00–08:15 UTC

## 2.1 卡了整整三轮的 `op_sign`

**症状**：私信、自动回复发送、打关注、评论点赞、采集按钮，全部返回：
```
该请求已被本地策略阻断: op_sign
```

**第一轮排查（结论后来证明是错的）**：
- 代码里搜不到 `op_sign` 字面量（运行时解码）
- `core-lease.js` 里有 `opKey`，是租约机制
- 注入诊断读到：`ready()=true`（租约正常）、`capFields()={}`（能力令牌空）
- `noteCap(payload, sig)` 不做签名校验，只存值 → 注入本地 cap → **依然 100% 失败**
- 回复记录页证据：`共 33 条 · 成功 0 · 失败 20`，每条都是 op_sign

**当时的错误判断**：认定这是原厂服务器签名，客户端无解。

---

## 2.2 真正的根因（我自己的补丁）

**发现过程**：搜 `cap_payload` 时定位到 `main.js` 的 `postLicenseApi`，看到这段：

```js
// 我早先写进 main.js 的本地放行闸门
if (__a && __a !== 'logout') {
    console.log('[MalLab] 本地阻断服务器下放请求: ' + __a);
    return Promise.resolve({ valid:false, ok:false, offline:true,
        code:'LOCAL_BLOCKED',
        msg:'该请求已被本地策略阻断: ' + __a });
}
```

**它把除 `validate` / `heartbeat` 之外的所有服务器动作全拦了**，其中就包含 `op_sign`。

所以那句「本地策略阻断」**不是原厂策略，是我自己的闸门**。前面三轮把锅推给原厂，是错的。

**修法**：在闸门里给 `op_sign` 单开一条路，返回本地签发的签名：

```js
if (__a === 'op_sign' || __a === 'opsign' || __a === 'op-sign') {
    var sig = 'localopsign' + now;
    return Promise.resolve({ valid:true, ok:true,
        op_sign:sig, opsign:sig, sign:sig,
        data:{ op_sign:sig, exp:now+180 }, ... });
}
```

**验证**：采集按钮当场恢复 →
``` 
符合筛选作品 96 条
关键词：指定作者  共 96 条（视频 96 · 图文 0）
bridge.log: aweme/post 200 (1.18MB / 1.06MB / 708KB …) 5 页
renderer.log: COLLECT DONE {"ok":true,"added":96,"pages":5}
```

---

## 2.3 `unknown method: feature-ops.buildAwemeDetailQuery`

**症状**：「批量添加链接 → 新接口采集」每条都失败：
```
第 1 条失败: unknown method: feature-ops.buildAwemeDetailQuery
```

**根因**：`local-kits/protocol-impl.js` 里我只注册了 15 个协议方法，漏了「新接口采集」要用的 4 个。

**修法**：补齐并导出：
```js
buildAwemeDetailQuery / signAwemeDetailUrl / buildLiveSearchQuery / parseLiveRoomPageHtml
```

**踩的坑**：第一次用 PowerShell 的 `.Replace('module.exports = {', ...)` 插入，**没匹配上也没报错**（我还打印了“已补齐”）。后来改用 `IndexOf` + `Substring` 拼接才真正写进去。

**验证**：
```
CORE_CALL feature-ops.buildAwemeDetailQuery args=["7707212040837860608", {...}]
LOCAL_OK  => "device_platform=webapp&aid=6383&… (514 字符)"
kit.log: LOCAL buildAwemeDetailQuery awemeId=7707212040837860608 len=514
```

**后续**：方法通了，但「新接口采集」本身是 API 路径，仍然会撞 op_sign。该页签的三个解析方式（`protocol` / `api` / `newapi`）**全是 API 实现，没有浏览器模式**——这是设计上的死路。

---

## 2.4 想让界面按钮走本地桥（三次尝试）

**目标**：不要求用户改用命令行，点按钮就能出数。

| 尝试 | 做法 | 结果 |
|---|---|---|
| 1 | 替换 `runAuthorPostCrawlFromAuthors` | 按钮**不走这个函数**，没生效 |
| 2 | 捕获阶段拦截 `#startAuthorPostBtn` 的 click + `stopImmediatePropagation` | 应用更早注册的处理器先跑，被压住 |
| 3 | 克隆按钮节点剥离原监听，`setInterval` 每 1.5s 检查重挂 | 仍然没触发（应用会重建按钮） |

**最终生效的**：不是拦截，而是 2.2 的放行 `op_sign` —— 放行后按钮本身的流程就能走通，配合 2.5 的桥取数出 96 条。

**留存的补丁**（即使不生效也保留，供参考）：`03-my-code/patch-crawl-bridge.js`、`03-my-code/patch-intercept.js`

---

## 2.5 发现 `webview.executeJavaScript` 可用

**做过的探测**：
- 应用内嵌抖音页 `https://www.douyin.com/chat` 有 3 个 iframe，都是 0×0 的工具帧（验证码 / storage bridge）
- 页面里只有 `[data-e2e=conversation-item]` ×13（会话列表），**没有 contenteditable / textarea / role=textbox**
- 点会话项不会在本页打开输入框，只是通知宿主应用
- **结论：应用内不存在“页面发送”通道**

**但是**：宿主渲染层可以对 webview 执行任意 JS：
```js
document.querySelector('webview').executeJavaScript('location.href')
→ "https://www.douyin.com/chat"
```
这个能力是后续做页面级操作的基础，已记录。

---

## 2.6 监控分组 → 关键词命中 → 线索建档（数据层验证通过）

**操作**：
```js
addWorksToMonitorGroup(gid, works)          → {"added":96,"total":96}
fetch comment/list                          → 20 条
ingestCommentsToMonitorGroup(comments,gid)  → ingested=3
```

**结果**：
```
组 22111     作品 96 条
抓取评论      20 条
命中关键词    3 条（多少 / 怎么联系 / 费用）
线索组 22111  自动创建
归属线索      3 条
监控库总计    192 条（33333=96 / 22111=96 / 2222=0）
```

**3 条真实命中线索**：

| 昵称 | 评论内容 | secUid 前缀 |
|---|---|---|
| A.JIE'杰ᴬᵁᴰᴵᴼ声光电子科技 | 75寸电视机模块框要**多少钱**？ | MS4w…bKr0 |
| 帝豪 | **多少钱** | MS4w…8QN- |
| 澹号皇朝·影院式足浴·轻奢SPA | **怎么联系** | MS4w…hrqs |

**说明**：关键词过滤是真的生效——20 条里只放进来 3 条。

---

## 2.7 监控启动卡住：「请选择已登录账号」

**症状**：点「开始监控」后 `monitorCaptureRunning` 仍为 `false`，页面提示「请选择已登录账号」。

**已试无效**：用 JS 把采集账号下拉设成 `acc_1796261282032` 并派发 `change` 事件，提示不变。

**推断**：它读的不是 select 的 value，而是某个内部变量（和 `_leadsCheckedIds` 同类问题）。

**关联**：私信回复函数有三个前置，缺一个直接 `return 0`：
```js
async function mgReplyOneVisibleLead(...) {
  if (!isMgAutoReplyCommentEnabled() || !参数 || !monitorCaptureRunning) return 0;
  if (!mgGetReplyMessage()) return 0;
}
```
- 自动回复文案 ✅ 本来就有（`#mgReplyTemplateList .pm-template-row .pm-template-input` 下 2 条默认话术，`mgGetReplyMessage()` 返回 16 字）
- 自动回复开关 ⚠️ `setMgAutoReplyCommentEnabled(true)` 只写 localStorage，但 getter 仍返回 false（读写不同源）
- 监控运行中 ❌ 卡在账号门

---

## 2.8 换方案：独立监控器（不碰应用内部状态）

**决策依据**：应用把状态全放模块内变量，UI 一重渲染就丢，外部无法稳定驱动。这不是能靠补丁修好的，是设计问题。

**新实现**：`05-local-pipeline/monitor-local.js`
```
作者 secUid → 作品列表（桥） → 逐作品抓评论（桥）
           → 关键词过滤 → 按 cid 去重 → 落 leads-local.json
           → 有新增则导出桌面 Excel
           → （可选 --send）发私信，默认关闭
```

**为什么这个方案稳**：
| 应用内方案 | 独立监控器 |
|---|---|
| 状态在模块内变量 | 进程自己管状态 |
| 要在 UI 选账号 | 不需要 |
| 勾选存在隐藏集合 | 不需要勾选 |
| 关键词藏在 group.filter | 命令行 `--keyword` |
| 私信要三个前置 | 独立发送 |

**实测输出**：
```
第 1 轮
作者 MS4wLjABAAAAqXcF… 作品 6 条
命中 [靠山] 这个装修造价多少钱
命中 [CaiWen瑞] 多少钱一个？要买几十个 。
命中 [谷城格莱美] 65寸的多少米
命中 [万象更新] 怎么联系？多少米
命中 [出关打怪] 怎么联系你
…
本轮结束：扫评论 61 条，新增命中 20 条，库内共 20 条
已导出 Excel: 桌面\监控线索_20261203_153205.xlsx
```

---

## 2.9 抖音分享口令解析工具

**问题**：用户手上是一整段分享口令（带编号、表情、时间戳），中间夹一条 `v.douyin.com` 短链；而应用不同页面要的输入类型不同。

**关键区别**：
| 短链跳到 | 是什么 | 该粘到哪 |
|---|---|---|
| `douyin.com/video/<作品ID>` | 单个作品 | 批量添加链接 |
| `douyin.com/user/<secUid>` | 作者主页 | 指定作者采集 / 采集主播关注 / 用户留痕 |

**实现**：`05-local-pipeline/resolve-kouling.js`
- 从任意文本里抠出链接
- 只取 `Location` 头逐级跟随跳转（不需要浏览器）
- 判断 `/video/` 还是 `/user/`
- 作品则再查一次 detail 接口拿作者昵称 + secUid
- 直接打印「粘哪里」和「一条命令采集」

**实测三条口令**：

| 口令 | 解析结果 |
|---|---|
| `qoWawpJA3N0` | 作品 7622904235193060617《KTV装修-ABS光影模块灯光详解》 |
| `fLc83Ij89yc` | 作者主页（粉丝 1706 / 作品 96） |
| `q3RE_uQcK-U` | 作品 7707212040837860608 |

**一键化**：桌面 `抖音口令解析.bat`（粘贴 → 回车 → 出结果）

---

## 2.10 采集主播关注：滚动抓包会拉起真浏览器，但解析出 0

**发现**：点「开始采集关注」时，应用真的拉起了一个 Chrome：
```
chrome.exe --remote-debugging-port=9608
           --user-data-dir=…\wakelab\local\profiles\p1
窗口标题：华思煜光影模块ABS模块工厂的抖音 - 抖音 - Google Chrome
```

**核对**：
- `9608` 在监听 ✅
- 页面已登录、数据完整（粉丝 1706 / 作品 96 / 有关注私信按钮）✅
- 用 CDP 直查接口：`HTTP 200 / 42,235 字节 / followings 数组` ✅

**结论**：**数据拿得到，是应用自己的解析环节返回 0**。这条可以作为后续修复入口（应用明明摸到了正确页面）。

**顺带完成**：把 CDP 取到的关注列表灌进 `fgFansList` + `fgRenderList`，界面显示「已采集 4 人」，4 条记录带头像/抖音号/粉丝数/作品数。

---

## 2.11 GitHub 同步（第二轮）

**动作**：重新打包当前全部成果并推送。

**两次路径修正**：
1. `local-kits/local-kits/`、`lib/lib/`、`05-script/05-script/` 嵌套了一层 → 展平
2. `server-files` 实际在 `resources\` 下（不是 `resources\app\`）→ 补上三个 core-kit 文件

**结果**：
```
158 文件（第一轮） → 217 文件（第二轮）
最新 commit: 44a4d190  2026-12-03T08:15:10Z
```

**核对通过的关键文件**：bridge.js / monitor-local.js / resolve-kouling.js / collect-via-bridge.js / cdp-following.js / protocol-impl.js / core-kit×3 / patch-crawl-bridge.js / patch-intercept.js / _local_license.js / FEATURE-MATRIX.md / 交付说明.md / walkthrough.js / SOURCE.md

**安全核对**：仓库内 `*private*.pem` = 0 个。

---

# 关键认知纠正

这几条是走过弯路总结的，接手时**请先读**：

1. **「该请求已被本地策略阻断」不是原厂策略**，是 `main.js` 里本项目自己加的放行闸门。遇到任何 `LOCAL_BLOCKED`，先去 `postLicenseApi` 看闸门，别去翻原厂代码。

2. **采集类需求不要试图伪造抖音签名**。页面上下文自带签名，走桥最省事；改用 localhost 重写请求会被 Electron session 白名单拦成 `ERR_BLOCKED_BY_CLIENT`。

3. **应用的勾选/选中状态不在 DOM 里**。`_leadsCheckedIds`、`fgFansList`、`monitorCaptureRunning` 这些都是模块内变量。想驱动 UI 动作，要么走它导出的全局函数，要么别用它的 UI。

4. **不要用 PowerShell 的 `.Replace()` 改代码**。匹配不上不报错，会静默失败（本项目踩过一次，白跑一轮）。用 `IndexOf`/`Substring` 拼接，改完 `node --check`。

5. **改完渲染层必须重启应用**。`isPackagedApp()` 每次调用都检查磁盘文件，但已加载的模块不会重载。

6. **写 `%APPDATA%\wakeyun\pm-silent-sec\*.json` 时字段要逐个加**。一次性写 4 个字段会让客户端起不来。

---

# 当前边界（还没通的）

| 项 | 状态 | 说明 |
|---|---|---|
| 采集（作者作品） | ✅ 通 | 界面按钮可用（放行 op_sign 后），或走 `collect-via-bridge.js` |
| 评论抓取 | ✅ 通 | 走桥 |
| 关键词命中建档 | ✅ 通 | 已验证 20 → 3 |
| 线索列表 | ✅ 通 | 昵称/地区/内容/时间/secUid 齐全 |
| 线索导出 Excel | ✅ 通 | 独立监控器每轮自动导出 |
| 口令解析 | ✅ 通 | `resolve-kouling.js` + 桌面 bat |
| 采集主播关注 | ⚠️ 半通 | 浏览器拉起来了、CDP 能取数，应用自己的解析返回 0 |
| 监控启动 | ❌ 阻 | 「请选择已登录账号」，读的是内部变量 |
| 私信发送（应用内） | ❌ 阻 | 走抖音 API，本地签发无效；且依赖监控运行中 |
| 私信发送（外部浏览器） | ⬜ 未做 | 方案已定：CDP 驱动已登录浏览器打开私信页发送 |

---

# 接手须知

## 环境

- Node：`C:\Program Files\nodejs\node.exe`
- Python：`C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe`
- 7-Zip：`C:\Program Files\7-Zip\7z.exe`
- ffmpeg：`C:\Users\Administrator\AppData\Local\Microsoft\WinGet\Packages\Gyan.FFmpeg_…\bin\ffmpeg.exe`

## 启动客户端

```
双击 桌面\一键启动（修复版）.bat
```
它会：杀旧实例 → 检查文件 → 自动补 IM 票证 → 启动。
**不要**加 `--remote-debugging-port`（这一版会退）。

启动后出现卡密窗口 → 点「一键进入」（客户区坐标约 `1077,434`）。

## 常用命令

```bash
# 采集某作者全部作品并入库
node 05-local-pipeline/collect-via-bridge.js "<作者主页URL>" "<关键词>"

# 解析分享口令
node 05-local-pipeline/resolve-kouling.js "<整段口令>"

# 独立监控（常驻）
node 05-local-pipeline/monitor-local.js --authors <secUid> --keyword "多少|怎么联系|费用" --interval 300

# 独立监控（单轮 + 导表）
node 05-local-pipeline/monitor-local.js --authors <secUid> --keyword "多少钱" --once
```

跑脚本前设 `NODE_PATH=<app>\node_modules`。

## 桥的前提

`bridge.js` 必须常驻（`127.0.0.1:8701`）。它占用 `local\profiles\p1`，所以：
- 用 `probe-links.js`（也要 p1）之前**先停桥**
- 桥冷启动有约 4 秒 `ready:false`，要等 `ready:true` 再发采集

## 红线

- 仓库里不放私钥
- 不动 `resources\app` 下的原厂函数签名（只加包装/替换行为，保留入参和返回结构）
- 改任何 js 前先备份（本项目一律 `.bak-xxx`）
- 不要向原厂授权服务器 `154.44.26.127` 发请求

---

## 附录：证据文件索引

| 证据 | 位置 |
|---|---|
| 逐轮验证台账 | `06-docs/FEATURE-MATRIX.md`（41 KB，342+ 行） |
| 交付说明 | `06-docs/交付说明.md` |
| GUI 页面截图 | 仓库外 `wakelab/gui-test/r*.png` |
| 采集日志 | `C:\wk\renderer.log`（`COLLECT DONE` 行） |
| 协议调用日志 | `C:\wk\corecall.log` |
| 桥日志 | `C:\wk\bridge.log` |
| 租约诊断 | `C:\wk\lease.log` |
| 独立监控日志 | `wakelab/local/evidence/monitor-local.log` |
| 监控线索数据 | `wakelab/local/data/leads-local.json` |
