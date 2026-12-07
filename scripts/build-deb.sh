#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

export PATH="$HOME/.cargo/bin:$PATH"
# 限制并发数并使用低 CPU/IO 优先级，避免编译时电脑卡顿
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-4}"

echo "[1/2] 正在以低负载模式打包 .deb (CARGO_BUILD_JOBS=$CARGO_BUILD_JOBS)..."
nice -n 15 ionice -c 3 npm run tauri build -- --bundles deb

DEB_PATH="$(ls -t "$ROOT_DIR"/src-tauri/target/release/bundle/deb/*.deb 2>/dev/null | head -n 1 || true)"

echo ""
echo "[2/2] 打包完成！"
if [[ -n "$DEB_PATH" ]]; then
  echo "生成的安装包: $DEB_PATH"
  echo ""
  echo "请执行以下命令完成安装："
  echo "  sudo dpkg -i \"$DEB_PATH\""
  echo ""
  echo "如果之前运行过本地安装脚本，建议清理旧的本地条目与用户图标缓存避免覆盖新图标："
  echo "  rm -f ~/.local/bin/cloudlite ~/.local/share/applications/cloudlite.desktop ~/.local/share/icons/hicolor/*/apps/cloudlite.png"
else
  echo "未找到生成的 .deb 文件，请检查上方构建日志。"
  exit 1
fi
