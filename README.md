# CloudLite

<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="CloudLite Logo" width="96" height="96" />
</p>

<p align="center">
  <strong>一款轻量、现代的 Linux 网易云音乐桌面客户端</strong>
</p>

<p align="center">
  基于 Tauri v2 · React 19 · Rust · mpv 构建，纯本地原生协议，无需额外运行后端服务
</p>

---

## ✨ 特性亮点

- **零外部服务依赖**：使用纯 Rust（`reqwest` + `rustls-tls`）直接实现网易云 EAPI 协议，开箱即用，无需另行部署 Node.js 或 Python API 服务。
- **mpv 高品质音频引擎**：通过 `mpv` IPC 驱动播放，支持 **标准 (128k)**、**极高 (320k)**、**无损 FLAC**、**Hi-Res (24bit)** 四档音质切换，实时显示实际播放格式、码率与采样率；启动/退出自动清理孤儿 mpv 进程与 socket。
- **现代液态玻璃界面**：悬浮胶囊播控栏、旋转唱片封面、封面主色提取动态氛围背景，以及边缘渐隐的同步滚动歌词（支持点击歌词跳转、翻译「译」与罗马音「音」切换）。
- **核心听歌功能齐全**：
  - 网易云音乐手机 App 扫码登录，登录凭证优先保存至系统密钥环（Secret Service），不可用时自动降级为 `0600` 权限本地文件。
  - 推荐主页、每日歌曲推荐、音乐搜索、红心喜欢/取消喜欢、创建的歌单与收藏歌单浏览。
  - 播放队列管理（插播下一首、追加到队尾、单曲移除、清空）及顺序播放 / 单曲循环 / 随机播放。
  - 本地缓存机制（歌单 30 分钟、歌词 7 天、每日推荐按日缓存），降低重复请求、提升响应速度。

> 💡 欢迎在上传仓库后补充应用主界面与播放详情页截图到此处（例如 `docs/screenshot-main.png`）。

---

## 📦 安装使用（Linux）

### 系统要求

当前预编译 `.deb` 安装包适用于 **`x86_64 (amd64)`** 架构的较新 Debian / Ubuntu 系 Linux 桌面系统：

- **已支持系统**：Ubuntu 22.04 / 24.04、Debian 12 (Bookworm)+、Linux Mint 21 / 22 等（要求 `GLIBC >= 2.34` 与 `libwebkit2gtk-4.1-0`）
- **暂不支持**：Ubuntu 20.04 及更早版本、Debian 11 及更早版本、ARM64 架构设备、Windows / macOS
- **运行环境**：需要正常的音频服务（PipeWire 或 PulseAudio）以及 `mpv`

### 通过 `.deb` 安装（推荐）

从 GitHub **Releases** 页面下载最新的 `CloudLite_<version>_amd64.deb` 后，推荐使用 `apt` 安装以自动补全 `mpv` 等运行依赖：

```bash
sudo apt install ./CloudLite_0.1.0_amd64.deb
```

或者使用 `dpkg` 搭配依赖修复：

```bash
sudo dpkg -i CloudLite_0.1.0_amd64.deb
sudo apt -f install
```

安装完成后，可在应用启动器中搜索 **CloudLite** 启动，或在终端运行 `cloudlite`。

### 常见问题

- **NVIDIA 闭源驱动 + Wayland 环境下出现白屏或渲染异常**：可尝试禁用 WebKitGTK DMABUF 渲染后启动：
  ```bash
  WEBKIT_DISABLE_DMABUF_RENDERER=1 cloudlite
  ```
- **播放无声或报错提示启动 mpv 失败**：请确认系统已安装 `mpv` 且音频服务（PipeWire / PulseAudio）运行正常。

---

## ⌨️ 快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Space` | 播放 / 暂停 |
| `Ctrl + K` | 快速聚焦搜索 |
| `←` / `→` | 快退 / 快进 5 秒 |
| `Ctrl + ←` / `Ctrl + →` | 上一首 / 下一首 |
| `Ctrl + ↑` / `Ctrl + ↓` | 增大 / 减小音量（在播放详情页可直接按 `↑` / `↓`） |
| `Esc` | 收起播放详情页或播放队列抽屉 |

---

## 🛠️ 从源码开发与构建

### 1. 准备依赖

- **Node.js** 18+ 与 npm
- **Rust** 工具链（通过 [rustup](https://rustup.rs/) 安装）
- **Linux 系统依赖**（以 Ubuntu / Debian 为例）：

```bash
sudo apt update
sudo apt install -y \
  mpv \
  build-essential \
  curl \
  wget \
  file \
  libwebkit2gtk-4.1-dev \
  libgtk-3-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev \
  libdbus-1-dev \
  libssl-dev \
  libxdo-dev
```

### 2. 开发模式运行

```bash
npm install
npm run tauri dev
```

### 3. 本地编译并安装到当前用户桌面

```bash
./scripts/install-desktop.sh
```

仅更新桌面图标与 `.desktop` 启动器（不重新编译）：

```bash
./scripts/install-desktop.sh --icons-only
```

### 4. 打包 `.deb` 安装包

项目提供了低负载构建脚本（默认限制 `CARGO_BUILD_JOBS=4` 并降低 CPU/IO 优先级，避免编译卡顿）：

```bash
./scripts/build-deb.sh
```

打包完成后，安装包位于 `src-tauri/target/release/bundle/deb/` 目录下。

---

## 🏗️ 技术栈与项目结构

- **前端**：React 19 · TypeScript · Vite 6 · Tailwind CSS v4 · Zustand 5 · Lucide React
- **桌面框架与后端**：Tauri v2 · Rust · Tokio · Reqwest (`rustls-tls`) · Keyring
- **音频引擎**：`mpv`（通过 Unix Domain Socket JSON IPC 控制）

```text
.
├── src/                      # React 前端源码
│   ├── api/                  # Tauri IPC 调用封装
│   ├── components/           # 视图与交互组件（播控栏、详情页、歌词、队列、歌单等）
│   ├── stores/               # Zustand 状态管理（认证、曲库、播放器）
│   ├── styles/               # 全局样式与液态玻璃效果
│   ├── types/                # TypeScript 类型定义
│   └── utils/                # 封面取色、缩略图、音质样式工具
├── src-tauri/                # Tauri / Rust 后端源码
│   ├── icons/                # 应用多尺寸图标
│   └── src/
│       ├── commands/         # Tauri 命令接口（auth / library / player）
│       ├── platform/         # 桌面平台扩展预留（系统托盘 / MPRIS2）
│       ├── player/           # 播放队列管理与 mpv IPC 控制器
│       ├── protocol/         # 网易云 EAPI 加密与接口实现、歌词解析
│       └── storage/          # 密钥环凭证存储、本地设置与缓存
└── scripts/                  # 本地安装与 .deb 打包脚本
```

### 本地数据目录

- **配置与降级凭证**：`~/.config/cloudlite/`（`settings.json`、`session.json`）
- **本地缓存**：`~/.cache/cloudlite/`（歌单、每日推荐、歌词缓存）

---

## 🗺️ 后续计划

- [ ] Linux 系统托盘集成（已在 `src-tauri/src/platform/tray.rs` 预留接入点）
- [ ] MPRIS2 D-Bus 系统媒体键与桌面媒体控制支持（已在 `src-tauri/src/platform/mpris.rs` 预留接入点）
- [ ] 更多 Linux 分发格式与架构支持（AppImage / RPM / ARM64）

---

## ⚠️ 免责声明

- 本项目为非官方第三方客户端，仅用于个人学习与技术交流，与网易云音乐官方无任何关联。
- 所有音乐内容、歌词及封面版权归网易云音乐及相关版权方所有，请支持正版音乐。
- 请勿将本项目用于任何商业用途或违反目标平台服务条款的行为。

---

## 📄 开源协议

本项目拟采用 [MIT License](LICENSE) 开源（请在仓库根目录添加对应 `LICENSE` 文件后发布）。
