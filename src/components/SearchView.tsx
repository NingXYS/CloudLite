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
  if (!Number.isFinite(ms) || ms <= 0) return "0:00";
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
      className={`group flex select-none items-center justify-between rounded-[14px] px-3 transition-colors ${
        isCurrent
          ? "glass-nav-active"
          : "border border-transparent hover:bg-[var(--cl-row-hover)]"
      } ${!track.available ? "opacity-45" : ""}`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="font-mono-num flex w-7 shrink-0 items-center justify-end text-xs text-[var(--cl-silver)]">
          {isCurrent ? <EqualizerBars playing={isPlaying} /> : idx + 1}
        </span>
        <CoverImage
          src={track.cover_url}
          size={80}
          alt={track.name}
          className="h-9 w-9 shrink-0 rounded-[10px] object-cover ring-1 ring-black/[0.06] dark:ring-white/10"
          placeholderClassName="h-9 w-9 shrink-0 rounded-[10px]"
        />
        <div className="min-w-0 flex-1">
          <div
            className={`truncate text-[13px] font-medium ${
              isCurrent ? "font-semibold text-[var(--cl-primary)]" : "text-[var(--cl-ink)]"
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
              ? "text-[var(--cl-primary)] hover:bg-[var(--cl-primary-soft)]"
              : "opacity-0 text-[var(--cl-silver)] hover:bg-black/[0.06] hover:text-[var(--cl-primary)] group-hover:opacity-100 focus-visible:opacity-100 dark:hover:bg-white/10"
          }`}
        >
          <Heart className={`h-3.5 w-3.5 ${isLiked ? "fill-current" : ""}`} />
        </button>
        <div className="hidden items-center gap-1 group-hover:flex">
          <button
            onClick={() => void api.playTrack(track)}
            title="插播"
            className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
          </button>
          <button
            onClick={() => void api.enqueueNext(track)}
            title="下一首播放"
            className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => void api.enqueueTail(track)}
            title="加入播放队列"
            className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
          >
            <ListPlus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => onCollect(track)}
            title="收藏到歌单"
            className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-primary)] dark:hover:bg-white/10"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => onComment(track)}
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

  const handleOpenPlaylist = useCallback(
    (id: number) => {
      void selectPlaylist(id);
    },
    [selectPlaylist]
  );

  const handlePlayPlaylist = useCallback(
    (id: number) => {
      void (async () => {
        try {
          const detail = await api.getPlaylistTracks(id, false);
          if (detail.tracks.length > 0) {
            await api.playPlaylist(detail.tracks, 0);
          }
        } catch {
          void selectPlaylist(id);
        }
      })();
    },
    [selectPlaylist]
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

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
      className="flex-1 overflow-y-auto px-6 pb-6 pt-6 scroll-pb-6 scroll-pt-4"
    >
      <div>
        {!searchKeyword ? (
          <div className="mx-auto max-w-2xl py-8">
            <h2 className="text-xl font-bold tracking-tight text-[var(--cl-ink)]">
              搜索音乐
            </h2>
            <p className="mt-1 text-xs text-[var(--cl-muted)]">
              在上方输入歌曲名、歌手、专辑或歌单名称，按回车或点击「搜索」
            </p>

            {searchHistory.length > 0 && (
              <div className="mt-8">
                <div className="mb-3 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--cl-muted)]">
                    <Clock className="h-3.5 w-3.5" />
                    最近搜索
                  </span>
                  <button
                    onClick={clearSearchHistory}
                    className="inline-flex items-center gap-1 text-xs text-[var(--cl-silver)] hover:text-[var(--cl-primary)]"
                  >
                    <Trash2 className="h-3 w-3" />
                    清空
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {searchHistory.map((kw) => (
                    <div
                      key={kw}
                      className="liquid-glass-pill group inline-flex items-center gap-1 rounded-full py-1.5 pl-3.5 pr-2 text-xs text-[var(--cl-ink)] transition"
                    >
                      <button
                        onClick={() => void search(kw)}
                        className="hover:text-[var(--cl-primary)]"
                      >
                        {kw}
                      </button>
                      <button
                        onClick={() => removeSearchHistory(kw)}
                        className="rounded-full p-0.5 text-[var(--cl-silver)] hover:bg-black/[0.06] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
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
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[var(--cl-ink)]">
                  搜索 "{searchKeyword}"
                </h2>
                <p className="mt-1 text-xs text-[var(--cl-muted)]">
                  已显示{" "}
                  <span className="font-mono-num">{activeCount}</span> /{" "}
                  <span className="font-mono-num">{activeTotal}</span>{" "}
                  条结果
                  {searchTab === "song" ? "（双击单曲插播，保留原队列）" : ""}
                </p>
              </div>

              <div className="liquid-glass-pill flex items-center gap-1 rounded-full p-1">
                {SEARCH_TABS.map((tab) => {
                  const active = searchTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => void setSearchTab(tab.key)}
                      className={`rounded-full px-3.5 py-1 text-xs font-medium transition ${
                        active
                          ? "glass-cta"
                          : "text-[var(--cl-muted)] hover:text-[var(--cl-ink)]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="mb-4 flex items-center justify-between rounded-2xl border border-[var(--cl-primary-border)] bg-[var(--cl-primary-soft)] px-4 py-3 text-xs text-[var(--cl-primary)]">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => void search(searchKeyword, searchTab)}
                  className="liquid-glass-pill ml-3 shrink-0 rounded-full px-3 py-1 font-medium text-[var(--cl-primary)]"
                >
                  重试
                </button>
              </div>
            )}

            {loadingSearch ? (
              <div className="py-16 text-center text-xs text-[var(--cl-silver)]">
                正在搜索...
              </div>
            ) : activeCount === 0 ? (
              <div className="py-16 text-center text-xs text-[var(--cl-silver)]">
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
                        className="glass-card group flex flex-col items-center rounded-[22px] p-4 text-center transition hover:-translate-y-0.5 active:scale-[0.98]"
                      >
                        <CoverImage
                          src={artist.avatar_url}
                          size={200}
                          alt={artist.name}
                          className="h-24 w-24 rounded-full object-cover shadow-sm ring-2 ring-white/70 dark:ring-white/15"
                          placeholderClassName="h-24 w-24 rounded-full"
                          fallbackIcon={<User className="h-8 w-8 text-[var(--cl-silver)]" />}
                        />
                        <div className="mt-3 w-full truncate text-[13px] font-semibold text-[var(--cl-ink)] group-hover:text-[var(--cl-primary)]">
                          {artist.name}
                        </div>
                        {artist.alias.length > 0 && (
                          <div className="mt-0.5 w-full truncate text-[11px] text-[var(--cl-muted)]">
                            {artist.alias[0]}
                          </div>
                        )}
                        <div className="mt-1 text-[11px] text-[var(--cl-silver)]">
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
                        className="glass-card group rounded-[22px] p-3 text-left transition hover:-translate-y-0.5 active:scale-[0.98]"
                      >
                        <CoverImage
                          src={album.cover_url}
                          size={220}
                          alt={album.name}
                          className="aspect-square w-full rounded-[16px] object-cover shadow-sm"
                          placeholderClassName="aspect-square w-full rounded-[16px]"
                          fallbackIcon={<Disc3 className="h-8 w-8 text-[var(--cl-silver)]" />}
                        />
                        <div className="mt-2.5 truncate text-[13px] font-semibold text-[var(--cl-ink)] group-hover:text-[var(--cl-primary)]">
                          {album.name}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[var(--cl-muted)]">
                          {album.artist_name || "未知歌手"}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[11px] text-[var(--cl-silver)]">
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
                        onOpen={handleOpenPlaylist}
                        onPlayAll={handlePlayPlaylist}
                      />
                    ))}
                  </div>
                )}

                {activeHasMore && (
                  <div className="py-6 text-center">
                    <button
                      onClick={() => void loadMoreSearch()}
                      disabled={loadingMoreSearch}
                      className="liquid-glass-pill rounded-full px-6 py-2 text-xs font-medium text-[var(--cl-ink)] transition active:scale-[0.97] disabled:opacity-50"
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
