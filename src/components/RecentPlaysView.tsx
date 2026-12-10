import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Clock,
  FolderPlus,
  Heart,
  ListPlus,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { usePlayerStore } from "../stores/usePlayerStore";
import type { Track } from "../types";
import { CoverImage } from "./CoverImage";
import { EqualizerBars } from "./EqualizerBars";
import { TrackContextMenu, type TrackContextMenuState } from "./TrackContextMenu";
import { TrackMetaLinks } from "./TrackMetaLinks";

const ROW_HEIGHT = 56;
const OVERSCAN = 8;

function formatDuration(ms: number): string {
  const totalSecs = Math.floor(ms / 1000);
  const m = Math.floor(totalSecs / 60);
  const s = totalSecs % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function formatPlayedAt(ms: number): string {
  if (!ms || ms <= 0) return "";
  const now = Date.now();
  const diffSec = Math.max(0, Math.floor((now - ms) / 1000));
  if (diffSec < 60) return "刚刚";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 24 * 3600) {
    const d = new Date(ms);
    const today = new Date(now);
    if (
      d.getFullYear() === today.getFullYear() &&
      d.getMonth() === today.getMonth() &&
      d.getDate() === today.getDate()
    ) {
      return `${Math.floor(diffSec / 3600)} 小时前`;
    }
  }
  const d = new Date(ms);
  const today = new Date(now);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const hh = d.getHours().toString().padStart(2, "0");
  const mm = d.getMinutes().toString().padStart(2, "0");
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return `昨天 ${hh}:${mm}`;
  }
  if (d.getFullYear() === today.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

interface RecentTrackRowProps {
  track: Track;
  playedAtMs: number;
  idx: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  onPlay: (idx: number) => void;
  onToggleLike: (songId: number) => void;
  onCollect: (track: Track) => void;
  onComment: (track: Track) => void;
  onRemove: (songId: number) => void;
  onContextMenu: (e: React.MouseEvent, track: Track, idx: number) => void;
}

const RecentTrackRow = memo(function RecentTrackRow({
  track,
  playedAtMs,
  idx,
  isCurrent,
  isPlaying,
  isLiked,
  onPlay,
  onToggleLike,
  onCollect,
  onComment,
  onRemove,
  onContextMenu,
}: RecentTrackRowProps) {
  const timeLabel = formatPlayedAt(playedAtMs);

  return (
    <div
      style={{ height: ROW_HEIGHT }}
      onDoubleClick={() => onPlay(idx)}
      onContextMenu={(e) => onContextMenu(e, track, idx)}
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
          deferMs={idx < 20 ? 0 : 45}
          className="h-9 w-9 shrink-0 rounded-[10px] object-cover ring-1 ring-black/[0.06] dark:ring-white/10"
          placeholderClassName="h-9 w-9 shrink-0 rounded-[10px]"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className={`truncate text-[13px] font-medium ${
                isCurrent ? "font-semibold text-[var(--cl-primary)]" : "text-[var(--cl-ink)]"
              }`}
            >
              {track.name}
            </span>
          </div>
          <TrackMetaLinks track={track} />
        </div>
      </div>

      <div className="ml-4 flex shrink-0 items-center gap-2">
        <button
          type="button"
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
            type="button"
            onClick={() => onPlay(idx)}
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
            onClick={() => onCollect(track)}
            title="收藏到歌单"
            className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-primary)] dark:hover:bg-white/10"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onComment(track)}
            title="查看评论"
            className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-primary)] dark:hover:bg-white/10"
          >
            <MessageSquare className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onRemove(track.id)}
            title="从最近播放移除"
            className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-primary)] dark:hover:bg-white/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {timeLabel && (
          <span className="w-18 text-right text-[11px] text-[var(--cl-silver)] group-hover:hidden">
            {timeLabel}
          </span>
        )}

        <span className="font-mono-num w-12 text-right text-xs text-[var(--cl-silver)]">
          {formatDuration(track.duration_ms)}
        </span>
      </div>
    </div>
  );
});

export function RecentPlaysView() {
  const recentPlays = useLibraryStore((s) => s.recentPlays);
  const loadingRecent = useLibraryStore((s) => s.loadingRecent);
  const error = useLibraryStore((s) => s.error);
  const loadRecentPlays = useLibraryStore((s) => s.loadRecentPlays);
  const removeRecentPlay = useLibraryStore((s) => s.removeRecentPlay);
  const clearRecentPlays = useLibraryStore((s) => s.clearRecentPlays);
  const openDiscoverView = useLibraryStore((s) => s.openDiscoverView);
  const likedIds = useLibraryStore((s) => s.likedIds);
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const openCollectModal = useLibraryStore((s) => s.openCollectModal);
  const openCommentDrawer = useLibraryStore((s) => s.openCommentDrawer);
  const currentTrackId = usePlayerStore((s) => s.snapshot.current_track?.id ?? null);
  const isPlaying = usePlayerStore((s) => s.snapshot.status === "playing");

  const [filter, setFilter] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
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
    return () => {
      ro.disconnect();
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const filteredItems = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return recentPlays;
    return recentPlays.filter(({ track }) => {
      if (track.name.toLowerCase().includes(q)) return true;
      if (track.album.toLowerCase().includes(q)) return true;
      return track.artists.some((a) => a.toLowerCase().includes(q));
    });
  }, [recentPlays, filter]);

  const tracks = useMemo(() => filteredItems.map((item) => item.track), [filteredItems]);
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;

  const handleScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      if (scrollRef.current) {
        setScrollTop(scrollRef.current.scrollTop);
      }
    });
  }, []);

  const handlePlay = useCallback((idx: number) => {
    void api.playPlaylist(tracksRef.current, idx);
  }, []);

  const handleToggleLike = useCallback(
    (songId: number) => {
      void toggleLike(songId);
    },
    [toggleLike]
  );

  const handleCollect = useCallback(
    (track: Track) => {
      openCollectModal([track]);
    },
    [openCollectModal]
  );

  const handleComment = useCallback(
    (track: Track) => {
      openCommentDrawer(track);
    },
    [openCommentDrawer]
  );

  const handleRemove = useCallback(
    (songId: number) => {
      void removeRecentPlay(songId);
    },
    [removeRecentPlay]
  );

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, track: Track, idx: number) => {
      e.preventDefault();
      setContextMenu({
        track,
        x: e.clientX,
        y: e.clientY,
        onPlay: () => void api.playPlaylist(tracksRef.current, idx),
        onRemoveFromPlaylist: () => void removeRecentPlay(track.id),
        removeLabel: "从最近播放移除",
      });
    },
    [removeRecentPlay]
  );

  const headerOffset = 128;
  const effectiveScroll = Math.max(0, scrollTop - headerOffset);
  const startIdx = Math.max(0, Math.floor(effectiveScroll / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const endIdx = Math.min(filteredItems.length, startIdx + visibleCount);
  const visibleItems = filteredItems.slice(startIdx, endIdx);

  return (
    <main
      ref={scrollRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto px-6 pb-6 pt-6 scroll-pb-6 scroll-pt-4"
    >
      <div>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="glass-card flex h-20 w-20 shrink-0 items-center justify-center rounded-[22px] border border-[var(--cl-primary-border)] text-[var(--cl-primary)]">
              <Clock className="h-9 w-9" />
            </div>
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[var(--cl-ink)]">
                最近播放
              </h2>
              <p className="mt-1 text-xs text-[var(--cl-muted)]">
                {recentPlays.length > 0
                  ? `共记录 ${recentPlays.length} 首曲目 · 自动记录播放并同步云端足迹`
                  : "播放过的歌曲将自动记录在这里，支持云端同步"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {recentPlays.length > 0 && (
              <div className="glass-input flex h-9 w-48 items-center rounded-full px-3">
                <Search className="h-3.5 w-3.5 shrink-0 text-[var(--cl-silver)]" />
                <input
                  type="text"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value);
                    if (scrollRef.current) scrollRef.current.scrollTop = 0;
                    setScrollTop(0);
                  }}
                  placeholder="筛选歌曲/歌手..."
                  className="h-full min-w-0 flex-1 bg-transparent px-2 text-xs text-[var(--cl-ink)] placeholder-[var(--cl-silver)] outline-none"
                />
                {filter && (
                  <button
                    type="button"
                    onClick={() => setFilter("")}
                    className="rounded-full p-0.5 text-[var(--cl-silver)] transition hover:text-[var(--cl-ink)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => void loadRecentPlays(true)}
              disabled={loadingRecent}
              className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium text-[var(--cl-ink)] transition active:scale-[0.97] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingRecent ? "animate-spin" : ""}`} />
              同步云端
            </button>

            {recentPlays.length > 0 &&
              (confirmClear ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClear(false);
                      void clearRecentPlays();
                    }}
                    className="rounded-full border border-[var(--cl-primary-border)] bg-[var(--cl-primary-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--cl-primary)] transition active:scale-[0.97]"
                  >
                    确认清空
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="liquid-glass-pill rounded-full px-3 py-2 text-xs text-[var(--cl-muted)] transition"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-[var(--cl-muted)] transition hover:text-[var(--cl-primary)] active:scale-[0.97]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  清空
                </button>
              ))}

            {tracks.length > 0 && (
              <button
                type="button"
                onClick={() => void api.playPlaylist(tracks, 0)}
                className="glass-cta inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-semibold"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                播放全部
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="mb-4 flex items-center justify-between rounded-2xl border border-[var(--cl-primary-border)] bg-[var(--cl-primary-soft)] px-4 py-3 text-xs text-[var(--cl-primary)]">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadRecentPlays(true)}
              className="liquid-glass-pill ml-3 shrink-0 rounded-full px-3 py-1 font-medium text-[var(--cl-primary)]"
            >
              重试
            </button>
          </div>
        )}

        {loadingRecent && recentPlays.length === 0 ? (
          <div className="py-16 text-center text-xs text-[var(--cl-silver)]">
            正在同步最近播放记录...
          </div>
        ) : recentPlays.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="glass-card mb-4 flex h-14 w-14 items-center justify-center rounded-2xl text-[var(--cl-silver)]">
              <Clock className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium text-[var(--cl-ink)]">暂无最近播放记录</p>
            <p className="mt-1 text-xs text-[var(--cl-silver)]">
              去听几首歌，或点击上方「同步云端」拉取网易云账号历史
            </p>
            <button
              type="button"
              onClick={() => openDiscoverView()}
              className="liquid-glass-pill mt-4 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium text-[var(--cl-primary)] transition active:scale-[0.97]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              去发现音乐
            </button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-16 text-center text-xs text-[var(--cl-silver)]">
            没有匹配「{filter}」的最近播放曲目
          </div>
        ) : (
          <div style={{ height: filteredItems.length * ROW_HEIGHT, position: "relative" }}>
            <div style={{ transform: `translateY(${startIdx * ROW_HEIGHT}px)` }}>
              {visibleItems.map(({ track, played_at_ms }, offset) => {
                const idx = startIdx + offset;
                return (
                  <RecentTrackRow
                    key={`${track.id}-${idx}`}
                    track={track}
                    playedAtMs={played_at_ms}
                    idx={idx}
                    isCurrent={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isLiked={likedIds.has(track.id)}
                    onPlay={handlePlay}
                    onToggleLike={handleToggleLike}
                    onCollect={handleCollect}
                    onComment={handleComment}
                    onRemove={handleRemove}
                    onContextMenu={handleContextMenu}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>
      <TrackContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
    </main>
  );
}
