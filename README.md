# 晨曦本地题库 · macOS 桌面适配版

这是 [晨曦题库](https://tiku.wankk.cn/download) 官方「晨曦本地题库」v1.2.3 源码的 **macOS 桌面端适配分支**。在保留官方本地 HTTP 服务、安全策略和题库逻辑的基础上，补全了 Electron 桌面版在 macOS 上的原生体验与打包支持。

原项目版权归 `晨曦题库 contributors` 所有，以 [MIT License](LICENSE) 开源。本仓库不包含在线网站代码、用户数据、AI Key 或 OCS Token。

## 与官方原版相比改了什么

官方源码包（`local-app` + `desktop`）已具备跨平台运行基础，但桌面壳仍有部分 Windows 专属细节。本分支只做了面向 macOS 的桌面适配，`local-app/server.mjs` 服务端核心逻辑保持与官方一致：

- **原生窗口红绿灯位置与标题栏布局**：适配 macOS 左侧关闭/最小化/缩放按钮（`trafficLightPosition`），标题文字自动右移不再与按钮重叠，窗口可正常拖动。
- **macOS 原生应用菜单与快捷键**：保留顶部应用菜单与编辑菜单，使 `⌘C` / `⌘V` / `⌘A`（复制/粘贴/全选）和 `⌘Q`（退出并关闭本地服务）正常工作；新增 `⌘⇧H` 后台隐藏到托盘。
- **正确的数据目录展示**：界面「AI 设置 → 本地数据」中不再写死显示 `%APPDATA%\chenxi-local\data`，而是显示 macOS 实际路径 `~/Library/Application Support/chenxi-local/data`，点击「打开数据目录」可直接在 Finder 中打开。
- **macOS 图标与安装包打包**：新增 `desktop/assets/icon.icns`、`package:mac`（Apple Silicon arm64）与 `package:mac:intel`（Intel x64）脚本，以及 `.github/workflows/build-mac.yml` 自动构建流水线。

## 下载与安装

### 方式一：使用打包好的 DMG（推荐）

在仓库的 **GitHub Releases** 页面下载：

- Apple 芯片（M1/M2/M3/M4 等，arm64）：`chenxi-local-mac-arm64.dmg`
- Intel 芯片：`chenxi-local-mac-intel.dmg`（需用 `npm run package:mac:intel` 构建）

安装方法：打开 DMG，把「晨曦本地题库」拖进「应用程序」文件夹后双击打开。

> **关于“无法验证开发者”提示**：本项目默认不配置 Apple 开发者签名（`identity: null`）。首次打开如果 macOS 提示无法打开，请在「应用程序」里右键该 App 选择「打开」，或在「系统设置 → 隐私与安全性」中点击「仍要打开」。不要为此关闭系统全局 SIP 保护。

### 方式二：从源码运行（无需打包）

需要本机安装 Node.js 和 npm（建议使用 Node.js 24+；桌面窗口本身内置 Electron 自带的 Node 运行时）。

```sh
cd desktop
npm ci
npm start
```

启动后会直接弹出桌面窗口，并在本机 `http://127.0.0.1:3210` 开启仅限本机访问的服务。同一时间只能运行一个实例（重复双击会自动聚焦已有窗口）。

> 国内网络直连 GitHub 下载 Electron 较慢时，可在执行 `npm ci` / `npm start` 前设置镜像环境变量：
> `export ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"`
> 打包时如遇 electron-builder 下载工具较慢，可同时设置 `export ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"`。

### 方式三：自己打包 DMG

```sh
cd desktop
npm ci
npm run package:mac          # Apple 芯片 arm64
# 或 npm run package:mac:intel  # Intel x64
```

构建产物位于项目根目录的 `outputs/desktop-dist/`（`.dmg` 安装镜像与 `.zip` 免安装包）。

## 与 OCS 网课助手配合使用

1. 打开 App 后，先在 **「AI 设置」** 里填入你自己的模型平台地址、模型 ID 和 API Key（支持 DeepSeek 官方、硅基流动、阿里百炼、Ollama 等 OpenAI Chat Completions 兼容接口），点击「测试连接」确认可用并保存。
   - 新题会调用你填写的模型接口，费用由对应模型平台收取；已缓存的题目离线直接返回，不消耗模型额度。
2. 进入 App 内的 **「OCS 接入」** 页面，复制页面生成的完整题库配置 JSON（或点击复制按钮），粘贴到 OCS 的 **网课助手 → 通用 → 全局设置 → 题库配置** 中并保存。
3. 确认 OCS 显示「1 个可用题库」。使用 OCS 搜题期间请保持题库 App 运行（可点击窗口顶部「后台运行」最小化到菜单栏托盘）。

> **安全提醒**：「OCS 接入」页面生成的配置里包含你本机题库的访问 Token，只在你自己电脑上的 OCS 里使用，不要分享或提交到公开仓库。如果在界面里点击「重新生成 OCS 配置」，旧 Token 会立刻失效，需要把新配置重新粘贴进 OCS。

## 数据目录与备份

桌面版的数据目录为：

```
~/Library/Application Support/chenxi-local/data
```

- `local.sqlite`：题库缓存、搜题历史与设置
- `master.key`：加密已保存 AI Key 的密钥（**必须与 `local.sqlite` 一起备份**，否则换电脑后已保存的 Key 无法解密）

如果你之前在本机用过其他方式运行的 macOS 版晨曦题库（同样使用上述目录），直接安装本桌面版即可**无缝继承原有题库缓存和设置**，无需迁移。

完整备份方法：先退出题库 App，再整个复制 `data` 文件夹。

## 目录结构

```text
local-app/            # 本地 HTTP 服务与网页界面（核心代码与官方一致）
desktop/              # Electron 桌面窗口、安全策略与打包配置
  assets/icon.icns    # macOS 应用图标
.github/workflows/    # GitHub Actions 自动构建 DMG 配置
LICENSE               # MIT 许可证（保留原版权信息）
```

## 反馈与上游

- 上游项目：晨曦题库（官网 <https://tiku.wankk.cn/download>，官方社区 QQ 群 374682951）
- 本分支的 macOS 桌面适配问题，欢迎在本仓库提交 Issue。Windows 原生使用问题请优先参考官网使用说明或上游社区。

## License

[MIT](LICENSE) — Copyright (c) 2026 晨曦题库 contributors
