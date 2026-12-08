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
    <main className="flex-1 overflow-y-auto px-6 pb-28 pt-2 scroll-pb-28 scroll-pt-3">
      <div className="rounded-[24px] border border-[#E6E8EC]/80 bg-white p-6 shadow-[0_4px_24px_rgba(15,23,42,0.04)]">
        {error && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-600">
            <span>{error}</span>
            {selectedAlbumId && (
              <button
                type="button"
                onClick={() => void openAlbum(selectedAlbumId, false)}
                className="ml-3 shrink-0 rounded-lg bg-white px-2.5 py-1 font-medium text-red-600 shadow-2xs hover:bg-red-100/60"
              >
                重试
              </button>
            )}
          </div>
        )}

        {loadingAlbum && !detail ? (
          <div className="py-20 text-center text-xs text-zinc-400">正在加载专辑信息...</div>
        ) : !album ? (
          <div className="py-20 text-center text-xs text-zinc-400">未找到专辑信息</div>
        ) : (
          <>
            <div className="mb-6 flex flex-col gap-5 sm:flex-row sm:items-end">
              <CoverImage
                src={album.cover_url}
                size={260}
                alt={album.name}
                className="h-28 w-28 shrink-0 rounded-[20px] object-cover shadow-md"
                placeholderClassName="h-28 w-28 shrink-0 rounded-[20px]"
                fallbackIcon={<Disc3 className="h-10 w-10 text-zinc-400" />}
              />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-2xl font-bold tracking-tight text-[#18181B]">
                  {album.name}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-[#6B7280]">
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
                      className="font-medium text-[#18181B] hover:text-[#2563EB] hover:underline"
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
                      className={`text-xs leading-relaxed text-zinc-600 ${
                        descExpanded ? "" : "line-clamp-2"
                      }`}
                    >
                      {detail.description}
                    </p>
                    {detail.description.length > 90 && (
                      <button
                        type="button"
                        onClick={() => setDescExpanded((v) => !v)}
                        className="mt-0.5 text-[11px] font-medium text-[#2563EB] hover:underline"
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
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#2563EB] px-5 py-2 text-xs font-semibold text-white shadow-md shadow-blue-500/20 transition hover:bg-[#1D4ED8] active:scale-[0.97]"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      播放全部
                    </button>
                  </div>
                )}
              </div>
            </div>

            {tracks.length === 0 ? (
              <div className="py-12 text-center text-xs text-zinc-400">暂无专辑曲目</div>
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
                      className={`group flex h-14 select-none items-center justify-between rounded-xl px-3 transition-colors ${
                        isCurrent ? "bg-blue-50/80" : "hover:bg-[#F3F4F6]/80"
                      } ${!track.available ? "opacity-45" : ""}`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span className="font-mono-num flex w-7 shrink-0 items-center justify-end text-xs text-zinc-400">
                          {isCurrent ? <EqualizerBars playing={isPlaying} /> : idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div
                            className={`truncate text-[13px] font-medium ${
                              isCurrent ? "text-[#2563EB]" : "text-[#18181B]"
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
                              ? "text-[#E02D3E] hover:bg-[#FFF1F2]"
                              : "opacity-0 text-zinc-400 hover:bg-zinc-200/70 hover:text-[#E02D3E] group-hover:opacity-100 focus-visible:opacity-100"
                          }`}
                        >
                          <Heart className={`h-3.5 w-3.5 ${isLiked ? "fill-current" : ""}`} />
                        </button>
                        <div className="hidden items-center gap-1 group-hover:flex">
                          <button
                            type="button"
                            onClick={() => void api.playPlaylist(tracks, idx)}
                            title="播放"
                            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#18181B]"
                          >
                            <Play className="h-3.5 w-3.5 fill-current" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void api.enqueueNext(track)}
                            title="下一首播放"
                            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#18181B]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void api.enqueueTail(track)}
                            title="加入播放队列"
                            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#18181B]"
                          >
                            <ListPlus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openCollectModal([track])}
                            title="收藏到歌单"
                            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#2563EB]"
                          >
                            <FolderPlus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openCommentDrawer(track)}
                            title="查看评论"
                            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#2563EB]"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <span className="font-mono-num w-12 text-right text-xs text-zinc-400">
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
