import { useEffect, useState, type FormEvent } from "react";
import { Loader2, X } from "lucide-react";
import { useLibraryStore } from "../stores/useLibraryStore";
import type { PlaylistSummary } from "../types";
import { formatError } from "../utils/error";

export type PlaylistEditorMode =
  | { type: "create" }
  | { type: "rename"; playlist: PlaylistSummary }
  | { type: "delete"; playlist: PlaylistSummary }
  | null;

interface PlaylistEditorModalProps {
  mode: PlaylistEditorMode;
  onClose: () => void;
}

export function PlaylistEditorModal({ mode, onClose }: PlaylistEditorModalProps) {
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const renamePlaylist = useLibraryStore((s) => s.renamePlaylist);
  const deletePlaylist = useLibraryStore((s) => s.deletePlaylist);

  const [name, setName] = useState("");
  const [privacy, setPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mode) return;
    setError(null);
    setBusy(false);
    if (mode.type === "create") {
      setName("");
      setPrivacy(false);
    } else if (mode.type === "rename") {
      setName(mode.playlist.name);
    }
  }, [mode]);

  if (!mode) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (mode.type === "create") {
        await createPlaylist(name.trim(), privacy);
      } else if (mode.type === "rename") {
        await renamePlaylist(mode.playlist.id, name.trim());
      } else {
        await deletePlaylist(mode.playlist.id);
      }
      onClose();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-modal-open="true"
      onClick={onClose}
      className="fixed inset-0 z-55 flex items-center justify-center bg-black/35 px-4 backdrop-blur-sm"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="liquid-glass-popover animate-popover-in w-full max-w-sm rounded-[26px] p-5"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--cl-ink)]">
            {mode.type === "create"
              ? "新建歌单"
              : mode.type === "rename"
                ? "重命名歌单"
                : "删除歌单"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-[var(--cl-silver)] transition hover:bg-black/[0.06] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode.type === "delete" ? (
          <p className="text-xs leading-relaxed text-[var(--cl-muted)]">
            确定要删除歌单「
            <span className="font-semibold text-[var(--cl-ink)]">{mode.playlist.name}</span>
            」吗？此操作会同步删除网易云账号中的该歌单，且不可恢复。
          </p>
        ) : (
          <div className="space-y-3">
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="请输入歌单名称..."
              maxLength={40}
              className="glass-input h-10 w-full rounded-xl px-3 text-xs placeholder-[var(--cl-silver)] outline-none"
            />
            {mode.type === "create" && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--cl-muted)]">
                <input
                  type="checkbox"
                  checked={privacy}
                  onChange={(e) => setPrivacy(e.target.checked)}
                  className="rounded border-zinc-300 accent-[var(--cl-primary)]"
                />
                设为隐私歌单
              </label>
            )}
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-[var(--cl-primary-border)] bg-[var(--cl-primary-soft)] px-3 py-2 text-xs text-[var(--cl-primary)]">
            {error}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-xs font-medium text-[var(--cl-muted)] transition hover:bg-black/[0.06] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={
              busy || (mode.type !== "delete" && name.trim().length === 0)
            }
            className="glass-cta inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {mode.type === "delete" ? "确认删除" : "确定"}
          </button>
        </div>
      </form>
    </div>
  );
}
