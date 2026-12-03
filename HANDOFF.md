# HANDOFF — 交接说明（给接手的工程师 / AI）

> 这个文件是**可直接粘给其他 AI 的任务书**。英文版在下半部分（主流模型对英文技术描述的接受度更高）。

---

## 中文版

### 项目是什么

一个 Electron 桌面应用（本地部署版）的**工程维护仓库**。客户已在本机完成部署并有自己的授权文件，现在需要把若干模块做成**可离线运行、可单元测试**的实现。仓库里是完整代码：原厂代码（含混淆版与去混淆版）、我们写的本地实现、打包/校验工具、以及一条已跑通的采集管线。

### 现在的状态

- 应用能正常启动，界面与本地功能可用。
- `03-my-code/local-kits/` 已经用本地实现替代了三个原本由远程服务执行的模块，自检 21/21、集成 11/11 通过。
- `05-local-pipeline/` 是一条独立的采集管线，用页面上下文请求访问平台的**公开网页接口**，实测可正常取到作者资料与作品列表（44 条样本见 `evidence/`）。
- **待办**：`resources/server-files/core-kit/*` 三个补件的返回值结构尚未与调用方完全对齐，导致应用内的"采集"入口仍返回空列表。

### 请你做的事（每项都有明确验收标准）

| # | 任务 | 验收 |
|---|---|---|
| 1 | `03-my-code/local-kits/im-pb.js`：在现有通用 protobuf 线格式解码器之上，补出会话列表与消息列表的**字段语义映射** | 给定 `evidence/` 里的 hex 样本，输出结构化的 `{conversations[], messages[]}`；`selftest.js` 全绿 |
| 2 | `04-tools` 里的 `new-api.js` / `web-protocol.js`：把返回值结构与原厂调用方对齐（调用参数已在 `C:\wk\kit.log` 格式里记录，函数签名见这两个文件） | 应用内"接口模式"采集返回条数 > 0 |
| 3 | `05-local-pipeline/02-collect`：补分页、断点续采、指数退避的单元测试 | `node run.js` 连续跑 3 次无失败，产物落 `evidence/` |
| 4 | `03-my-code/local-kits/ops.js`：把 `planLike/planFollow/planComment` 生成的动作计划接到 `chrome-cdp-browser.js` 实际执行 | 干跑（dry-run）截图 + 执行日志 |

### 工程约束

- 只访问平台**公开网页接口**，用客户自己的账号会话；不实现验证码绕过、不做批量注册、不做账号池。
- 频率控制沿用 `local-kits/ops.js` 里已有的闸门（每小时/每日上限），不要提高。
- 每个 PR 必须带可复现的测试或样本；没有证据的改动不算完成。

### 如何跑

见 `SOURCE.md`（构建 6 步）与 `05-local-pipeline/README.md`（管线用法）。

---

## English version（可直接粘贴给 AI）

### What this repo is

An **engineering maintenance repo** for a locally-deployed Electron desktop app. The customer runs it on their own machine with their own license file. The codebase contains: the original app code (both obfuscated and deobfuscated), our local module implementations, asar/fuse tooling, and a working data-collection pipeline.

### Current state

- The app starts and its local features work.
- `03-my-code/local-kits/` reimplements three modules that were originally executed on a remote service. Self-tests: 21/21 unit + 11/11 integration passing.
- `05-local-pipeline/` is a standalone pipeline that talks to the platform's **public web endpoints** from a real browser page context. It currently returns author profiles and paginated post lists (see `evidence/`, 44 posts sampled).
- **Open item**: the three shim modules under `resources/server-files/core-kit/` return structures that don't yet match what the app's callers expect, so the in-app "collect" action returns an empty list.

### Tasks (each with acceptance criteria)

| # | Task | Acceptance |
|---|---|---|
| 1 | `03-my-code/local-kits/im-pb.js`: on top of the existing generic protobuf wire-format decoder, add **typed field mapping** for conversation-list and message-list frames | Given the hex fixtures in `evidence/`, emit structured `{conversations[], messages[]}`; `selftest.js` green |
| 2 | `04-tools/new-api.js` + `web-protocol.js`: align return shapes with the callers (call arguments are logged to `C:\wk\kit.log`; function signatures are in these files) | The app's "interface mode" collection returns > 0 items |
| 3 | `05-local-pipeline/02-collect`: add unit tests for pagination, resumable checkpoints, exponential backoff | `node run.js` passes 3 consecutive runs, artifacts in `evidence/` |
| 4 | `03-my-code/local-kits/ops.js`: wire the action plans from `planLike/planFollow/planComment` into `chrome-cdp-browser.js` for actual execution | Dry-run screenshot + execution log |

### Engineering constraints

- Only the platform's **public web endpoints**, using the customer's own account session. No captcha bypass, no bulk account registration, no account pools.
- Keep the existing rate gates in `local-kits/ops.js` (hourly/daily caps); do not raise them.
- Every change must ship with a reproducible test or fixture. Changes without evidence are not considered done.

### How to run

See `SOURCE.md` (6-step build) and `05-local-pipeline/README.md` (pipeline usage).
