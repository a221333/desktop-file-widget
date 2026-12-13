<div align="center">

<img src="src-tauri/icons/128x128.png" width="64" alt="Desktop File Widget 图标" />

# Desktop File Widget · 桌面文件小组件

**刚改完的文件，存哪儿了？按 `Alt+Q`，在鼠标旁找回来。**

在 Windows 桌面直接找最近打开、下载和修改的文件。<br />
`Ctrl+F` 按文件名、拼音首字母或路径搜索，`Space` 预览 Excel、PDF 和图片。<br />
跨文件夹收材料？拖进文件篮，一次复制或打成 ZIP。

**[下载 Windows 版](https://github.com/a221333/desktop-file-widget/releases/latest)** · [中文指南](#中文) · [English](#english)

[![Latest release](https://img.shields.io/github/v/release/a221333/desktop-file-widget?label=version&color=2f7cf6)](https://github.com/a221333/desktop-file-widget/releases/latest)
![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-0078d4)
[![MIT License](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)

<img src="docs/readme-v2.0.1.webp" width="1000" alt="2.0.1 界面：左侧是最近文件、收藏和文件篮；右侧是 Excel 工作表的只读预览" />

<sub>2.0.1 前端界面演示，使用示例文件与表格数据 / v2.0.1 UI rendered with sample data.</sub>

</div>

---

## English

**The file you just edited, right at your cursor.** Press `Alt+Q` to summon the widget, `Ctrl+F` to find a file, or `Space` to preview a spreadsheet, PDF, or image. Collect files from different folders in the basket and export one ZIP.

### Why?

Windows hides your recent files behind Explorer's *Quick access* or each app's own "Recent" menu. **Desktop File Widget** puts them right on your desktop as a frosted-glass card, next to a second card of folders and files you use every day, so you can open them with one double-click.

### ✨ Highlights

- **🪶 Tiny & fast:** Rust and Tauri use the system WebView2 runtime. Long lists render visible rows on demand.
- **🕘 Recent files, automatically:** reads the Windows *Recent* list (works with WPS, Office, PDF readers, and any app that registers recent files). Updates by itself the moment you open something.
- **🏷️ Knows the app:** every item shows its real system icon, the app that opens it (*WPS*, *Word*, *Excel*, *Acrobat*…), and when you last opened it.
- **⭐ Pin what matters:** right-click to pin a recent file to the top so it never scrolls away, or remove things you don't want to see.
- **📁 Favorites card:** drag files or folders straight from Explorer, drag tiles to reorder, rename how they're displayed, and spot moved or deleted paths at a glance.
- **🧭 OneCommander edition:** a dedicated build that opens folders and *Show in folder* in [OneCommander](https://onecommander.com/) instead of Explorer. It finds OneCommander automatically (Store, portable, PATH, or the running process).
- **📝 Tracks files opened in OneCommander (OC edition):** OneCommander doesn't write to the Windows *Recent* list, so the OC edition watches the apps it starts and adds the files they open to *Recent files*. You can turn this off in the **⋯** menu.
- **🎨 Looks at home on Windows 11:** frameless translucent cards, three opacity levels, and Chinese-friendly *middle* ellipsis for long file names (`2026春营...台账.xlsx`).
- **🧩 Stays out of the way:** no taskbar button, lives in the tray, remembers its position and size, with optional always-on-top and start-with-Windows.
- **🔒 Private by design:** no telemetry; the only network request is a version check against GitHub Releases. Settings are a single local JSON file.

### 📦 Download

Get the latest version from **[Releases](https://github.com/a221333/desktop-file-widget/releases/latest)**:

| File | Description |
|---|---|
| `DesktopFileWidget-x.y.z-portable.exe` | Standard edition, portable single exe |
| `DesktopFileWidget-x.y.z-setup.exe` | Standard edition installer |
| `DesktopFileWidget-OneCommander-x.y.z-portable.exe` | OneCommander edition, portable |
| `DesktopFileWidget-OneCommander-x.y.z-setup.exe` | OneCommander edition installer |

> Requires Windows 10/11 with WebView2 (already built into Windows 11 and up-to-date Windows 10).
> The binaries are not code-signed. If SmartScreen appears, click **More info → Run anyway**.

**Updating:** the widget checks for new versions on startup (or via **⋯ → 检查更新 (Check for updates)**) and downloads the right file for your edition. Running a newer installer upgrades the existing install in place; your favorites and settings are kept. The standard and OneCommander editions install separately and can coexist.

### 🖱️ Usage

| Action | Recent files | Favorites |
|---|---|---|
| Double-click | Open | Open (folders open in OneCommander in the OC edition) |
| Right-click | Pin to top / Unpin · Show in folder · Add to favorites · Copy path · Remove from list | Open · Show in folder · Rename · Copy path · Remove |
| Drag | Drop on a gap to add a favorite | Reorder at tile edges. Drop files on a folder center to copy |

Drag a card's title bar to move the widget. Use the **⋯** button for settings (opacity, always on top, start with Windows, include folders, OneCommander path…), and the tray icon to show, hide, or quit.

### Version 2.0.1

- Open an XLSX or XLSM file with Space. Switch worksheets from the dropdown. Each page shows up to 40 nonempty rows and 64 populated columns, with original row and column labels. The viewer reads saved values without executing macros or recalculating formulas. Use Open for full formatting or protected workbooks.
- Right-click a file or press Delete on a selection. Review the paths before confirming. The widget asks the Windows Shell to recycle files on local fixed drives, skips folders and unsupported locations, and removes successfully recycled files from widget lists. Esc cancels. Removing a favorite or clearing the basket only removes references.

### Version 2 shortcuts and workflows

- Use **Alt+Q** to summon the widget near the pointer. Change the shortcut or enable auto-hide in **⋯**. Assign separate shortcuts if both editions run together.
- Ctrl-click, Shift-click, drag a box from empty space or use Ctrl+A. Drag selected files outside the window to copy them into OneCommander or Explorer. Folders stay inside the widget. Esc cancels.
- Ctrl+C copies files, Ctrl+Shift+C copies paths and Ctrl+Alt+C copies names. Select a favorite folder and press Ctrl+V to copy into it. For conflicts, choose skip, keep both or replace. Dropping into an external app uses that app’s conflict UI.
- Press Space for preview, arrows for adjacent files, Esc to close. Windows renders PDF pages and images. Text previews read up to 1 MiB. XLSX/XLSM use the built-in read-only table viewer. Other supported Office and CAD files use installed preview handlers with a thumbnail or details fallback. Hover for more information.
- Ctrl+F searches paths, names and Chinese initials across recent items, favorites, the basket and monitored files. Use type/date filters. Cards highlight version numbers and distinguish similar names.
- Downloads uses file creation time in the Windows Downloads directory. Modified includes Downloads and the folders you choose in settings. Each feed retains at most 500 entries. Subdirectories are opt-in.
- Drag files to the bottom basket or use the context menu. It stores paths across restarts. Copy or drag the files together, or save to a new ZIP. Clearing the basket leaves the originals intact. Ctrl+H toggles privacy mode.

For GNU cross-builds, extract the ZIP and keep WebView2Loader.dll next to the executable. See [validation](docs/validation.md) for tests and Windows memory measurement.

### 🛠️ Build from source

Requires Node.js 18+ and Rust (stable).

```bash
npm install
npm run dev        # run in development
npm run build      # standard edition
npm run build:oc   # OneCommander edition
```

Pushing a `v*` tag triggers GitHub Actions, which builds both editions on Windows and publishes a release.

---

## 中文

### 为什么做它？

Windows 的"最近文件"藏在资源管理器的「快速访问」或各个软件自己的菜单里，找起来很麻烦。**桌面文件小组件**把它们直接放到桌面上，做成一张毛玻璃卡片；下面再加一张卡片放你每天都用的文件和文件夹，**双击就能打开**。

### ✨ 软件特色

- **🪶 小巧轻快**：使用 Rust、Tauri 和系统 WebView2。长列表按需渲染，预览按页读取。
- **🕘 自动显示最近文件**：读取 Windows 系统的最近文件列表，WPS、Office、PDF 阅读器等软件打开过的文件都会出现，刚打开的文件马上就能看到。
- **🏷️ 显示打开方式**：每一项都显示系统图标、打开它的软件（WPS / Word / Excel / Acrobat…）和最近打开的时间，比如 `WPS · 09-13 04:14`。
- **⭐ 收藏置顶**：右键可以把重要文件固定在最前面，不会被新打开的文件挤下去；不想看到的也能从列表里移除。
- **📁 常用文件与文件夹**：从资源管理器直接拖进卡片就能收藏，拖动可以排序，还能改显示名称；文件被移动或删除后会变灰提示。
- **🧭 OneCommander 特供版**：文件夹和「定位文件」用 [OneCommander](https://onecommander.com/) 打开，不再弹出资源管理器。会自动查找 OneCommander（商店版、便携版、PATH、正在运行的程序），找不到时会提示你手动选择。
- **📝 记录 OneCommander 中打开的文件（特供版）**：OneCommander 打开文件时不会写入系统「最近」列表，特供版会监测由它启动的程序，把打开的文件加入「最近打开的文件」。可在 **⋯** 菜单中关闭。
- **🎨 和 Windows 11 风格一致**：无边框半透明卡片，背景不透明度有三档可调；长文件名在中间省略，开头和扩展名都看得到（`2026春营...台账.xlsx`）。
- **🧩 不打扰**：不占任务栏，常驻托盘；记住窗口位置和大小；可以设置始终置顶和开机自启。
- **🔒 注重隐私**：不收集任何数据，唯一的联网操作是向 GitHub 查询是否有新版本，所有设置只保存在本地一个 JSON 文件里。

### 📦 下载

到 **[Releases](https://github.com/a221333/desktop-file-widget/releases/latest)** 下载最新版：

| 文件 | 说明 |
|---|---|
| `DesktopFileWidget-x.y.z-portable.exe` | 普通版，便携 exe，双击就能用 |
| `DesktopFileWidget-x.y.z-setup.exe` | 普通版安装包 |
| `DesktopFileWidget-OneCommander-x.y.z-portable.exe` | OneCommander 特供版，便携 exe |
| `DesktopFileWidget-OneCommander-x.y.z-setup.exe` | OneCommander 特供版安装包 |

> 需要 Windows 10/11 和 WebView2（Win11 和保持更新的 Win10 已经自带）。
> 程序没有数字签名，第一次运行如果弹出 SmartScreen 提示，点「更多信息 → 仍要运行」。

**更新方法：** 小组件启动时会自动检查新版本（也可以点 **⋯ → 检查更新**），并下载与你当前版本对应的文件。安装版直接运行新的安装包即可覆盖升级，常用列表和设置都会保留；便携版用新 exe 替换旧的即可。普通版和特供版分别安装，可以共存。

### 🖱️ 使用方法

| 操作 | 最近打开的文件 | 常用文件与文件夹 |
|---|---|---|
| 双击 | 打开 | 打开（特供版中文件夹用 OneCommander 打开） |
| 右键 | 收藏置顶 / 取消收藏 · 定位文件 · 添加到常用 · 复制路径 · 从列表中移除 | 打开 · 定位文件 · 重命名显示名称 · 复制路径 · 移除收藏 |
| 拖拽 | 拖至「常用」空白处收藏 | 拖至边缘排序，拖入文件夹中央复制 |

拖动卡片标题栏可以移动小组件；右上角 **⋯** 菜单里可以调整不透明度、始终置顶、开机自启、最近列表是否包含文件夹、OneCommander 路径等；托盘图标可以显示、隐藏或退出。

两个版本的设置互相独立，可以同时安装。配置文件位置：`%APPDATA%\com.a221333.desktopfilewidget\config.json`（特供版为 `…desktopfilewidget.oc`）。

### 2.0.1 更新

- **Excel 预览**　选中 XLSX 或 XLSM 后按空格，可在上方切换工作表，在下方翻页。每页展示最多 40 个非空行、64 个有值的列，保留原始行号和列标。仅读取已保存的单元格值，不计算公式、不运行宏。隐藏工作表不显示。复杂排版、加密文件或超出预览限制的工作簿请点「打开」。
- **删除文件**　选中一个或多个文件，按 Delete 或右键选择「删除文件到回收站…」。核对原文件路径后点击「移入回收站」，Esc 取消。仅支持本地固定磁盘上的文件，跳过文件夹和不支持回收的位置。回收成功后同步清理对应的收藏、置顶和文件篮记录。「移除收藏」和「清空文件篮」仍只移除记录。

### 2.0 操作指南

- 按 **Alt+Q** 在鼠标附近呼出。可在 **⋯ → 快捷键、预览与监控目录** 修改快捷键或开启失焦隐藏。两个版本同时运行时请分别设置快捷键。
- 按 Ctrl 点选、Shift 连选、从空白处框选或 Ctrl+A 全选当前列表。按住文件拖出窗口，放到 OneCommander 或资源管理器即可复制。仅允许文件拖出，Esc 可取消。
- Ctrl+C 复制文件，Ctrl+Shift+C 复制路径，Ctrl+Alt+C 复制文件名。选中常用文件夹后按 Ctrl+V 复制到该目录。内部归档遇到重名会提示跳过、保留两份或确认覆盖，未选择时不写入。外部拖放由目标程序处理重名。
- 悬停约半秒查看详情。单击选中后按空格预览，左右键切换文件，Esc 关闭。PDF 逐页渲染，图片支持缩放，文本仅读取前 1 MiB，文件夹每页 40 项。XLSX、XLSM 使用内置只读表格预览，其他受支持的 Office 和 CAD 文件使用 Windows 已注册的预览组件，缺少组件时显示可用的缩略图、详情和打开按钮。
- Ctrl+F 打开搜索与筛选，输入文件名、拼音首字母或路径可跨列表查找。支持按类型和日期过滤。相似文件名突出显示日期、编号及版本差异，同名项显示父目录。
- 「最近下载」按下载文件夹中文件的创建时间排列。「最近修改」包含下载文件夹及手动添加的监控目录。两个列表各保留最多 500 条。子目录需主动勾选，变动合并后刷新。
- 拖到最下方的文件篮或用右键加入。支持整篮复制、全选拖出、另存为新 ZIP。重启后恢复路径，清空只会移除记录。按 Ctrl+H 开关隐私模式。

本次 GNU 交叉构建的 ZIP 需要完整解压，保持 `WebView2Loader.dll` 和程序在同一目录。详见[验证记录及内存测量方法](docs/validation.md)。

### 🛠️ 从源码构建

需要 Node.js 18+ 和 Rust（stable）。

```bash
npm install
npm run dev        # 开发运行
npm run build      # 普通版
npm run build:oc   # OneCommander 特供版
```

推送 `v*` 标签后，GitHub Actions 会在 Windows 上自动构建两个版本并发布到 Release。

---

<div align="center">

MIT License · Made with ❤️ and [Tauri](https://tauri.app/)

</div>
