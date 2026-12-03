# GUI 回归测试（每次改完代码必须跑）

## 规则

**任何一次修改（补件、外挂模块、main.js 补丁、安装包重建）之后，必须跑一遍本目录的测试，拿到「全通过」才算修完。**

- 测试由**独立智能体**执行，不由改代码的人自证。
- 报告落盘：`gui-test/report-<时间戳>.md` 与 `.json`，截图 `screen-*.png` / `shot-*.png`。
- 有失败项 → 先定位再改，不允许"改了再说"。

## 跑法

```powershell
node "C:\Users\Administrator\Desktop\新建文件夹 (3)\wakelab\gui-test\gui-test.js"
```

退出码：`0 = 全通过`，`1 = 有失败`。

## 它检查什么

| 检查项 | 判据 |
|---|---|
| 客户端进程 | 存在 `醒云 · 挖客云` 进程 |
| 客户端窗口 | 存在标题含「抖音工具面板 / 卡密验证」的窗口 |
| 窗口无 Error | 标题不含 `Error`（Electron 致命错误框） |
| 整屏截图 | 生成且 > 50 KB（黑屏/空白会被抓到） |
| CDP 页面（可选） | 若客户端带 `--remote-debugging-port=9333` 启动，则逐页读标题/正文/截图，检查有无「网络错误 / 授权失效 / Cannot read property」等阻断文案 |
| `C:\wk\corecall.log` | 无 `LOCAL_ERR`（排除集成自检里故意构造的 `no_such_method`） |
| `local-kits/selftest.js` | 21/21 |
| `local-kits/integration.js` | 11/11 |

## 两种模式

- **CDP 模式**（更严格）：需要客户端以 `--remote-debugging-port=9333` 启动。
  ⚠️ **实测该构建带这个参数会直接退出**（进程数 0、端口不监听；不带参数则正常 6 进程）。
  结论：**当前构建无法进入 CDP 模式**，脚本会自动落到降级模式，这不是故障。
  若将来换 Electron 版本或改了启动逻辑，可再验证这条路。
- **降级模式**（当前唯一可用）：进程 + 窗口标题 + **PrintWindow 直抓窗口内容** + 日志 + 自检。

### PrintWindow 抓图说明（重要）

降级模式早期用 `CopyFromScreen` 抓整屏 —— 但客户端是**提权进程**，测试进程非管理员，
`SetForegroundWindow` / `SetWindowPos` 被 UIPI 拦下，客户端最小化或被全屏窗口遮挡时，
整屏截图里**根本没有客户端**，那个判据形同虚设（这是 gui-tester 实测发现的）。

现在改为 `PrintWindow(hwnd, hdc, PW_RENDERFULLCONTENT=2)` 直接抓窗口自身内容，
最小化/被遮挡也能拿到完整界面（实测 1520×910 / 1560×940 正常出图）。
抓图前会先 `ShowWindow(SW_RESTORE)` 恢复最小化。

## 已知假阳性

`local-kits/integration.js` 里有一条**故意**调用不存在方法的用例（`live-barrage.no_such_method`），
会在 `corecall.log` 里留下一条 `LOCAL_ERR`。测试脚本已排除该模式，不要在别处再当成 bug。
