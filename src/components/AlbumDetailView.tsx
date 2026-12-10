import { useEffect, useState } from "react";
import { Disc3, FolderPlus, Heart, ListPlus, MessageSquare, Play, Plus } from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { usePlayerStore } from "../stores/usePlayerStore";
import type { Track } from "../types";
import { CoverImage } from "./CoverImage";
import { EqualizerBars } from "./EqualizerBars";
import { TrackContextMenu, type TrackContextMenuState } from "./TrackContextMenu";
import { TrackMetaLinks } from "./TrackMetaLinks";

function formatDuration(ms: number): string {
  const totalSecs = Math.floor(ms / 1000);
  const m = Math.floor(totalSecs / 60);
  const s = totalSecs % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function formatDate(ts: number): string {
  if (!ts || ts <= 0) return "";
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function AlbumDetailView() {
  const detail = useLibraryStore((s) => s.currentAlbumDetail);
  const selectedAlbumId = useLibraryStore((s) => s.selectedAlbumId);
  const loadingAlbum = useLibraryStore((s) => s.loadingAlbum);
  const error = useLibraryStore((s) => s.error);
  const openAlbum = useLibraryStore((s) => s.openAlbum);
  const openArtist = useLibraryStore((s) => s.openArtist);
  const search = useLibraryStore((s) => s.search);
  const likedIds = useLibraryStore((s) => s.likedIds);
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const openCollectModal = useLibraryStore((s) => s.openCollectModal);
  const openCommentDrawer = useLibraryStore((s) => s.openCommentDrawer);
  const currentTrackId = usePlayerStore((s) => s.snapshot.current_track?.id ?? null);
  const isPlaying = usePlayerStore((s) => s.snapshot.status === "playing");

  const [descExpanded, setDescExpanded] = useState(false);
  const [contextMenu, setContextMenu] = useState<TrackContextMenuState | null>(null);

  useEffect(() => {
    setDescExpanded(false);
  }, [selectedAlbumId]);

  const album = detail?.album;
  const tracks: Track[] = detail?.tracks ?? [];

  return (
    <main className="flex-1 overflow-y-auto px-6 pb-6 pt-6 scroll-pb-6 scroll-pt-4">
      <div>
        {error && (
          <div className="mb-4 flex items-center justify-between rounded-2xl border border-[var(--cl-primary-border)] bg-[var(--cl-primary-soft)] px-4 py-3 text-xs text-[var(--cl-primary)]">
            <span>{error}</span>
            {selectedAlbumId && (
              <button
                type="button"
                onClick={() => void openAlbum(selectedAlbumId, false)}
                className="liquid-glass-pill ml-3 shrink-0 rounded-full px-3 py-1 font-medium text-[var(--cl-primary)]"
              >
                重试
              </button>
            )}
          </div>
        )}

        {loadingAlbum && !detail ? (
          <div className="py-20 text-center text-xs text-[var(--cl-silver)]">正在加载专辑信息...</div>
        ) : !album ? (
          <div className="py-20 text-center text-xs text-[var(--cl-silver)]">未找到专辑信息</div>
        ) : (
          <>
            <div className="mb-6 flex flex-col gap-5 sm:flex-row sm:items-end">
              <CoverImage
                src={album.cover_url}
                size={260}
                alt={album.name}
                className="h-32 w-32 shrink-0 rounded-[22px] object-cover shadow-[0_12px_30px_rgba(15,23,42,0.16)] ring-1 ring-white/60 dark:ring-white/15"
                placeholderClassName="h-32 w-32 shrink-0 rounded-[22px]"
                fallbackIcon={<Disc3 className="h-10 w-10 text-[var(--cl-silver)]" />}
              />
              <div className="min-w-0 flex-1">
                <div className="mb-2 flex items-center gap-2">
                  <span className="rounded-full border border-[var(--cl-primary-border)] bg-[var(--cl-primary-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--cl-primary)]">
                    专辑
                  </span>
                </div>
                <h2 className="truncate text-2xl font-bold tracking-tight text-[var(--cl-ink)]">
                  {album.name}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-[var(--cl-muted)]">
                  {album.artist_name && (
                    <button
                      type="button"
                      onClick={() => {
                        if (album.artist_id && album.artist_id > 0) {
                          void openArtist(album.artist_id);
                        } else {
                          void search(album.artist_name, "artist");
                        }
                      }}
                      className="font-medium text-[var(--cl-ink)] hover:text-[var(--cl-primary)] hover:underline"
                    >
                      {album.artist_name}
                    </button>
                  )}
                  {album.publish_time > 0 && <span>· {formatDate(album.publish_time)} 发行</span>}
                  {detail?.company && <span>· {detail.company}</span>}
                  <span>· 共 {tracks.length || album.track_count} 首</span>
                </div>
                {detail?.description && (
                  <div className="mt-2">
                    <p
                      className={`text-xs leading-relaxed text-[var(--cl-muted)] ${
                        descExpanded ? "" : "line-clamp-2"
                      }`}
                    >
                      {detail.description}
                    </p>
                    {detail.description.length > 90 && (
                      <button
                        type="button"
                        onClick={() => setDescExpanded((v) => !v)}
                        className="mt-0.5 text-[11px] font-medium text-[var(--cl-primary)] hover:underline"
                      >
                        {descExpanded ? "收起简介" : "展开全部"}
                      </button>
                    )}
                  </div>
                )}
                {tracks.length > 0 && (
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => void api.playPlaylist(tracks, 0)}
                      className="glass-cta inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      播放全部
                    </button>
                  </div>
                )}
              </div>
            </div>

            {tracks.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--cl-silver)]">暂无专辑曲目</div>
            ) : (
              <div className="space-y-0.5">
                {tracks.map((track, idx) => {
                  const isCurrent = currentTrackId === track.id;
                  const isLiked = likedIds.has(track.id);
                  return (
                    <div
                      key={`${track.id}-${idx}`}
                      onDoubleClick={() => void api.playPlaylist(tracks, idx)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setContextMenu({
                          track,
                          x: e.clientX,
                          y: e.clientY,
                          onPlay: () => void api.playPlaylist(tracks, idx),
                        });
                      }}
                      className={`group flex h-14 select-none items-center justify-between rounded-[14px] px-3 transition-colors ${
                        isCurrent
                          ? "glass-nav-active"
                          : "border border-transparent hover:bg-[var(--cl-row-hover)]"
                      } ${!track.available ? "opacity-45" : ""}`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="font-mono-num flex w-7 shrink-0 items-center justify-end text-xs text-[var(--cl-silver)]">
                          {isCurrent ? <EqualizerBars playing={isPlaying} /> : idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div
                            className={`truncate text-[13px] font-medium ${
                              isCurrent
                                ? "font-semibold text-[var(--cl-primary)]"
                                : "text-[var(--cl-ink)]"
                            }`}
                          >
                            {track.name}
                          </div>
                          <TrackMetaLinks track={track} showAlbum={false} />
                        </div>
                      </div>

                      <div className="ml-4 flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void toggleLike(track.id)}
                          title={isLiked ? "取消喜欢" : "喜欢"}
                          className={`rounded-lg p-1.5 transition active:scale-90 ${
                            isLiked
                              ? "text-[var(--cl-primary)] hover:bg-[var(--cl-primary-soft)]"
                              : "opacity-0 text-[var(--cl-silver)] hover:bg-black/[0.06] hover:text-[var(--cl-primary)] group-hover:opacity-100 focus-visible:opacity-100 dark:hover:bg-white/10"
                          }`}
                        >
                          <Heart className={`h-3.5 w-3.5 ${isLiked ? "fill-current" : ""}`} />
                        </button>
                        <div className="hidden items-center gap-1 group-hover:flex">
                          <button
                            type="button"
                            onClick={() => void api.playPlaylist(tracks, idx)}
                            title="播放"
                            className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void api.enqueueNext(track)}
                            title="下一首播放"
                            className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void api.enqueueTail(track)}
                            title="加入播放队列"
                            className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
                          >
                            <ListPlus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openCollectModal([track])}
                            title="收藏到歌单"
                            className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-primary)] dark:hover:bg-white/10"
                          >
                            <FolderPlus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openCommentDrawer(track)}
                            title="查看评论"
                            className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-primary)] dark:hover:bg-white/10"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <span className="font-mono-num w-12 text-right text-xs text-[var(--cl-silver)]">
                          {formatDuration(track.duration_ms)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
      <TrackContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
    </main>
  );
}
