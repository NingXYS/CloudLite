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

export function coverThumb(url: string, size: number, retryKey = 0): string {
  if (!url) return "";
  if (retryKey <= 0) {
    return withParam(url, size);
  }
  if (retryKey === 1) {
    return withParam(url, size + 1);
  }
  if (retryKey === 2) {
    const flipped = url.includes("music.126.net") ? flipProtocol(url) : url;
    return withParam(flipped, size + 2);
  }
  if (retryKey === 3) {
    return url;
  }
  return withParam(url, size + (retryKey % 5) + 1);
}
