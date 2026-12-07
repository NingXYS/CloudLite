export function coverThumb(url: string, size: number): string {
  if (!url) return "";
  if (url.includes("music.126.net") && !url.includes("param=")) {
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}param=${size}y${size}`;
  }
  return url;
}
