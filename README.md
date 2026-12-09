# CloudLite

<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="CloudLite Logo" width="96" height="96" />
</p>

<p align="center">
  <strong>一款轻量、现代、原生驱动的 Linux 网易云音乐桌面客户端</strong>
</p>

<p align="center">
  基于 Tauri v2 · React 19 · Rust · GStreamer 构建 · 纯本地原生 EAPI 协议 · 零外部后端服务依赖
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Linux%20x86__64-FCC624?style=flat-square&logo=linux&logoColor=black" alt="Linux x86_64" />
  <img src="https://img.shields.io/badge/Tauri-v2-24C8D8?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/Rust-Edition%202021-DEA584?style=flat-square&logo=rust&logoColor=black" alt="Rust" />
  <img src="https://img.shields.io/badge/Audio-GStreamer%20Native-10B981?style=flat-square" alt="GStreamer Native" />
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License" />
</p>

---

## 🖼️ 界面预览

<p align="center">
  <img src="docs/screenshots/playlist-view.png" alt="CloudLite 歌单与悬浮液态玻璃播控栏" width="92%" />
  <br />
  <sub>主界面歌单列表与底部悬浮液态玻璃播控栏（支持无损 FLAC / Hi-Res 音质与真实采样率标识）</sub>
</p>

<!-- 如需补充最新版本截图，可将截图放入 docs/screenshots/ 并取消下方注释：
<p align="center">
  <img src="docs/screenshots/discover-view.png" alt="CloudLite 发现与歌单主界面" width="48%" />
  <img src="docs/screenshots/now-playing.png" alt="CloudLite 沉浸式全屏播放页与实时山峰音波" width="48%" />
</p>
-->

---

## ✨ 特性亮点

### 🎧 Linux 原生 GStreamer 音频引擎
- **零外部播放器依赖**：基于 `gstreamer-rs` 进程内驱动 `playbin3`（`audioconvert ! spectrum ! autoaudiosink`），原生适配 PipeWire / PulseAudio 及蓝牙音频设备，无需额外安装外部命令行播放器。
- **渐进式本地缓存与极速 Seek**：开启 `downloadbuffer` 渐进式下载缓存并调优 HTTP 缓冲阈值，已缓存区间拖动进度毫秒级瞬时响应；拖动加载期间播控状态保持稳定不闪烁。
- **多档高品质音频**：支持 **标准 (128k)**、**极高 (320k)**、**无损 FLAC**、**Hi-Res (24bit)**、**沉浸环绕声** 等多档音质切换，自动音质降级兜底，并通过 GStreamer caps 实时上报真实输出采样率。
- **256 频段真实实时 FFT 频谱**：按需启停（仅打开全屏播放页时启用，后台零开销），通过 256 频段对数人耳听觉映射与动态基底对比度扩展驱动前端实时声波可视化。

### 🎨 沉浸式全屏播放体验
- **动态 5 色流体氛围背景**：自动从当前歌曲封面提取 5 色柔彩调色板与主色，结合 WCAG 4.5:1 对比度校准生成 `--np-*` 主题变量，支持「流体动态 / 静态流光 / 柔和模糊」三种背景模式。
- **官方 `yrc` 逐字动态歌词**：优先拉取网易云官方逐字时间戳歌词（无逐字时无缝降级至 LRC 逐行歌词），支持 60fps 逐字扫光微抬、景深距离虚化、间奏呼吸三点、翻译「译」与罗马音「音」独立开关，点击任意歌词即可精准跳转。
- **实时流动“山峰”音波进度条**：84 根细腻竖条配合 Catmull-Rom 样条平滑与自适应峰值增益（AGC），将 GStreamer 真实实时频谱塑形为连绵起伏的山峦声波，鼓点、人声与旋律跃然眼前。
- **精致视觉与无闪烁转场**：支持 **大圆角封面 / 深色拟物黑胶唱片** 双形态切换、封面 FLIP 零闪烁飞入/飞出转场动画，以及网易云风格无外框极简播控图标。

### ⚡ 极速加载与本地缓存体系
- **本机 Rust 封面持久化缓存代理**：内置仅监听 `127.0.0.1` 随机端口 + 会话 Token 校验的轻量 HTTP/1.1 封面缓存服务，结合共享 HTTP/2 `reqwest` 连接池、12 并发限流与同 URL 并发去重，持久化落盘至 `~/.cache/cloudlite/covers/`（自动容量淘汰），二次打开封面毫秒级秒出，杜绝破图与卡顿。
- **多层业务数据缓存**：歌单列表/详情（30 分钟）、逐字歌词（7 天）、每日推荐（按日更新）、红心歌曲 ID 集合均支持本地磁盘缓存与断网降级读取。

### 🧩 完整曲库与桌面生态集成
- **纯 Rust 原生 EAPI 协议**：使用 `reqwest` (`rustls-tls`) 直接完成加解密与请求，无需运行任何 Node.js / Python 中间服务。
- **核心听歌功能齐全**：网易云手机 App 扫码登录（凭据优先存入系统密钥环 Secret Service，不可用时自动降级为 `0600` 权限本地文件）、推荐主页、每日歌曲推荐、歌曲/歌手/专辑/歌单多维搜索、红心喜欢、歌单新建/重命名/删除/增删歌曲/排序/收藏、歌曲评论浏览/发布/回复/点赞。
- **Linux 系统托盘**：支持关闭最小化到托盘、托盘菜单播控与状态栏实时歌词显示。

---

## 🏗️ 系统架构

```mermaid
flowchart LR
    subgraph UI["React 19 + TypeScript 前端"]
        Views["发现 / 歌单 / 搜索 / 详情"]
        NowPlaying["全屏沉浸播放页<br/>FluidBackdrop · 逐字歌词 · 山峰音波"]
        CoverUI["CoverImage<br/>内存缓存 + 平滑渐显"]
    end

    subgraph Tauri["Tauri v2 IPC / 事件总线"]
        IPC["Commands & Events<br/>状态 / 进度 / 30fps 频谱"]
        LocalHTTP["127.0.0.1 封面缓存服务<br/>HTTP/1.1 + 会话 Token"]
    end

    subgraph Rust["Rust 核心层"]
        Protocol["Netease EAPI 协议<br/>reqwest + rustls-tls"]
        GST["GStreamer 原生引擎<br/>playbin3 + downloadbuffer + spectrum"]
        Cache["本地持久化缓存<br/>~/.cache/cloudlite"]
        Tray["Linux 系统托盘<br/>菜单播控 + 托盘歌词"]
    end

    Views <--> IPC
    NowPlaying <--> IPC
    CoverUI --> LocalHTTP
    LocalHTTP --> Cache
    LocalHTTP --> Protocol
    IPC <--> Protocol
    IPC <--> GST
    GST --> Tray
    Protocol --> Cache
```

---

## 📦 安装使用（Linux）

### 系统要求

当前预编译 `.deb` 安装包适用于 **`x86_64 (amd64)`** 架构的较新 Debian / Ubuntu 系 Linux 桌面系统：

- **已支持系统**：Ubuntu 22.04 / 24.04、Debian 12 (Bookworm)+、Linux Mint 21 / 22 等（要求 `GLIBC >= 2.34` 与 `libwebkit2gtk-4.1-0`）
- **暂不支持**：Ubuntu 20.04 及更早版本、Debian 11 及更早版本、ARM64 架构设备、Windows / macOS
- **运行环境**：PipeWire 或 PulseAudio 音频服务，以及系统 GStreamer 音频插件（`gstreamer1.0-plugins-base`、`gstreamer1.0-plugins-good`、`gstreamer1.0-libav`）

### 通过 `.deb` 安装（推荐）

从 GitHub **Releases** 页面下载最新的 `CloudLite_<version>_amd64.deb` 后，推荐使用 `apt` 安装以自动补全运行依赖：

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
- **播放无声或报错提示音频引擎启动失败**：请确认系统音频服务（PipeWire / PulseAudio）及 GStreamer 插件（`gstreamer1.0-plugins-base`、`gstreamer1.0-plugins-good`、`gstreamer1.0-libav`）已正确安装。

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
  libxdo-dev \
  libgstreamer1.0-dev \
  libgstreamer-plugins-base1.0-dev \
  gstreamer1.0-plugins-base \
  gstreamer1.0-plugins-good \
  gstreamer1.0-libav
```

### 2. 开发模式运行

```bash
npm install
npm run tauri dev
```

### 3. 运行构建校验与单元测试

```bash
# 前端 TypeScript 类型检查与生产构建
npm run build

# Rust 后端单元测试（协议加解密、逐字歌词解析、GStreamer 管道与频谱、封面缓存等）
cargo test --manifest-path src-tauri/Cargo.toml
```

### 4. 本地编译并安装到当前用户桌面

```bash
./scripts/install-desktop.sh
```

仅更新桌面图标与 `.desktop` 启动器（不重新编译）：

```bash
./scripts/install-desktop.sh --icons-only
```

### 5. 打包 `.deb` 安装包

项目提供了低负载构建脚本（默认限制 `CARGO_BUILD_JOBS=4` 并降低 CPU/IO 优先级，避免编译卡顿）：

```bash
./scripts/build-deb.sh
```

打包完成后，安装包位于 `src-tauri/target/release/bundle/deb/` 目录下。

---

## 🧩 技术栈与项目结构

- **前端**：React 19 · TypeScript · Vite 6 · Tailwind CSS v4 · Zustand 5 · Lucide React
- **桌面框架与后端**：Tauri v2 · Rust · Tokio · Reqwest (`rustls-tls`) · Keyring
- **音频引擎**：`GStreamer`（通过 `gstreamer-rs` 进程内驱动 `playbin3`、`downloadbuffer` 与 `spectrum` 256 频段实时频谱）

```text
.
├── docs/
│   └── screenshots/                # README 展示截图
├── scripts/                        # 本地桌面安装与 .deb 打包脚本
├── src/                            # React 前端源码
│   ├── api/                        # Tauri IPC 命令与事件订阅封装
│   ├── components/                 # 视图与交互组件
│   │   ├── NowPlayingView.tsx      # 沉浸式全屏播放页与封面 FLIP 转场
│   │   ├── FluidBackdrop.tsx       # 5 色 Canvas2D 流体动态背景
│   │   ├── ImmersiveLyricView.tsx  # 60fps 逐字扫光与景深歌词引擎
│   │   ├── SpectrumProgressBar.tsx # 84 根细密实时频谱山峰音波进度条
│   │   ├── VinylTurntable.tsx      # 深色/浅色双形态拟物黑胶唱片机
│   │   ├── NeteaseIcons.tsx        # 无外框极简播控 SVG 图标集
│   │   ├── CoverImage.tsx          # 渐显无破图封面组件
│   │   └── ...                     # 歌单、推荐、搜索、评论、队列、底栏等
│   ├── stores/                     # Zustand 状态管理（认证、曲库、播放器、网络）
│   ├── styles/                     # 全局样式、液态玻璃与动效定义
│   ├── types/                      # TypeScript 类型定义
│   └── utils/                      # 封面主色/流体调色板提取、分档缓存与音质样式
└── src-tauri/                      # Tauri / Rust 后端源码
    ├── icons/                      # 应用多尺寸图标
    └── src/
        ├── commands/               # Tauri 命令接口（auth / library / player）
        ├── platform/               # Linux 系统托盘（tray.rs）与 MPRIS2 预留
        ├── player/                 # 播放队列、AudioBackend 抽象与 GStreamer 引擎
        ├── protocol/               # 网易云 EAPI 加解密、接口与 yrc/lrc 歌词解析
        └── storage/                # 密钥环凭据、本地设置、业务缓存与封面磁盘缓存服务
```

### 本地数据目录

- **配置与降级凭证**：`~/.config/cloudlite/`（`settings.json`、`session.json`）
- **本地持久化缓存**：`~/.cache/cloudlite/`（歌单、每日推荐、逐字歌词及 `covers/` 封面磁盘缓存）

---

## 🗺️ 后续计划

- [x] Linux 系统托盘集成与托盘歌词显示（`src-tauri/src/platform/tray.rs`）
- [x] GStreamer 原生进程内音频引擎与实时 FFT 频谱音波
- [x] 官方 `yrc` 逐字歌词与 5 色流体沉浸式播放页
- [x] 本机持久化封面磁盘缓存服务
- [ ] MPRIS2 D-Bus 系统媒体键与桌面媒体控制支持（已在 `src-tauri/src/platform/mpris.rs` 预留接入点）
- [ ] 音效均衡器（基于 GStreamer `equalizer-10bands`）
- [ ] 更多 Linux 分发格式与架构支持（AppImage / RPM / ARM64）

---

## ⚠️ 免责声明

- 本项目为非官方第三方客户端，仅用于个人学习与技术交流，与网易云音乐官方无任何关联。
- 所有音乐内容、歌词及封面版权归网易云音乐及相关版权方所有，请支持正版音乐。
- 请勿将本项目用于任何商业用途或违反目标平台服务条款的行为。

---

## 📄 开源协议

本项目采用 [MIT License](LICENSE) 开源（请在仓库根目录添加对应 `LICENSE` 文件后发布）。
