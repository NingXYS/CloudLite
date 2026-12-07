export function formatError(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object") {
    const rec = err as Record<string, unknown>;
    if (typeof rec.message === "string" && rec.message.trim()) {
      return rec.message;
    }
    try {
      return JSON.stringify(err);
    } catch {
      return "未知错误";
    }
  }
  return String(err ?? "未知错误");
}
