import { api } from "../api/tauri";

let coverProxyBase: string | null = null;

function flipProtocol(url: string): string {
  if (url.startsWith("http://")) return `https://${url.slice(7)}`;
  if (url.startsWith("https://")) return `http://${url.slice(8)}`;
  return url;
}

function isNeteaseImageHost(url: string): boolean {
  try {
    return new URL(url).hostname.toLowerCase().endsWith(".126.net");
  } catch {
    return false;
  }
}

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * 启动时向 Rust 后端查询本地 loopback 封面缓存代理地址（http://127.0.0.1:<port>/c?t=<token>）。
 */
export async function initCoverProxy(): Promise<void> {
  if (!isTauriRuntime() || coverProxyBase) return;
  try {
    const base = await Promise.race([
      api.getCoverProxyBase(),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1200)),
    ]);
    if (typeof base === "string" && base.startsWith("http://127.0.0.1:")) {
      coverProxyBase = base;
    }
  } catch {
    // 回退直连 CDN
  }
}

/**
 * 将零散尺寸归一到 4 个标准档位，最大化磁盘与内存缓存命中率：
 * 64（侧边栏/取色）、128（歌曲行/底栏）、320（歌单卡片/推荐卡）、540（全屏播放页）
 */
export function normalizeCoverSize(size: number): number {
  if (size <= 64) return 64;
  if (size <= 160) return 128;
  if (size <= 400) return 320;
  return 540;
}

function withParam(url: string, size: number): string {
  if (!url.includes("music.126.net") || url.includes("param=")) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}param=${size}y${size}`;
}

function normalizeCoverUrl(url: string): string {
  if (url.startsWith("http://") && url.includes("music.126.net")) {
    return `https://${url.slice(7)}`;
  }
  return url;
}

/**
 * 生成直连网易云 CDN 的标准化缩略图 URL（供后端缓存代理与取色命令使用）。
 */
export function coverThumbDirect(url: string, size: number, retryKey = 0): string {
  if (!url) return "";
  const bucket = normalizeCoverSize(size);
  const normalized = normalizeCoverUrl(url);
  if (retryKey <= 1) {
    return withParam(normalized, bucket);
  }
  if (retryKey === 2) {
    const flipped = normalized.includes("music.126.net")
      ? flipProtocol(normalized)
      : normalized;
    return withParam(flipped, bucket);
  }
  return normalized;
}

/**
 * 生成前端 <img> 使用的封面 URL：
 * 优先走本机 127.0.0.1 Rust 持久化磁盘缓存代理（HTTP/2 连接池 + 并发去重 + 零自定义协议崩溃风险），
 * 重试兜底或非 Tauri 环境自动回退直连 URL。
 */
export function coverThumb(url: string, size: number, retryKey = 0): string {
  if (!url) return "";
  const direct = coverThumbDirect(url, size, retryKey);
  if (retryKey < 2 && coverProxyBase && isNeteaseImageHost(direct)) {
    const suffix = retryKey > 0 ? `&r=${retryKey}` : "";
    return `${coverProxyBase}&u=${encodeURIComponent(direct)}${suffix}`;
  }
  return direct;
}
