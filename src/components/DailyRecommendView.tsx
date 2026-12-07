import { useState } from "react";
import { FolderPlus, Heart, ListPlus, MessageSquare, Play, Plus, RefreshCw } from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { usePlayerStore } from "../stores/usePlayerStore";
import { CoverImage } from "./CoverImage";
import { EqualizerBars } from "./EqualizerBars";
import { TrackContextMenu, type TrackContextMenuState } from "./TrackContextMenu";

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
    <main className="flex-1 overflow-y-auto px-6 pb-28 pt-2">
      <div className="rounded-[24px] border border-[#E6E8EC]/80 bg-white p-6 shadow-[0_4px_24px_rgba(15,23,42,0.04)]">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-18 w-18 shrink-0 flex-col items-center justify-center rounded-[20px] border border-[#E02D3E]/15 bg-gradient-to-br from-[#FFF1F2] to-white shadow-xs">
              <span className="text-[11px] font-semibold text-[#E02D3E]">
                {month}月
              </span>
              <span className="font-mono-num text-2xl font-bold leading-tight text-[#18181B]">
                {day}
              </span>
            </div>
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[#18181B]">
                每日歌曲推荐
              </h2>
              <p className="mt-1 text-xs text-[#6B7280]">
                {weekday} · 根据你的音乐口味生成，每天 06:00 更新
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => void loadDailyRecommend(true)}
              disabled={loadingDaily}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E6E8EC] bg-[#F8F9FB] px-4 py-2 text-xs font-medium text-zinc-700 transition hover:bg-[#ECEEF2] active:scale-[0.97] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingDaily ? "animate-spin" : ""}`} />
              刷新
            </button>
            {tracks.length > 0 && (
              <button
                onClick={() => void api.playPlaylist(tracks, 0)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#E02D3E] px-5 py-2 text-xs font-semibold text-white shadow-md shadow-[#E02D3E]/25 transition hover:bg-[#c82333] active:scale-[0.97]"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                播放全部
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-600">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadDailyRecommend(true)}
              className="ml-3 shrink-0 rounded-lg bg-white px-2.5 py-1 font-medium text-red-600 shadow-2xs hover:bg-red-100/60"
            >
              重试
            </button>
          </div>
        )}

        {loadingDaily && items.length === 0 ? (
          <div className="py-16 text-center text-xs text-zinc-400">
            正在生成今日推荐...
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center text-xs text-zinc-400">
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
                  className={`group flex h-14 items-center justify-between rounded-xl px-3 transition-colors ${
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
                      <div className="flex items-center gap-2">
                        <span
                          className={`truncate text-[13px] font-medium ${
                            isCurrent ? "text-[#2563EB]" : "text-[#18181B]"
                          }`}
                        >
                          {track.name}
                        </span>
                        {reason && (
                          <span className="shrink-0 rounded-md bg-[#FFF1F2] px-1.5 py-0.5 text-[10px] font-medium text-[#E02D3E]">
                            {reason}
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-[#6B7280]">
                        {track.artists.join(" / ")} · {track.album}
                      </div>
                    </div>
                  </div>

                  <div className="ml-4 flex shrink-0 items-center gap-2">
                    <button
                      onClick={() => void toggleLike(track.id)}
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
                        onClick={() => void api.playPlaylist(tracks, idx)}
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
                      <button
                        onClick={() => openCollectModal([track])}
                        title="收藏到歌单"
                        className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 hover:text-[#2563EB]"
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                      </button>
                      <button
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
      </div>
      <TrackContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
    </main>
  );
}
