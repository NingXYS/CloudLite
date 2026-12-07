import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Clock, FolderPlus, Heart, ListPlus, MessageSquare, Play, Plus, Trash2, X } from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { usePlayerStore } from "../stores/usePlayerStore";
import type { Track } from "../types";
import { CoverImage } from "./CoverImage";
import { EqualizerBars } from "./EqualizerBars";
import { TrackContextMenu, type TrackContextMenuState } from "./TrackContextMenu";

const ROW_HEIGHT = 56;
const OVERSCAN = 8;

function formatDuration(ms: number): string {
  const totalSecs = Math.floor(ms / 1000);
  const m = Math.floor(totalSecs / 60);
  const s = totalSecs % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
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
      className={`group flex items-center justify-between rounded-xl px-3 transition-colors ${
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
          <div className="truncate text-xs text-[#6B7280]">
            {track.artists.join(" / ")} · {track.album}
          </div>
        </div>
      </div>

      <div className="ml-4 flex shrink-0 items-center gap-2">
        <button
          onClick={() => onToggleLike(track.id)}
          title={isLiked ? "取消喜欢" : "喜欢"}
          className={`rounded-lg p-1.5 transition active:scale-90 ${
            isLiked
              ? "text-[#E02D3E] hover:bg-[#FFF1F2]"
              : "opacity-0 text-zinc-400 hover:bg-zinc-200/70 hover:text-[#E02D3E] group-hover:opacity-100"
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
  const searchResults = useLibraryStore((s) => s.searchResults);
  const searchTotal = useLibraryStore((s) => s.searchTotal);
  const searchHasMore = useLibraryStore((s) => s.searchHasMore);
  const loadingSearch = useLibraryStore((s) => s.loadingSearch);
  const loadingMoreSearch = useLibraryStore((s) => s.loadingMoreSearch);
  const searchHistory = useLibraryStore((s) => s.searchHistory);
  const error = useLibraryStore((s) => s.error);
  const search = useLibraryStore((s) => s.search);
  const loadMoreSearch = useLibraryStore((s) => s.loadMoreSearch);
  const removeSearchHistory = useLibraryStore((s) => s.removeSearchHistory);
  const clearSearchHistory = useLibraryStore((s) => s.clearSearchHistory);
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
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    setScrollTop(0);
  }, [searchKeyword]);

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

  return (
    <main
      ref={scrollRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto px-6 pb-28 pt-2"
    >
      <div className="rounded-[24px] border border-[#E6E8EC]/80 bg-white p-6 shadow-[0_4px_24px_rgba(15,23,42,0.04)]">
        {!searchKeyword ? (
          <div className="mx-auto max-w-2xl py-8">
            <h2 className="text-xl font-bold tracking-tight text-[#18181B]">
              搜索音乐
            </h2>
            <p className="mt-1 text-xs text-[#6B7280]">
              在上方输入歌曲名、歌手或专辑名称，按回车或点击「搜索」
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
            <div className="mb-5 flex items-end justify-between">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[#18181B]">
                  搜索 "{searchKeyword}"
                </h2>
                <p className="mt-1 text-xs text-[#6B7280]">
                  已显示{" "}
                  <span className="font-mono-num">{searchResults.length}</span> /{" "}
                  <span className="font-mono-num">{searchTotal}</span>{" "}
                  首结果（双击单曲插播，保留原队列）
                </p>
              </div>
            </div>

            {error && (
              <div className="mb-4 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-600">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => void search(searchKeyword)}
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
            ) : searchResults.length === 0 ? (
              <div className="py-16 text-center text-xs text-zinc-400">
                未找到与 "{searchKeyword}" 相关的歌曲
              </div>
            ) : (
              <>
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

                {searchHasMore && (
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
