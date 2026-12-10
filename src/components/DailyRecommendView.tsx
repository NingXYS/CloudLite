import { useState } from "react";
import { FolderPlus, Heart, ListPlus, MessageSquare, Play, Plus, RefreshCw } from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { usePlayerStore } from "../stores/usePlayerStore";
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

export function DailyRecommendView() {
  const dailyRecommend = useLibraryStore((s) => s.dailyRecommend);
  const loadingDaily = useLibraryStore((s) => s.loadingDaily);
  const error = useLibraryStore((s) => s.error);
  const loadDailyRecommend = useLibraryStore((s) => s.loadDailyRecommend);
  const likedIds = useLibraryStore((s) => s.likedIds);
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const openCollectModal = useLibraryStore((s) => s.openCollectModal);
  const openCommentDrawer = useLibraryStore((s) => s.openCommentDrawer);
  const currentTrackId = usePlayerStore((s) => s.snapshot.current_track?.id ?? null);
  const isPlaying = usePlayerStore((s) => s.snapshot.status === "playing");
  const [contextMenu, setContextMenu] = useState<TrackContextMenuState | null>(null);

  const items = dailyRecommend?.tracks ?? [];
  const tracks = items.map((item) => item.track);

  const now = new Date();
  const day = now.getDate();
  const month = now.getMonth() + 1;
  const weekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
  const weekday = weekdays[now.getDay()];

  return (
    <main className="flex-1 overflow-y-auto px-6 pb-6 pt-6 scroll-pb-6 scroll-pt-4">
      <div>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="glass-card flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-[22px] border border-[var(--cl-primary-border)]">
              <span className="text-[11px] font-semibold text-[var(--cl-primary)]">
                {month}月
              </span>
              <span className="font-mono-num text-3xl font-bold leading-tight text-[var(--cl-ink)]">
                {day}
              </span>
            </div>
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[var(--cl-ink)]">
                每日歌曲推荐
              </h2>
              <p className="mt-1 text-xs text-[var(--cl-muted)]">
                {weekday} · 根据你的音乐口味生成，每天 06:00 更新
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => void loadDailyRecommend(true)}
              disabled={loadingDaily}
              className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium text-[var(--cl-ink)] transition active:scale-[0.97] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingDaily ? "animate-spin" : ""}`} />
              刷新
            </button>
            {tracks.length > 0 && (
              <button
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
              onClick={() => void loadDailyRecommend(true)}
              className="liquid-glass-pill ml-3 shrink-0 rounded-full px-3 py-1 font-medium text-[var(--cl-primary)]"
            >
              重试
            </button>
          </div>
        )}

        {loadingDaily && items.length === 0 ? (
          <div className="py-16 text-center text-xs text-[var(--cl-silver)]">
            正在生成今日推荐...
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center text-xs text-[var(--cl-silver)]">
            暂无每日推荐内容
          </div>
        ) : (
          <div className="space-y-0.5">
            {items.map(({ track, reason }, idx) => {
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
                    <CoverImage
                      src={track.cover_url}
                      size={80}
                      alt={track.name}
                      className="h-9 w-9 shrink-0 rounded-[10px] object-cover ring-1 ring-black/[0.06] dark:ring-white/10"
                      placeholderClassName="h-9 w-9 shrink-0 rounded-[10px]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`truncate text-[13px] font-medium ${
                            isCurrent
                              ? "font-semibold text-[var(--cl-primary)]"
                              : "text-[var(--cl-ink)]"
                          }`}
                        >
                          {track.name}
                        </span>
                        {reason && (
                          <span className="shrink-0 rounded-full border border-[var(--cl-primary-border)] bg-[var(--cl-primary-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--cl-primary)]">
                            {reason}
                          </span>
                        )}
                      </div>
                      <TrackMetaLinks track={track} />
                    </div>
                  </div>

                  <div className="ml-4 flex shrink-0 items-center gap-2">
                    <button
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
                        onClick={() => void api.playPlaylist(tracks, idx)}
                        title="播放"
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
                        onClick={() => openCollectModal([track])}
                        title="收藏到歌单"
                        className="rounded-lg p-1.5 text-[var(--cl-muted)] hover:bg-black/[0.06] hover:text-[var(--cl-primary)] dark:hover:bg-white/10"
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                      </button>
                      <button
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
      </div>
      <TrackContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
    </main>
  );
}
