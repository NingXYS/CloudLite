function flipProtocol(url: string): string {
  if (url.startsWith("http://")) return `https://${url.slice(7)}`;
  if (url.startsWith("https://")) return `http://${url.slice(8)}`;
  return url;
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

export function coverThumb(url: string, size: number, retryKey = 0): string {
  if (!url) return "";
  const normalized = normalizeCoverUrl(url);
  if (retryKey <= 1) {
    return withParam(normalized, size);
  }
  if (retryKey === 2) {
    const flipped = normalized.includes("music.126.net")
      ? flipProtocol(normalized)
      : normalized;
    return withParam(flipped, size);
  }
  return normalized;
}
