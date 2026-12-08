import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Clock, Disc3, FolderPlus, Heart, ListPlus, MessageSquare, Play, Plus, Trash2, User, X } from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { usePlayerStore } from "../stores/usePlayerStore";
import type { SearchTab, Track } from "../types";
import { CoverImage } from "./CoverImage";
import { EqualizerBars } from "./EqualizerBars";
import { PlaylistHoverCard } from "./PlaylistHoverCard";
import { TrackContextMenu, type TrackContextMenuState } from "./TrackContextMenu";
import { TrackMetaLinks } from "./TrackMetaLinks";

const ROW_HEIGHT = 56;
const OVERSCAN = 8;

const SEARCH_TABS: { key: SearchTab; label: string }[] = [
  { key: "song", label: "单曲" },
  { key: "artist", label: "歌手" },
  { key: "album", label: "专辑" },
  { key: "playlist", label: "歌单" },
];

function formatDuration(ms: number): string {
  const totalSecs = Math.floor(ms / 1000);
  const m = Math.floor(totalSecs / 60);
  const s = totalSecs % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function formatPlayCount(count: number): string {
  if (count >= 100_000_000) return `${(count / 100_000_000).toFixed(1)}亿`;
  if (count >= 10_000) return `${(count / 10_000).toFixed(1)}万`;
  return String(count);
}

function formatYear(ts: number): string {
  if (!ts || ts <= 0) return "";
  return String(new Date(ts).getFullYear());
}

interface SearchRowProps {
  track: Track;
  idx: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  onToggleLike: (id: number) => void;
  onCollect: (track: Track) => void;
  onComment: (track: Track) => void;
  onContextMenu: (e: React.MouseEvent, track: Track) => void;
}

const SearchRow = memo(function SearchRow({
  track,
  idx,
  isCurrent,
  isPlaying,
  isLiked,
  onToggleLike,
  onCollect,
  onComment,
  onContextMenu,
}: SearchRowProps) {
  return (
    <div
      style={{ height: ROW_HEIGHT }}
      onDoubleClick={() => void api.playTrack(track)}
      onContextMenu={(e) => onContextMenu(e, track)}
      className={`group flex select-none items-center justify-between rounded-xl px-3 transition-colors ${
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
          onClick={() => onToggleLike(track.id)}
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
            onClick={() => void api.playTrack(track)}
            title="插播"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#18181B]"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
          </button>
          <button
            onClick={() => void api.enqueueNext(track)}
            title="下一首播放"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#18181B]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => void api.enqueueTail(track)}
            title="加入播放队列"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#18181B]"
          >
            <ListPlus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => onCollect(track)}
            title="收藏到歌单"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#2563EB]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => onComment(track)}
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
});

export function SearchView() {
  const searchKeyword = useLibraryStore((s) => s.searchKeyword);
  const searchTab = useLibraryStore((s) => s.searchTab);
  const setSearchTab = useLibraryStore((s) => s.setSearchTab);
  const searchResults = useLibraryStore((s) => s.searchResults);
  const searchTotal = useLibraryStore((s) => s.searchTotal);
  const searchHasMore = useLibraryStore((s) => s.searchHasMore);
  const searchArtists = useLibraryStore((s) => s.searchArtists);
  const searchArtistsTotal = useLibraryStore((s) => s.searchArtistsTotal);
  const searchArtistsHasMore = useLibraryStore((s) => s.searchArtistsHasMore);
  const searchAlbums = useLibraryStore((s) => s.searchAlbums);
  const searchAlbumsTotal = useLibraryStore((s) => s.searchAlbumsTotal);
  const searchAlbumsHasMore = useLibraryStore((s) => s.searchAlbumsHasMore);
  const searchPlaylists = useLibraryStore((s) => s.searchPlaylists);
  const searchPlaylistsTotal = useLibraryStore((s) => s.searchPlaylistsTotal);
  const searchPlaylistsHasMore = useLibraryStore((s) => s.searchPlaylistsHasMore);
  const loadingSearch = useLibraryStore((s) => s.loadingSearch);
  const loadingMoreSearch = useLibraryStore((s) => s.loadingMoreSearch);
  const searchHistory = useLibraryStore((s) => s.searchHistory);
  const error = useLibraryStore((s) => s.error);
  const search = useLibraryStore((s) => s.search);
  const loadMoreSearch = useLibraryStore((s) => s.loadMoreSearch);
  const removeSearchHistory = useLibraryStore((s) => s.removeSearchHistory);
  const clearSearchHistory = useLibraryStore((s) => s.clearSearchHistory);
  const openArtist = useLibraryStore((s) => s.openArtist);
  const openAlbum = useLibraryStore((s) => s.openAlbum);
  const selectPlaylist = useLibraryStore((s) => s.selectPlaylist);
  const prefetchPlaylistPreviews = useLibraryStore((s) => s.prefetchPlaylistPreviews);
  const likedIds = useLibraryStore((s) => s.likedIds);
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const openCollectModal = useLibraryStore((s) => s.openCollectModal);
  const openCommentDrawer = useLibraryStore((s) => s.openCommentDrawer);
  const currentTrackId = usePlayerStore((s) => s.snapshot.current_track?.id ?? null);
  const isPlaying = usePlayerStore((s) => s.snapshot.status === "playing");
  const [contextMenu, setContextMenu] = useState<TrackContextMenuState | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setViewportHeight(el.clientHeight);
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportHeight(entry.contentRect.height);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (searchTab === "playlist" && searchPlaylists.length > 0) {
      void prefetchPlaylistPreviews(searchPlaylists.slice(0, 10).map((p) => p.id));
    }
  }, [searchTab, searchPlaylists, prefetchPlaylistPreviews]);

  const handlePlayPlaylist = async (id: number) => {
    try {
      const detail = await api.getPlaylistTracks(id, false);
      if (detail.tracks.length > 0) {
        await api.playPlaylist(detail.tracks, 0);
      }
    } catch {
      void selectPlaylist(id);
    }
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    setScrollTop(0);
  }, [searchKeyword, searchTab]);

  const handleScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      if (scrollRef.current) {
        setScrollTop(scrollRef.current.scrollTop);
      }
    });
  }, []);

  const handleToggleLike = useCallback(
    (id: number) => {
      void toggleLike(id);
    },
    [toggleLike]
  );

  const handleCollect = useCallback(
    (track: Track) => openCollectModal([track]),
    [openCollectModal]
  );

  const handleComment = useCallback(
    (track: Track) => openCommentDrawer(track),
    [openCommentDrawer]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, track: Track) => {
      e.preventDefault();
      setContextMenu({
        track,
        x: e.clientX,
        y: e.clientY,
        onPlay: () => void api.playTrack(track),
      });
    },
    []
  );

  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIdx = Math.min(
    searchResults.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN
  );
  const visibleTracks = searchResults.slice(startIdx, endIdx);

  const activeTotal =
    searchTab === "song"
      ? searchTotal
      : searchTab === "artist"
      ? searchArtistsTotal
      : searchTab === "album"
      ? searchAlbumsTotal
      : searchPlaylistsTotal;
  const activeCount =
    searchTab === "song"
      ? searchResults.length
      : searchTab === "artist"
      ? searchArtists.length
      : searchTab === "album"
      ? searchAlbums.length
      : searchPlaylists.length;
  const activeHasMore =
    searchTab === "song"
      ? searchHasMore
      : searchTab === "artist"
      ? searchArtistsHasMore
      : searchTab === "album"
      ? searchAlbumsHasMore
      : searchPlaylistsHasMore;

  return (
    <main
      ref={scrollRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto px-6 pb-28 pt-2 scroll-pb-28 scroll-pt-3"
    >
      <div className="rounded-[24px] border border-[#E6E8EC]/80 bg-white p-6 shadow-[0_4px_24px_rgba(15,23,42,0.04)]">
        {!searchKeyword ? (
          <div className="mx-auto max-w-2xl py-8">
            <h2 className="text-xl font-bold tracking-tight text-[#18181B]">
              搜索音乐
            </h2>
            <p className="mt-1 text-xs text-[#6B7280]">
              在上方输入歌曲名、歌手、专辑或歌单名称，按回车或点击「搜索」
            </p>

            {searchHistory.length > 0 && (
              <div className="mt-8">
                <div className="mb-3 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-500">
                    <Clock className="h-3.5 w-3.5" />
                    最近搜索
                  </span>
                  <button
                    onClick={clearSearchHistory}
                    className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-[#E02D3E]"
                  >
                    <Trash2 className="h-3 w-3" />
                    清空
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {searchHistory.map((kw) => (
                    <div
                      key={kw}
                      className="group inline-flex items-center gap-1 rounded-full border border-[#E6E8EC] bg-[#F8F9FB] py-1.5 pl-3.5 pr-2 text-xs text-zinc-700 transition hover:border-[#E02D3E]/40 hover:bg-[#FFF1F2]"
                    >
                      <button
                        onClick={() => void search(kw)}
                        className="hover:text-[#E02D3E]"
                      >
                        {kw}
                      </button>
                      <button
                        onClick={() => removeSearchHistory(kw)}
                        className="rounded-full p-0.5 text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[#18181B]">
                  搜索 "{searchKeyword}"
                </h2>
                <p className="mt-1 text-xs text-[#6B7280]">
                  已显示{" "}
                  <span className="font-mono-num">{activeCount}</span> /{" "}
                  <span className="font-mono-num">{activeTotal}</span>{" "}
                  条结果
                  {searchTab === "song" ? "（双击单曲插播，保留原队列）" : ""}
                </p>
              </div>

              <div className="flex items-center gap-1.5 rounded-full border border-[#E6E8EC] bg-[#F8F9FB] p-1">
                {SEARCH_TABS.map((tab) => {
                  const active = searchTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => void setSearchTab(tab.key)}
                      className={`rounded-full px-3.5 py-1 text-xs font-medium transition ${
                        active
                          ? "bg-[#18181B] text-white shadow-2xs"
                          : "text-zinc-600 hover:text-[#18181B]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="mb-4 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-600">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => void search(searchKeyword, searchTab)}
                  className="ml-3 shrink-0 rounded-lg bg-white px-2.5 py-1 font-medium text-red-600 shadow-2xs hover:bg-red-100/60"
                >
                  重试
                </button>
              </div>
            )}

            {loadingSearch ? (
              <div className="py-16 text-center text-xs text-zinc-400">
                正在搜索...
              </div>
            ) : activeCount === 0 ? (
              <div className="py-16 text-center text-xs text-zinc-400">
                未找到与 "{searchKeyword}" 相关的结果
              </div>
            ) : (
              <>
                {searchTab === "song" && (
                  <div
                    style={{
                      height: searchResults.length * ROW_HEIGHT,
                      position: "relative",
                    }}
                  >
                    <div
                      style={{ transform: `translateY(${startIdx * ROW_HEIGHT}px)` }}
                    >
                      {visibleTracks.map((track, offset) => {
                        const idx = startIdx + offset;
                        return (
                          <SearchRow
                            key={`${track.id}-${idx}`}
                            track={track}
                            idx={idx}
                            isCurrent={currentTrackId === track.id}
                            isPlaying={isPlaying}
                            isLiked={likedIds.has(track.id)}
                            onToggleLike={handleToggleLike}
                            onCollect={handleCollect}
                            onComment={handleComment}
                            onContextMenu={handleContextMenu}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}

                {searchTab === "artist" && (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                    {searchArtists.map((artist) => (
                      <button
                        key={artist.id}
                        type="button"
                        onClick={() => void openArtist(artist.id)}
                        className="group flex flex-col items-center rounded-2xl border border-[#E6E8EC]/80 bg-[#F8F9FB]/60 p-4 text-center transition hover:border-[#2563EB]/30 hover:bg-white hover:shadow-md active:scale-[0.98]"
                      >
                        <CoverImage
                          src={artist.avatar_url}
                          size={200}
                          alt={artist.name}
                          className="h-24 w-24 rounded-full border border-[#E6E8EC] object-cover shadow-xs"
                          placeholderClassName="h-24 w-24 rounded-full"
                          fallbackIcon={<User className="h-8 w-8 text-zinc-400" />}
                        />
                        <div className="mt-3 w-full truncate text-[13px] font-semibold text-[#18181B] group-hover:text-[#2563EB]">
                          {artist.name}
                        </div>
                        {artist.alias.length > 0 && (
                          <div className="mt-0.5 w-full truncate text-[11px] text-zinc-500">
                            {artist.alias[0]}
                          </div>
                        )}
                        <div className="mt-1 text-[11px] text-zinc-400">
                          {artist.music_count} 首 · {artist.album_count} 专辑
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {searchTab === "album" && (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                    {searchAlbums.map((album) => (
                      <button
                        key={album.id}
                        type="button"
                        onClick={() => void openAlbum(album.id)}
                        className="group rounded-2xl border border-[#E6E8EC]/80 bg-[#F8F9FB]/60 p-3 text-left transition hover:border-[#2563EB]/30 hover:bg-white hover:shadow-md active:scale-[0.98]"
                      >
                        <CoverImage
                          src={album.cover_url}
                          size={220}
                          alt={album.name}
                          className="aspect-square w-full rounded-xl object-cover shadow-xs"
                          placeholderClassName="aspect-square w-full rounded-xl"
                          fallbackIcon={<Disc3 className="h-8 w-8 text-zinc-400" />}
                        />
                        <div className="mt-2.5 truncate text-[13px] font-semibold text-[#18181B] group-hover:text-[#2563EB]">
                          {album.name}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-zinc-500">
                          {album.artist_name || "未知歌手"}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[11px] text-zinc-400">
                          <span>{formatYear(album.publish_time)}</span>
                          <span>{album.track_count} 首</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {searchTab === "playlist" && (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                    {searchPlaylists.map((pl) => (
                      <PlaylistHoverCard
                        key={pl.id}
                        playlistId={pl.id}
                        name={pl.name}
                        coverUrl={pl.cover_url}
                        badgeText={
                          pl.play_count > 0
                            ? formatPlayCount(pl.play_count)
                            : `${pl.track_count} 首`
                        }
                        subtitle={pl.creator_name || undefined}
                        onOpen={() => void selectPlaylist(pl.id)}
                        onPlayAll={() => void handlePlayPlaylist(pl.id)}
                      />
                    ))}
                  </div>
                )}

                {activeHasMore && (
                  <div className="py-6 text-center">
                    <button
                      onClick={() => void loadMoreSearch()}
                      disabled={loadingMoreSearch}
                      className="rounded-full border border-[#E6E8EC] bg-[#F8F9FB] px-6 py-2 text-xs font-medium text-zinc-700 transition hover:bg-[#ECEEF2] active:scale-[0.97] disabled:opacity-50"
                    >
                      {loadingMoreSearch ? "正在加载更多..." : "加载更多结果"}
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
