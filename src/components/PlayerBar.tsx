import {
  ChevronUp,
  FolderPlus,
  Heart,
  ListMusic,
  MessageSquare,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
} from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { usePlayerStore } from "../stores/usePlayerStore";
import type { PlayMode } from "../types";
import { getQualityMeta } from "../utils/qualityStyle";
import { CapsuleSlider } from "./CapsuleSlider";
import { CoverImage } from "./CoverImage";
import { QualityMenu } from "./QualityMenu";

function formatTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "0:00";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function ProgressSlider() {
  const progress = usePlayerStore((s) => s.progress);
  const maxSecs = Math.max(progress.duration_secs, 1);

  return (
    <div className="flex w-full items-center gap-2.5 text-[11px] text-zinc-500">
      <span className="font-mono-num w-9 text-right">
        {formatTime(progress.position_secs)}
      </span>
      <CapsuleSlider
        value={progress.position_secs}
        max={maxSecs}
        onChange={(val) => void api.seek(val)}
        variant="progress"
        accent="blue"
        className="flex-1"
      />
      <span className="font-mono-num w-9">
        {formatTime(progress.duration_secs)}
      </span>
    </div>
  );
}

export function PlayerBar() {
  const snapshot = usePlayerStore((s) => s.snapshot);
  const queueOpen = usePlayerStore((s) => s.queueOpen);
  const setQueueOpen = usePlayerStore((s) => s.setQueueOpen);
  const setDetailOpen = usePlayerStore((s) => s.setDetailOpen);
  const likedIds = useLibraryStore((s) => s.likedIds);
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const openCollectModal = useLibraryStore((s) => s.openCollectModal);
  const openCommentDrawer = useLibraryStore((s) => s.openCommentDrawer);
  const closeCommentDrawer = useLibraryStore((s) => s.closeCommentDrawer);
  const commentDrawerTrack = useLibraryStore((s) => s.commentDrawerTrack);

  const track = snapshot.current_track;
  const isPlaying = snapshot.status === "playing";
  const aq = snapshot.actual_quality;
  const isLiked = track ? likedIds.has(track.id) : false;

  const cycleMode = () => {
    const order: PlayMode[] = ["sequence", "repeat_one", "shuffle"];
    const next = order[(order.indexOf(snapshot.play_mode) + 1) % order.length];
    void api.setPlayMode(next);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-6">
      <footer className="liquid-glass pointer-events-auto flex h-[72px] w-full max-w-5xl items-center justify-between rounded-full px-4">
        {/* 左侧：圆形旋转封面 + 歌名 + 红心 + 分色音质徽章 */}
        <div className="flex w-72 min-w-0 items-center gap-3 pl-1">
          <button
            type="button"
            data-player-bar-cover="true"
            disabled={!track}
            onClick={() => track && setDetailOpen(true)}
            title={track ? "展开歌曲详情与歌词" : undefined}
            className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-full border-2 border-white bg-zinc-100 shadow-sm disabled:cursor-default"
          >
            {track?.cover_url ? (
              <CoverImage
                src={track.cover_url}
                size={128}
                alt={track.name}
                style={{ animationPlayState: isPlaying ? "running" : "paused" }}
                className="animate-vinyl h-full w-full object-cover"
                placeholderClassName="h-full w-full"
              />
            ) : null}
            {track && (
              <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/25 text-white opacity-0 transition group-hover:opacity-100">
                <ChevronUp className="h-4 w-4" />
              </span>
            )}
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!track}
                onClick={() => track && setDetailOpen(true)}
                className="truncate text-left text-[13px] font-semibold text-[#18181B] hover:text-[#2563EB] disabled:hover:text-[#18181B]"
              >
                {track ? track.name : "未在播放"}
              </button>
              {track && (
                <>
                  <button
                    type="button"
                    onClick={() => void toggleLike(track.id)}
                    title={isLiked ? "取消喜欢" : "喜欢"}
                    className={`shrink-0 rounded-full p-0.5 transition active:scale-90 ${
                      isLiked
                        ? "text-[#F43F5E] hover:bg-rose-50"
                        : "text-zinc-400 hover:text-[#F43F5E]"
                    }`}
                  >
                    <Heart className={`h-3.5 w-3.5 ${isLiked ? "fill-current" : ""}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => openCollectModal([track])}
                    title="收藏到歌单"
                    className="shrink-0 rounded-full p-0.5 text-zinc-400 transition hover:text-[#2563EB] active:scale-90"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      commentDrawerTrack?.id === track.id
                        ? closeCommentDrawer()
                        : openCommentDrawer(track)
                    }
                    title="查看评论"
                    className={`shrink-0 rounded-full p-0.5 transition active:scale-90 ${
                      commentDrawerTrack?.id === track.id
                        ? "text-[#2563EB]"
                        : "text-zinc-400 hover:text-[#2563EB]"
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
            <div className="truncate text-[11px] text-[#6B7280]">
              {track ? track.artists.join(" / ") : "选择一首歌曲开始"}
            </div>
            {aq && (
              <div className="mt-0.5 flex items-center gap-1 text-[10px]">
                <span
                  className={`font-mono-num rounded-full border px-1.5 py-0.2 font-semibold ${getQualityMeta(aq.level).badgeClass}`}
                >
                  {getQualityMeta(aq.level).label} · {aq.format.toUpperCase()}
                  {aq.bitrate_kbps > 0 ? ` · ${aq.bitrate_kbps}k` : ""}
                </span>
                {aq.is_trial && (
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.2 font-medium text-amber-700">
                    试听
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 中间：播控按钮与圆润胶囊进度条 */}
        <div className="flex max-w-md flex-1 flex-col items-center gap-0.5 px-4">
          <div className="flex items-center gap-4">
            <button
              onClick={cycleMode}
              title="切换播放模式"
              className="text-zinc-500 transition hover:text-[#18181B] active:scale-90"
            >
              {snapshot.play_mode === "repeat_one" ? (
                <Repeat1 className="h-4 w-4 text-[#2563EB]" />
              ) : snapshot.play_mode === "shuffle" ? (
                <Shuffle className="h-4 w-4 text-[#2563EB]" />
              ) : (
                <Repeat className="h-4 w-4" />
              )}
            </button>

            <button
              onClick={() => void api.prev()}
              className="text-[#18181B] transition hover:text-[#2563EB] active:scale-90"
            >
              <SkipBack className="h-4 w-4 fill-current" />
            </button>

            <button
              onClick={() => void api.togglePause()}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#18181B] text-white shadow-md shadow-zinc-900/20 transition hover:bg-zinc-800 active:scale-95"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 translate-x-0.5 fill-current" />
              )}
            </button>

            <button
              onClick={() => void api.next()}
              className="text-[#18181B] transition hover:text-[#2563EB] active:scale-90"
            >
              <SkipForward className="h-4 w-4 fill-current" />
            </button>
          </div>

          <ProgressSlider />
        </div>

        {/* 右侧：自定义液态玻璃音质菜单、胶囊音量条与队列 */}
        <div className="flex w-72 items-center justify-end gap-3 pr-1">
          <QualityMenu
            value={snapshot.preferred_quality}
            onChange={(level) => void api.setQuality(level)}
            placement="up"
            glass
          />

          <div className="flex items-center gap-1.5">
            <Volume2 className="h-4 w-4 text-zinc-500" />
            <CapsuleSlider
              value={snapshot.volume}
              max={100}
              onChange={(val) => void api.setVolume(Math.round(val))}
              variant="volume"
              accent="ink"
              className="w-20"
            />
          </div>

          <button
            onClick={() => setQueueOpen(!queueOpen)}
            title="播放队列"
            className={`rounded-full p-2 transition active:scale-90 ${
              queueOpen
                ? "bg-blue-500/12 text-[#2563EB]"
                : "text-zinc-500 hover:bg-black/[0.05] hover:text-[#18181B]"
            }`}
          >
            <ListMusic className="h-4 w-4" />
          </button>
        </div>
      </footer>
    </div>
  );
}
