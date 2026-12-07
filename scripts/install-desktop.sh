#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

install_icons_and_desktop() {
  echo "同步多尺寸桌面图标..."
  for size_dir in 128x128 256x256 512x512; do
    mkdir -p "$HOME/.local/share/icons/hicolor/$size_dir/apps"
  done
  install -m 644 "$ROOT_DIR/src-tauri/icons/128x128.png" "$HOME/.local/share/icons/hicolor/128x128/apps/cloudlite.png"
  install -m 644 "$ROOT_DIR/src-tauri/icons/128x128@2x.png" "$HOME/.local/share/icons/hicolor/256x256/apps/cloudlite.png"
  install -m 644 "$ROOT_DIR/src-tauri/icons/icon.png" "$HOME/.local/share/icons/hicolor/512x512/apps/cloudlite.png"

  mkdir -p "$HOME/.local/share/applications"
  cat > "$HOME/.local/share/applications/cloudlite.desktop" << EOF
[Desktop Entry]
Name=CloudLite
Comment=轻量现代网易云音乐桌面客户端
Exec=$HOME/.local/bin/cloudlite
Icon=cloudlite
Terminal=false
Type=Application
Categories=AudioVideo;Audio;Music;Player;
StartupWMClass=cloudlite
EOF

  update-desktop-database "$HOME/.local/share/applications" >/dev/null 2>&1 || true
  gtk-update-icon-cache -f -t "$HOME/.local/share/icons/hicolor" >/dev/null 2>&1 || true
}

if [[ "${1:-}" == "--icons-only" ]]; then
  install_icons_and_desktop
  echo "图标与桌面条目已秒级更新完成（未重新编译）。"
  exit 0
fi

export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}"

echo "[1/4] 构建前端资源..."
nice -n 15 ionice -c 3 npm run build

echo "[2/4] 低负载编译 Release 桌面二进制 (CARGO_BUILD_JOBS=$CARGO_BUILD_JOBS)..."
nice -n 15 ionice -c 3 cargo build --release --manifest-path src-tauri/Cargo.toml

echo "[3/4] 安装二进制..."
mkdir -p "$HOME/.local/bin"
install -m 755 "$ROOT_DIR/src-tauri/target/release/cloudlite" "$HOME/.local/bin/cloudlite"

echo "[4/4] 注册 GNOME 桌面启动器..."
install_icons_and_desktop

echo "安装完成！现在可以在 Ubuntu 应用启动器中搜索 CloudLite 启动，并右键固定到 Dock。"
