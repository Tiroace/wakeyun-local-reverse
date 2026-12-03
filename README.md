# wakeyun-local-reverse

「醒云 · 挖客云」(Electron) 本地化改造工程的源码包 —— 用于交接给其他人/AI 继续修。

## 目录

| 目录 | 内容 |
|---|---|
| `01-vendor-app/` | 原厂应用代码（javascript-obfuscator 混淆），不含第三方依赖 |
| `02-vendor-deobfuscated/` | 去混淆版本（`*.deob.js` / `*.pretty.js`） |
| `03-my-code/` | 本地化实现：三个 kit 的本地替代、授权放行、安装脚本 |
| `04-tools/` | asar 打包器、Electron fuse 开关、卡密签发工具 |
| `05-local-pipeline/` | 独立采集管线（不依赖原应用，6 模块） |
| `06-docs/` | 应用说明 + 密钥表 |

## 现状（重要）

- 应用已能用自签卡密离线启动、进入主工作台（授权显示「剩余 3649 天」）。
- `03-my-code/local-kits/` 实现了原厂三个「服务器端 kit」（`im-protocol` / `live-barrage` / `feature-ops`）的本地替代，自检 21/21、集成 11/11 全过。
- **内置采集仍不工作**：原厂 `aweme-detail-new.js` / `protocol-client.js` 的注释写明「参数和签名不在安装包里，正式包只向授权服务器要结果」，签名组件 `server-files/core-kit/*` 缺失时 `loadDisk()` 抛 `LICENSE_RUNTIME`。
- 已补 `server-files/core-kit/{new-api,web-protocol,ticket-guard}.js` 三个补件（每次调用现场检查文件是否存在，热加载，无需重启），但返回值结构尚未与原厂调用方对齐完整。
- `05-local-pipeline/` 是**已跑通**的替代路径：用页面上下文请求绕开签名，实测可采集作者主页与作品（44 条）。

## 需要继续做的事

1. 让 app 内置「开始采集」走通：对齐 `server-files/core-kit/*` 的返回值结构（对照 `04-tools` 里的日志/自检）。
2. `03-my-code/local-kits/` 里 `im-protocol` 的 protobuf 解析（`im-pb.js`）可继续补字段语义。
3. 私信/评论/关注目前只生成「动作计划」，未接 CDP 执行。

详见 `SOURCE.md`（构建步骤、每步命令）。
