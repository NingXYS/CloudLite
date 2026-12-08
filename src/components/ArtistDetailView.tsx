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

function formatYear(ts: number): string {
  if (!ts || ts <= 0) return "";
  return String(new Date(ts).getFullYear());
}

export function ArtistDetailView() {
  const detail = useLibraryStore((s) => s.currentArtistDetail);
  const selectedArtistId = useLibraryStore((s) => s.selectedArtistId);
  const loadingArtist = useLibraryStore((s) => s.loadingArtist);
  const artistAlbums = useLibraryStore((s) => s.artistAlbums);
  const artistAlbumsHasMore = useLibraryStore((s) => s.artistAlbumsHasMore);
  const loadingArtistAlbums = useLibraryStore((s) => s.loadingArtistAlbums);
  const error = useLibraryStore((s) => s.error);
  const openArtist = useLibraryStore((s) => s.openArtist);
  const loadArtistAlbums = useLibraryStore((s) => s.loadArtistAlbums);
  const openAlbum = useLibraryStore((s) => s.openAlbum);
  const likedIds = useLibraryStore((s) => s.likedIds);
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const openCollectModal = useLibraryStore((s) => s.openCollectModal);
  const openCommentDrawer = useLibraryStore((s) => s.openCommentDrawer);
  const currentTrackId = usePlayerStore((s) => s.snapshot.current_track?.id ?? null);
  const isPlaying = usePlayerStore((s) => s.snapshot.status === "playing");

  const [subTab, setSubTab] = useState<"songs" | "albums">("songs");
  const [descExpanded, setDescExpanded] = useState(false);
  const [contextMenu, setContextMenu] = useState<TrackContextMenuState | null>(null);

  useEffect(() => {
    setSubTab("songs");
    setDescExpanded(false);
  }, [selectedArtistId]);

  useEffect(() => {
    if (subTab === "albums" && selectedArtistId && artistAlbums.length === 0 && !loadingArtistAlbums) {
      void loadArtistAlbums(selectedArtistId, false);
    }
  }, [subTab, selectedArtistId, artistAlbums.length, loadingArtistAlbums, loadArtistAlbums]);

  const artist = detail?.artist;
  const hotTracks: Track[] = detail?.hot_tracks ?? [];

  return (
    <main className="flex-1 overflow-y-auto px-6 pb-28 pt-2 scroll-pb-28 scroll-pt-3">
      <div className="rounded-[24px] border border-[#E6E8EC]/80 bg-white p-6 shadow-[0_4px_24px_rgba(15,23,42,0.04)]">
        {error && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-600">
            <span>{error}</span>
            {selectedArtistId && (
              <button
                type="button"
                onClick={() => void openArtist(selectedArtistId, false)}
                className="ml-3 shrink-0 rounded-lg bg-white px-2.5 py-1 font-medium text-red-600 shadow-2xs hover:bg-red-100/60"
              >
                重试
              </button>
            )}
          </div>
        )}

        {loadingArtist && !detail ? (
          <div className="py-20 text-center text-xs text-zinc-400">正在加载歌手信息...</div>
        ) : !artist ? (
          <div className="py-20 text-center text-xs text-zinc-400">未找到歌手信息</div>
        ) : (
          <>
            <div className="mb-6 flex flex-col gap-5 sm:flex-row sm:items-end">
              <CoverImage
                src={artist.avatar_url}
                size={260}
                alt={artist.name}
                className="h-28 w-28 shrink-0 rounded-full border border-[#E6E8EC] object-cover shadow-md"
                placeholderClassName="h-28 w-28 shrink-0 rounded-full"
              />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-2xl font-bold tracking-tight text-[#18181B]">
                  {artist.name}
                </h2>
                {artist.alias.length > 0 && (
                  <p className="mt-1 truncate text-xs text-[#6B7280]">
                    {artist.alias.join(" / ")}
                  </p>
                )}
                <p className="mt-1.5 text-xs text-[#6B7280]">
                  <span className="font-mono-num">{artist.music_count}</span> 首单曲 ·{" "}
                  <span className="font-mono-num">{artist.album_count}</span> 张专辑
                </p>
                {detail?.brief_desc && (
                  <div className="mt-2">
                    <p
                      className={`text-xs leading-relaxed text-zinc-600 ${
                        descExpanded ? "" : "line-clamp-2"
                      }`}
                    >
                      {detail.brief_desc}
                    </p>
                    {detail.brief_desc.length > 90 && (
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
                {hotTracks.length > 0 && (
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => void api.playPlaylist(hotTracks, 0)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#2563EB] px-5 py-2 text-xs font-semibold text-white shadow-md shadow-blue-500/20 transition hover:bg-[#1D4ED8] active:scale-[0.97]"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      播放热门歌曲
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="mb-4 flex items-center gap-2 border-b border-[#E6E8EC] pb-3">
              <button
                type="button"
                onClick={() => setSubTab("songs")}
                className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                  subTab === "songs"
                    ? "bg-[#18181B] text-white"
                    : "bg-[#F8F9FB] text-zinc-600 hover:bg-[#ECEEF2]"
                }`}
              >
                热门歌曲 ({hotTracks.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab("albums")}
                className={`rounded-full px-4 py-1.5 text-xs font-medium transition ${
                  subTab === "albums"
                    ? "bg-[#18181B] text-white"
                    : "bg-[#F8F9FB] text-zinc-600 hover:bg-[#ECEEF2]"
                }`}
              >
                专辑 ({artist.album_count})
              </button>
            </div>

            {subTab === "songs" ? (
              hotTracks.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-400">暂无热门歌曲</div>
              ) : (
                <div className="space-y-0.5">
                  {hotTracks.map((track, idx) => {
                    const isCurrent = currentTrackId === track.id;
                    const isLiked = likedIds.has(track.id);
                    return (
                      <div
                        key={`${track.id}-${idx}`}
                        onDoubleClick={() => void api.playPlaylist(hotTracks, idx)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setContextMenu({
                            track,
                            x: e.clientX,
                            y: e.clientY,
                            onPlay: () => void api.playPlaylist(hotTracks, idx),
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
                          <CoverImage
                            src={track.cover_url}
                            size={80}
                            alt={track.name}
                            className="h-9 w-9 shrink-0 rounded-lg object-cover"
                            placeholderClassName="h-9 w-9 shrink-0 rounded-lg"
                          />
                          <div className="min-w-0 flex-1">
                            <div
                              className={`truncate text-[13px] font-medium ${
                                isCurrent ? "text-[#2563EB]" : "text-[#18181B]"
                              }`}
                            >
                              {track.name}
                            </div>
                            <TrackMetaLinks track={track} />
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
                              onClick={() => void api.playPlaylist(hotTracks, idx)}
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
              )
            ) : loadingArtistAlbums && artistAlbums.length === 0 ? (
              <div className="py-12 text-center text-xs text-zinc-400">正在加载专辑列表...</div>
            ) : artistAlbums.length === 0 ? (
              <div className="py-12 text-center text-xs text-zinc-400">暂无专辑</div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {artistAlbums.map((al) => (
                    <button
                      key={al.id}
                      type="button"
                      onClick={() => void openAlbum(al.id)}
                      className="group rounded-2xl border border-[#E6E8EC]/80 bg-[#F8F9FB]/60 p-3 text-left transition hover:border-[#2563EB]/30 hover:bg-white hover:shadow-md active:scale-[0.98]"
                    >
                      <CoverImage
                        src={al.cover_url}
                        size={220}
                        alt={al.name}
                        className="aspect-square w-full rounded-xl object-cover shadow-xs"
                        placeholderClassName="aspect-square w-full rounded-xl"
                        fallbackIcon={<Disc3 className="h-8 w-8 text-zinc-400" />}
                      />
                      <div className="mt-2.5 truncate text-[13px] font-semibold text-[#18181B] group-hover:text-[#2563EB]">
                        {al.name}
                      </div>
                      <div className="mt-0.5 flex items-center justify-between text-[11px] text-zinc-500">
                        <span>{formatYear(al.publish_time)}</span>
                        <span>{al.track_count} 首</span>
                      </div>
                    </button>
                  ))}
                </div>
                {artistAlbumsHasMore && selectedArtistId && (
                  <div className="py-6 text-center">
                    <button
                      type="button"
                      disabled={loadingArtistAlbums}
                      onClick={() => void loadArtistAlbums(selectedArtistId, true)}
                      className="rounded-full border border-[#E6E8EC] bg-[#F8F9FB] px-6 py-2 text-xs font-medium text-zinc-700 transition hover:bg-[#ECEEF2] active:scale-[0.97] disabled:opacity-50"
                    >
                      {loadingArtistAlbums ? "正在加载更多..." : "加载更多专辑"}
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
      <TrackContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
    </main>
  );
}
