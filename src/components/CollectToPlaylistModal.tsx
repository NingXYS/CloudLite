import { useState, type FormEvent } from "react";
import { FolderPlus, Heart, ListMusic, Loader2, Plus, X } from "lucide-react";
import { useLibraryStore } from "../stores/useLibraryStore";
import { formatError } from "../utils/error";
import { CoverImage } from "./CoverImage";

export function CollectToPlaylistModal() {
  const tracks = useLibraryStore((s) => s.collectModalTracks);
  const closeCollectModal = useLibraryStore((s) => s.closeCollectModal);
  const playlists = useLibraryStore((s) => s.playlists);
  const addTracksToPlaylist = useLibraryStore((s) => s.addTracksToPlaylist);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [busyId, setBusyId] = useState<number | "create" | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!tracks || tracks.length === 0) return null;

  const ownPlaylists = playlists.filter((p) => !p.subscribed);
  const subtitle =
    tracks.length === 1
      ? `${tracks[0].name} · ${tracks[0].artists.join(" / ")}`
      : `已选择 ${tracks.length} 首歌曲`;

  const handleSelect = async (playlistId: number) => {
    if (busyId !== null) return;
    setBusyId(playlistId);
    setError(null);
    try {
      await addTracksToPlaylist(playlistId, tracks);
      closeCollectModal();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateAndCollect = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || busyId !== null) return;
    setBusyId("create");
    setError(null);
    try {
      const created = await createPlaylist(trimmed, isPrivate);
      await addTracksToPlaylist(created.id, tracks);
      setNewName("");
      setIsPrivate(false);
      setCreating(false);
      closeCollectModal();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      onClick={closeCollectModal}
      className="fixed inset-0 z-55 flex items-center justify-center bg-black/25 px-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-popover-in flex max-h-[78vh] w-full max-w-md flex-col overflow-hidden rounded-[24px] border border-[#E6E8EC] bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#E6E8EC]/80 px-5 py-4">
          <div className="min-w-0 flex-1 pr-3">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#18181B]">
              <FolderPlus className="h-4 w-4 text-[#2563EB]" />
              收藏到歌单
            </h3>
            <p className="mt-0.5 truncate text-xs text-[#6B7280]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={closeCollectModal}
            className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-[#18181B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[#E6E8EC]/70 bg-[#F8F9FB] px-5 py-3">
          {!creating ? (
            <button
              type="button"
              onClick={() => {
                setCreating(true);
                setError(null);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl border border-dashed border-zinc-300 bg-white px-3 py-2.5 text-xs font-medium text-[#2563EB] transition hover:border-[#2563EB]/50 hover:bg-blue-50/40"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-[#2563EB]">
                <Plus className="h-4 w-4" />
              </span>
              新建歌单并收藏
            </button>
          ) : (
            <form onSubmit={handleCreateAndCollect} className="space-y-2.5">
              <input
                type="text"
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="输入新歌单名称..."
                maxLength={40}
                className="h-9 w-full rounded-xl border border-[#E6E8EC] bg-white px-3 text-xs text-[#18181B] outline-none focus:border-[#2563EB]/60 focus:ring-2 focus:ring-[#2563EB]/10"
              />
              <div className="flex items-center justify-between">
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-600">
                  <input
                    type="checkbox"
                    checked={isPrivate}
                    onChange={(e) => setIsPrivate(e.target.checked)}
                    className="rounded border-zinc-300 text-[#2563EB]"
                  />
                  设为隐私歌单
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCreating(false)}
                    className="rounded-lg px-2.5 py-1 text-xs text-zinc-500 hover:bg-zinc-200/70"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={!newName.trim() || busyId !== null}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-3 py-1 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50"
                  >
                    {busyId === "create" && <Loader2 className="h-3 w-3 animate-spin" />}
                    创建并收藏
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>

        {error && (
          <div className="mx-5 mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
            {error}
          </div>
        )}

        <div className="flex-1 space-y-1 overflow-y-auto p-3">
          {ownPlaylists.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-400">
              暂无自建歌单，请先在上方新建
            </div>
          ) : (
            ownPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                disabled={busyId !== null}
                onClick={() => void handleSelect(pl.id)}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left transition hover:bg-[#F3F4F6] disabled:opacity-60"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <CoverImage
                    src={pl.cover_url}
                    size={96}
                    alt={pl.name}
                    className="h-10 w-10 shrink-0 rounded-lg object-cover"
                    placeholderClassName="h-10 w-10 shrink-0 rounded-lg"
                    fallbackIcon={
                      pl.is_liked ? (
                        <Heart className="h-4 w-4 text-[#F43F5E]" />
                      ) : (
                        <ListMusic className="h-4 w-4 text-zinc-400" />
                      )
                    }
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-[#18181B]">
                      {pl.name}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {pl.track_count} 首
                    </div>
                  </div>
                </div>
                {busyId === pl.id && (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#2563EB]" />
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
