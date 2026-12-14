#!/usr/bin/env node
/**
 * WebKitGTK + NVIDIA 悬停闪屏防回归静态检查脚本
 *
 * 背景：Linux X11 + NVIDIA + WebKitGTK 2.50 在开启 DMABUF/GBM（保证 60fps 流畅）时，
 * 若含封面的圆角裁切容器在悬停瞬间动态升降 GPU 合成层、或同层叠加 box-shadow 逐帧重绘，
 * 会导致明显的封面闪屏。本脚本在构建前拦截此类回归改动。
 */

import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const errors = [];

function readText(relPath) {
  return fs.readFileSync(path.join(root, relPath), "utf8");
}

function assertIncludes(relPath, content, token, reason) {
  if (!content.includes(token)) {
    errors.push(`[${relPath}] 缺少必需护栏 "${token}"：${reason}`);
  }
}

function assertNotMatch(relPath, content, regex, reason) {
  const match = content.match(regex);
  if (match) {
    errors.push(`[${relPath}] 命中高危写法 "${match[0]}"：${reason}`);
  }
}

// 1. 校验 CSS 稳态合成层定义完整（防止优化显存时被掏空）
const cssPath = "src/styles/index.css";
const css = readText(cssPath);
assertIncludes(cssPath, css, ".webkit-stable-media-card", "封面圆角容器稳态层定义不可删除");
assertIncludes(cssPath, css, ".webkit-stable-media-img", "封面图稳态层定义不可删除");
assertIncludes(cssPath, css, ".webkit-stable-slide-panel", "悬停滑出面板 3D 稳态层定义不可删除");
assertIncludes(cssPath, css, "translateZ(0)", "稳态护栏必须保留 GPU 3D 锚定避免动态升降层");
assertIncludes(cssPath, css, "translate3d(", "滑出面板必须全程使用 translate3d 避免 2D/3D 切换闪屏");
assertIncludes(cssPath, css, "backface-visibility: hidden", "稳态护栏必须保留 backface-visibility: hidden");

// 2. 校验 PlaylistHoverCard.tsx 与 DiscoverView.tsx
const guardedComponents = [
  "src/components/PlaylistHoverCard.tsx",
  "src/components/DiscoverView.tsx",
];

for (const relPath of guardedComponents) {
  const code = readText(relPath);
  assertIncludes(relPath, code, "webkit-stable-media-card", "圆角封面容器必须使用稳态护栏类");
  assertIncludes(relPath, code, "webkit-stable-media-img", "CoverImage 必须使用稳态护栏类");
  assertIncludes(relPath, code, "webkit-stable-slide-panel", "底部滑出面板必须使用 3D 稳态滑出类");

  assertNotMatch(
    relPath,
    code,
    /transition-\[[^\]]*box-shadow[^\]]*\]/,
    "禁止在封面卡片上做 box-shadow 逐帧 CPU 重绘过渡"
  );
  assertNotMatch(
    relPath,
    code,
    /group-hover:-translate-y-/,
    "禁止在圆角封面裁切容器上做悬停位移动画，避免触发动态升降层"
  );
  assertNotMatch(
    relPath,
    code,
    /group-hover:shadow-\[/,
    "禁止在封面裁切容器上做悬停阴影切换重绘"
  );
  assertNotMatch(
    relPath,
    code,
    /group-hover:scale-/,
    "禁止对带 mask-image 或位于圆角裁切容器内的封面做悬停缩放"
  );
  assertNotMatch(
    relPath,
    code,
    /(?<![\w:-])animate-pulse\b/,
    "未悬停隐藏骨架屏禁止使用无条件 animate-pulse，请改用 group-hover:animate-pulse"
  );
}

// 3. 扫描所有前端组件，防止新组件引入“圆角裁切 + box-shadow 过渡”高危组合
const componentsDir = path.join(root, "src/components");
for (const entry of fs.readdirSync(componentsDir)) {
  if (!entry.endsWith(".tsx")) continue;
  const relPath = `src/components/${entry}`;
  const lines = readText(relPath).split("\n");
  lines.forEach((line, idx) => {
    if (
      line.includes("overflow-hidden") &&
      line.includes("rounded-") &&
      /transition-\[[^\]]*box-shadow[^\]]*\]/.test(line)
    ) {
      errors.push(
        `[${relPath}:${idx + 1}] 禁止在 overflow-hidden + rounded 容器上同时使用 box-shadow 过渡动画`
      );
    }
  });
}

if (errors.length > 0) {
  console.error("\n❌ WebKitGTK 防闪屏静态检查未通过：\n");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  console.error(
    "\n提示：请查看 src/styles/index.css 中的「WebKitGTK + NVIDIA 稳态合成层护栏」说明。\n"
  );
  process.exit(1);
}

console.log("✅ WebKitGTK 防闪屏静态检查通过");
