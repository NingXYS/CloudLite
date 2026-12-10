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
    <div className="flex w-full items-center gap-2.5 text-[11px] text-[var(--cl-muted)]">
      <span className="font-mono-num w-9 text-right">
        {formatTime(progress.position_secs)}
      </span>
      <CapsuleSlider
        value={progress.position_secs}
        max={maxSecs}
        onChange={(val) => void api.seek(val)}
        variant="progress"
        accent="vermilion"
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
    <footer className="glass-capsule relative z-30 flex h-[74px] w-full shrink-0 items-center justify-between rounded-[24px] px-4">
        {/* 左侧：圆形旋转封面 + 歌名 + 操作按钮 + 分色音质徽章 */}
        <div className="flex w-56 min-w-0 shrink-0 items-center gap-3 pl-1 lg:w-72">
          <button
            type="button"
            data-player-bar-cover="true"
            disabled={!track}
            onClick={() => track && setDetailOpen(true)}
            title={track ? "展开歌曲详情与歌词" : undefined}
            className="group relative h-12 w-12 shrink-0 overflow-hidden rounded-full border-2 border-white/85 bg-black/5 shadow-sm disabled:cursor-default dark:border-white/25 dark:bg-white/10"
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
              <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/30 text-white opacity-0 transition group-hover:opacity-100">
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
                className="min-w-0 flex-1 truncate text-left text-[13px] font-semibold text-[var(--cl-ink)] transition hover:text-[var(--cl-primary)] disabled:hover:text-[var(--cl-ink)]"
              >
                {track ? track.name : "未在播放"}
              </button>
              {track && (
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => void toggleLike(track.id)}
                    title={isLiked ? "取消喜欢" : "喜欢"}
                    className={`rounded-full p-1 transition active:scale-90 ${
                      isLiked
                        ? "text-[var(--cl-primary)] hover:bg-[var(--cl-primary-soft)]"
                        : "text-[var(--cl-silver)] hover:text-[var(--cl-primary)]"
                    }`}
                  >
                    <Heart className={`h-3.5 w-3.5 ${isLiked ? "fill-current" : ""}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => openCollectModal([track])}
                    title="收藏到歌单"
                    className="rounded-full p-1 text-[var(--cl-silver)] transition hover:text-[var(--cl-primary)] active:scale-90"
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
                    className={`rounded-full p-1 transition active:scale-90 ${
                      commentDrawerTrack?.id === track.id
                        ? "text-[var(--cl-primary)]"
                        : "text-[var(--cl-silver)] hover:text-[var(--cl-primary)]"
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
            <div className="truncate text-[11px] text-[var(--cl-muted)]">
              {track ? track.artists.join(" / ") : "选择一首歌曲开始"}
            </div>
            {aq && (
              <div className="mt-0.5 flex items-center gap-1 text-[10px]">
                <span
                  className={`font-mono-num truncate rounded-full border px-1.5 py-0.2 font-semibold ${getQualityMeta(aq.level).badgeClass}`}
                >
                  {getQualityMeta(aq.level).label} · {aq.format.toUpperCase()}
                  {aq.bitrate_kbps > 0 ? ` · ${aq.bitrate_kbps}k` : ""}
                </span>
                {aq.is_trial && (
                  <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.2 font-medium text-amber-700 dark:text-amber-300">
                    试听
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 中间：网易云红液态玻璃主播控与胶囊进度条 */}
        <div className="flex max-w-md flex-1 flex-col items-center gap-0.5 px-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={cycleMode}
              title="切换播放模式"
              className="text-[var(--cl-muted)] transition hover:text-[var(--cl-ink)] active:scale-90"
            >
              {snapshot.play_mode === "repeat_one" ? (
                <Repeat1 className="h-4 w-4 text-[var(--cl-primary)]" />
              ) : snapshot.play_mode === "shuffle" ? (
                <Shuffle className="h-4 w-4 text-[var(--cl-primary)]" />
              ) : (
                <Repeat className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void api.prev()}
              className="text-[var(--cl-ink)] transition hover:text-[var(--cl-primary)] active:scale-90"
            >
              <SkipBack className="h-4 w-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => void api.togglePause()}
              className="glass-cta flex h-10 w-10 items-center justify-center rounded-full"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 translate-x-0.5 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void api.next()}
              className="text-[var(--cl-ink)] transition hover:text-[var(--cl-primary)] active:scale-90"
            >
              <SkipForward className="h-4 w-4 fill-current" />
            </button>
          </div>

          <ProgressSlider />
        </div>

        {/* 右侧：液态玻璃音质菜单、胶囊音量条与队列 */}
        <div className="flex w-56 shrink-0 items-center justify-end gap-2.5 pr-1 lg:w-72 lg:gap-3">
          <QualityMenu
            value={snapshot.preferred_quality}
            onChange={(level) => void api.setQuality(level)}
            placement="up"
            glass
          />

          <div className="flex items-center gap-1.5">
            <Volume2 className="h-4 w-4 text-[var(--cl-muted)]" />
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
            type="button"
            onClick={() => setQueueOpen(!queueOpen)}
            title="播放队列"
            className={`rounded-full p-2 transition active:scale-90 ${
              queueOpen
                ? "bg-[var(--cl-primary-soft)] text-[var(--cl-primary)]"
                : "text-[var(--cl-muted)] hover:bg-black/[0.05] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
            }`}
          >
            <ListMusic className="h-4 w-4" />
          </button>
        </div>
      </footer>
  );
}
