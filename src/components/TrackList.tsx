import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Heart, ListPlus, Play, Plus } from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { usePlayerStore } from "../stores/usePlayerStore";
import type { Track } from "../types";
import { coverThumb } from "../utils/image";
import { EqualizerBars } from "./EqualizerBars";

const ROW_HEIGHT = 56;
const OVERSCAN = 8;

function formatDuration(ms: number): string {
  const totalSecs = Math.floor(ms / 1000);
  const m = Math.floor(totalSecs / 60);
  const s = totalSecs % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

interface TrackRowProps {
  track: Track;
  idx: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  onPlay: (track: Track, idx: number) => void;
  onToggleLike: (id: number) => void;
}

const TrackRow = memo(function TrackRow({
  track,
  idx,
  isCurrent,
  isPlaying,
  isLiked,
  onPlay,
  onToggleLike,
}: TrackRowProps) {
  return (
    <div
      style={{ height: ROW_HEIGHT }}
      onDoubleClick={() => onPlay(track, idx)}
      className={`group flex items-center justify-between rounded-xl px-3 transition-colors ${
        isCurrent ? "bg-blue-50/80" : "hover:bg-[#F3F4F6]/80"
      } ${!track.available ? "opacity-45" : ""}`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="font-mono-num flex w-7 shrink-0 items-center justify-end text-xs text-zinc-400">
          {isCurrent ? <EqualizerBars playing={isPlaying} /> : idx + 1}
        </span>
        {track.cover_url ? (
          <img
            src={coverThumb(track.cover_url, 80)}
            alt={track.name}
            loading="lazy"
            decoding="async"
            className="h-9 w-9 shrink-0 rounded-lg bg-zinc-100 object-cover"
          />
        ) : (
          <div className="h-9 w-9 shrink-0 rounded-lg bg-zinc-100" />
        )}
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
            onClick={() => onPlay(track, idx)}
            title="播放"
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
        </div>
        <span className="font-mono-num w-12 text-right text-xs text-zinc-400">
          {formatDuration(track.duration_ms)}
        </span>
      </div>
    </div>
  );
});

export function TrackList() {
  const currentDetail = useLibraryStore((s) => s.currentDetail);
  const loadingTracks = useLibraryStore((s) => s.loadingTracks);
  const error = useLibraryStore((s) => s.error);
  const likedIds = useLibraryStore((s) => s.likedIds);
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const currentTrackId = usePlayerStore((s) => s.snapshot.current_track?.id ?? null);
  const isPlaying = usePlayerStore((s) => s.snapshot.status === "playing");

  const tracks = currentDetail?.tracks ?? [];
  const summary = currentDetail?.summary;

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
  }, [summary?.id]);

  const handleScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      if (scrollRef.current) {
        setScrollTop(scrollRef.current.scrollTop);
      }
    });
  }, []);

  const handlePlay = useCallback(
    (_track: Track, idx: number) => {
      void api.playPlaylist(tracks, idx);
    },
    [tracks]
  );

  const handleToggleLike = useCallback(
    (id: number) => {
      void toggleLike(id);
    },
    [toggleLike]
  );

  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const endIdx = Math.min(
    tracks.length,
    Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN
  );
  const visibleTracks = tracks.slice(startIdx, endIdx);

  return (
    <main
      ref={scrollRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto px-6 pb-28 pt-2"
    >
      <div className="rounded-[24px] border border-[#E6E8EC]/80 bg-white p-6 shadow-[0_4px_24px_rgba(15,23,42,0.04)]">
        {/* 歌单 Hero 头图区 */}
        <div className="mb-6 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-center gap-5">
            {summary?.cover_url ? (
              <img
                src={coverThumb(summary.cover_url, 260)}
                alt={summary.name}
                decoding="async"
                className="h-28 w-28 shrink-0 rounded-[20px] bg-zinc-100 object-cover shadow-md"
              />
            ) : (
              <div className="h-28 w-28 shrink-0 rounded-[20px] bg-zinc-100" />
            )}
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[#18181B]">
                {summary?.name ?? "请选择歌单"}
              </h2>
              {summary && (
                <p className="mt-1.5 text-xs text-[#6B7280]">
                  {summary.creator_name} · 共{" "}
                  <span className="font-mono-num">{tracks.length}</span> 首歌曲
                </p>
              )}
              {tracks.length > 0 && (
                <button
                  onClick={() => void api.playPlaylist(tracks, 0)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#2563EB] px-5 py-2 text-xs font-semibold text-white shadow-md shadow-blue-500/20 transition hover:bg-[#1D4ED8] active:scale-[0.97]"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  播放全部
                </button>
              )}
            </div>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-600">
            {error}
          </div>
        )}

        {loadingTracks ? (
          <div className="py-16 text-center text-xs text-zinc-400">
            正在加载歌曲列表...
          </div>
        ) : tracks.length === 0 ? (
          <div className="py-16 text-center text-xs text-zinc-400">
            暂无歌曲
          </div>
        ) : (
          <div
            style={{ height: tracks.length * ROW_HEIGHT, position: "relative" }}
          >
            <div style={{ transform: `translateY(${startIdx * ROW_HEIGHT}px)` }}>
              {visibleTracks.map((track, offset) => {
                const idx = startIdx + offset;
                return (
                  <TrackRow
                    key={`${track.id}-${idx}`}
                    track={track}
                    idx={idx}
                    isCurrent={currentTrackId === track.id}
                    isPlaying={isPlaying}
                    isLiked={likedIds.has(track.id)}
                    onPlay={handlePlay}
                    onToggleLike={handleToggleLike}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
