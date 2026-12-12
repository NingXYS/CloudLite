import { useEffect, useState, type FormEvent } from "react";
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

  useEffect(() => {
    if (!tracks || tracks.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeCollectModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tracks, closeCollectModal]);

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
      data-modal-open="true"
      onClick={closeCollectModal}
      className="fixed inset-0 z-55 flex items-center justify-center bg-black/35 px-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="liquid-glass-popover animate-popover-in flex max-h-[78vh] w-full max-w-md flex-col overflow-hidden rounded-[26px]"
      >
        <div className="flex items-center justify-between border-b border-[var(--cl-hairline)] px-5 py-4">
          <div className="min-w-0 flex-1 pr-3">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--cl-ink)]">
              <FolderPlus className="h-4 w-4 text-[var(--cl-primary)]" />
              收藏到歌单
            </h3>
            <p className="mt-0.5 truncate text-xs text-[var(--cl-muted)]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={closeCollectModal}
            className="rounded-full p-1.5 text-[var(--cl-silver)] transition hover:bg-black/[0.06] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-[var(--cl-hairline)] bg-[var(--cl-veil)] px-5 py-3">
          {!creating ? (
            <button
              type="button"
              onClick={() => {
                setCreating(true);
                setError(null);
              }}
              className="flex w-full items-center gap-2.5 rounded-2xl border border-dashed border-[var(--cl-primary-border)] bg-[var(--cl-glass-card-bg)] px-3 py-2.5 text-xs font-medium text-[var(--cl-primary)] transition hover:bg-[var(--cl-primary-soft)]"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--cl-primary-soft)] text-[var(--cl-primary)]">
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
                className="glass-input h-9 w-full rounded-xl px-3 text-xs placeholder-[var(--cl-silver)] outline-none"
              />
              <div className="flex items-center justify-between">
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--cl-muted)]">
                  <input
                    type="checkbox"
                    checked={isPrivate}
                    onChange={(e) => setIsPrivate(e.target.checked)}
                    className="rounded border-zinc-300 accent-[var(--cl-primary)]"
                  />
                  设为隐私歌单
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCreating(false)}
                    className="rounded-full px-3 py-1 text-xs text-[var(--cl-muted)] hover:bg-black/[0.06] dark:hover:bg-white/10"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={!newName.trim() || busyId !== null}
                    className="glass-cta inline-flex items-center gap-1 rounded-full px-3.5 py-1 text-xs font-medium disabled:opacity-50"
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
          <div className="mx-5 mt-3 rounded-xl border border-[var(--cl-primary-border)] bg-[var(--cl-primary-soft)] px-3 py-2 text-xs text-[var(--cl-primary)]">
            {error}
          </div>
        )}

        <div className="flex-1 space-y-1 overflow-y-auto p-3">
          {ownPlaylists.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--cl-silver)]">
              暂无自建歌单，请先在上方新建
            </div>
          ) : (
            ownPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                disabled={busyId !== null}
                onClick={() => void handleSelect(pl.id)}
                className="flex w-full items-center justify-between rounded-2xl px-3 py-2 text-left transition hover:bg-[var(--cl-row-hover)] disabled:opacity-60"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <CoverImage
                    src={pl.cover_url}
                    size={96}
                    alt={pl.name}
                    className="h-10 w-10 shrink-0 rounded-xl object-cover"
                    placeholderClassName="h-10 w-10 shrink-0 rounded-xl"
                    fallbackIcon={
                      pl.is_liked ? (
                        <Heart className="h-4 w-4 text-[var(--cl-primary)]" />
                      ) : (
                        <ListMusic className="h-4 w-4 text-[var(--cl-silver)]" />
                      )
                    }
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-[var(--cl-ink)]">
                      {pl.name}
                    </div>
                    <div className="text-[11px] text-[var(--cl-silver)]">
                      {pl.track_count} 首
                    </div>
                  </div>
                </div>
                {busyId === pl.id && (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--cl-primary)]" />
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
