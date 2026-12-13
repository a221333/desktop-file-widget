# Desktop File Widget 2.0 验证记录

## 云端验证

基准代码为 v1.5.0（a55d718）。云端是 Linux，编译目标是 Windows x64 GNU，使用仓库锁定的依赖。两版均执行了 `cargo check --locked --tests`，OneCommander 版另加 `--features onecommander`。Release 使用 Tauri 的 `--no-bundle` 构建，不包含 NSIS 安装程序。交叉构建的程序需要与对应的 WebView2Loader.dll 一起解压。

在 Linux 独立编译文件操作模块并执行 Rust 测试，1 项通过。该测试读写真实的临时目录，覆盖保留原件、跳过重名、另存两份、显式覆盖、同目录保护、无效路径及 ZIP 解包重名验证。在 Windows 检出中可直接运行：

```powershell
cargo test --locked --manifest-path src-tauri/Cargo.toml files::tests
```

前端测试使用 Python Playwright 和 Chromium，模拟 Tauri IPC。运行命令如下，可用 CHROMIUM 指定本机浏览器路径。对比模式需要本地有基准提交。

```bash
WIDGET_BASELINE=a55d718 python tests/widget.py
```

在 470 × 660 窗口中验证了 Ctrl、Shift 和框选，拖出请求和取消、文件夹拖出限制、归档、粘贴、文本预览、悬停、搜索、类型及日期筛选、快捷键设置请求、隐私切换、文件篮、打包请求及托盘隐藏和恢复。500 条记录滚动到最后一项时仍可访问，列表挂载卡片数低于 30。

| Chromium 前端测试 | JS 堆已用字节 |
|---|---:|
| 旧版空闲，3 次中位数 | 2,045,108 |
| 新版空闲，3 次中位数 | 2,156,588 |
| 空闲差值 | +111,480 |
| 新版 500 项入篮后 | 2,667,428 |
| 再执行 500 次筛选刷新及 100 次文本预览关闭后 | 2,802,100 |

以上数据由 DevTools 在强制垃圾回收后采样。只反映模拟数据下的前端 JS 堆，不包含 Rust 进程、真实文件解码、GPU 或 WebView2 进程组。单次压力测试无法证明长期无泄漏。

## Windows 10/11 实机验收（待执行）

1. 在同一台电脑、同一 WebView2 版本和相同文件集下，分别运行同一版本类型的旧版和新版 Release。两次不要同时启动。使用任务管理器“详细信息”中的主程序 PID。分别等待启动和隐藏到托盘各稳定 60 秒，再对两个状态各采 30 个点。
2. 在 PowerShell 中运行下列脚本。将 1234 替换为旧版 PID，新版启动后用新 PID 替换 5678。隐藏状态用独立的旧版隐藏中位数作为基准。该脚本尚未在云端执行。

```powershell
$baseline = .\tests\memory.ps1 -WidgetId 1234 -Label oldIdle
.\tests\memory.ps1 -WidgetId 5678 -Label newIdle -BaselineMiB $baseline.MedianMiB
```

脚本汇总主程序和其 WebView2 子进程的专用工作集。每 2 秒采样一次，默认约 1 分钟。任一稳定状态的中位数增量超过 20 MiB 会报错。预览期间另记峰值。可加 `-Samples 481 -IntervalSeconds 60 -CsvPath .\memory.csv` 进行 8 小时观察，检查回落是否稳定。

3. 同权限运行 OneCommander 和小组件。使用可丢弃的测试文件，在同盘和跨盘拖出中文名、含空格、跨目录多选文件。确认源文件内容和位置不变，Esc、拖回、重名及无效文件不会误覆盖或误收藏。验证 Windows 剪贴板和资源管理器互操作。
4. 验证系统热键冲突提示、重启后恢复配置、下载及自选目录变更、Word/Excel/CAD 预览组件可用和缺失两种情况、PDF 翻页及大图缩放。预览 100 次后检查进程内存和句柄是否回落。复制与打包大文件时检查峰值、输出完整性和失败时临时文件清理。

目前 Windows 整体内存增量、原生交互和长时间运行均未实测。

## 2.0.1 回归测试

- 在 Linux 独立执行 Rust 表格模块测试，验证稀疏列、隐藏工作表、跨页行号和不存在的工作表。Windows 可运行 `cargo test --locked --manifest-path src-tauri/Cargo.toml spreadsheet::tests`。
- 用 XlsxWriter 生成中文多工作表样例，将 Rust 实际读取的四组结果（第一页、第二页、第二张表、空表）作为 JSON 数组，通过环境变量 `WIDGET_SHEET_PAGES` 指定 JSON 路径，执行 `python tests/widget.py`。不提供该变量时使用内置模拟值。检查数据渲染、切表、分页、空表和失败提示。
- 删除测试仅模拟 Tauri 回收请求，覆盖右键、Esc、Delete、Shift+Delete 不触发、文件夹保护和部分失败反馈。测试不向真实回收站发送文件。
- 待 Windows 实机验证时，仅使用可丢弃的样例文件。检查确认框路径、取消后文件保留、确认后回收站中可还原、恢复后文件内容一致，并确认网络路径和不可回收项目不受影响。
