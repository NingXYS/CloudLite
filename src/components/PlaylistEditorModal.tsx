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
      className="fixed inset-0 z-55 flex items-center justify-center bg-black/25 px-4 backdrop-blur-xs"
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        className="animate-popover-in w-full max-w-sm rounded-[24px] border border-[#E6E8EC] bg-white p-5 shadow-2xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#18181B]">
            {mode.type === "create"
              ? "新建歌单"
              : mode.type === "rename"
              ? "重命名歌单"
              : "删除歌单"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-zinc-400 hover:bg-zinc-100 hover:text-[#18181B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode.type === "delete" ? (
          <p className="text-xs leading-relaxed text-zinc-600">
            确定要删除歌单「
            <span className="font-semibold text-[#18181B]">{mode.playlist.name}</span>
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
              className="h-10 w-full rounded-xl border border-[#E6E8EC] bg-[#F8F9FB] px-3 text-xs text-[#18181B] outline-none focus:border-[#2563EB]/60 focus:bg-white focus:ring-2 focus:ring-[#2563EB]/10"
            />
            {mode.type === "create" && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-600">
                <input
                  type="checkbox"
                  checked={privacy}
                  onChange={(e) => setPrivacy(e.target.checked)}
                  className="rounded border-zinc-300 text-[#2563EB]"
                />
                设为隐私歌单
              </label>
            )}
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
            {error}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-3.5 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-100"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={
              busy || (mode.type !== "delete" && name.trim().length === 0)
            }
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white transition active:scale-95 disabled:opacity-50 ${
              mode.type === "delete"
                ? "bg-[#E02D3E] hover:bg-[#c82333]"
                : "bg-[#2563EB] hover:bg-[#1D4ED8]"
            }`}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {mode.type === "delete" ? "确认删除" : "确定"}
          </button>
        </div>
      </form>
    </div>
  );
}
