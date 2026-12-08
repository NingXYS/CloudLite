import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  FolderPlus,
  Heart,
  MessageSquare,
  Music2,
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
import type { LyricData, PlayMode, QualityLevel } from "../types";
import { extractLuminousPalette, type LuminousPalette } from "../utils/color";
import { getQualityMeta } from "../utils/qualityStyle";
import { CapsuleSlider } from "./CapsuleSlider";
import { CommentPanel } from "./CommentPanel";
import { CoverImage } from "./CoverImage";
import { QualityMenu } from "./QualityMenu";
import { VinylTurntable } from "./VinylTurntable";

function formatTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "0:00";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function DetailProgressSlider({
  qualityLevel,
  qualityLabel,
  isTrial,
}: {
  qualityLevel: QualityLevel | null;
  qualityLabel: string | null;
  isTrial: boolean;
}) {
  const progress = usePlayerStore((s) => s.progress);
  const maxSecs = Math.max(progress.duration_secs, 1);
  const badgeStyle = qualityLevel
    ? getQualityMeta(qualityLevel).badgeClass
    : "bg-white/75 text-zinc-700 border-white/80";

  return (
    <div className="w-full space-y-1">
      <CapsuleSlider
        value={progress.position_secs}
        max={maxSecs}
        onChange={(val) => void api.seek(val)}
        variant="progress"
        accent="blue"
      />
      <div className="flex items-center justify-between text-[11px] text-zinc-600">
        <span className="font-mono-num">
          {formatTime(progress.position_secs)}
        </span>
        {qualityLabel && (
          <span
            className={`font-mono-num inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold backdrop-blur-md ${badgeStyle}`}
          >
            {qualityLabel}
            {isTrial && (
              <span className="rounded bg-amber-100 px-1 text-amber-700">
                试听
              </span>
            )}
          </span>
        )}
        <span className="font-mono-num">
          {formatTime(progress.duration_secs)}
        </span>
      </div>
    </div>
  );
}

interface LyricPaneProps {
  songId: number;
}

function LyricPane({ songId }: LyricPaneProps) {
  const positionSecs = usePlayerStore((s) => s.progress.position_secs);
  const [lyric, setLyric] = useState<LyricData | null>(null);
  const [loading, setLoading] = useState(false);
  const [showTranslation, setShowTranslation] = useState(true);
  const [showRomaji, setShowRomaji] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const userScrollingUntilRef = useRef<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLyric(null);
    lineRefs.current = [];

    api
      .getSongLyric(songId)
      .then((data) => {
        if (!cancelled) {
          setLyric(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLyric({
            song_id: songId,
            lines: [],
            has_translation: false,
            has_romaji: false,
            instrumental: true,
          });
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [songId]);

  const activeIndex = useMemo(() => {
    if (!lyric || lyric.lines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyric.lines.length; i++) {
      if (lyric.lines[i].time_secs <= positionSecs + 0.15) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyric, positionSecs]);

  // 严格仅滚动内层歌词容器，绝不触发外层 fixed 容器滚动遮挡顶部按钮
  useEffect(() => {
    if (activeIndex < 0) return;
    if (Date.now() < userScrollingUntilRef.current) return;
    const container = containerRef.current;
    const el = lineRefs.current[activeIndex];
    if (container && el) {
      const targetTop = Math.max(
        0,
        el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2
      );
      container.scrollTo({ top: targetTop, behavior: "smooth" });
    }
  }, [activeIndex]);

  const handleUserScroll = () => {
    userScrollingUntilRef.current = Date.now() + 4000;
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-500">
        正在加载歌词...
      </div>
    );
  }

  if (!lyric || lyric.instrumental || lyric.lines.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-zinc-500">
        <Music2 className="h-8 w-8 opacity-45" />
        <p className="text-sm">纯音乐或暂无歌词，请静心欣赏</p>
      </div>
    );
  }

  return (
    <div className="relative flex h-full flex-col">
      <div
        ref={containerRef}
        onWheel={handleUserScroll}
        onTouchMove={handleUserScroll}
        className="lyric-fade-mask relative flex-1 space-y-4 overflow-y-auto px-4 py-36 text-center"
      >
        {lyric.lines.map((line, idx) => {
          const isActive = idx === activeIndex;
          return (
            <button
              key={`${line.time_secs}-${idx}`}
              ref={(el) => {
                lineRefs.current[idx] = el;
              }}
              type="button"
              onClick={() => void api.seek(line.time_secs)}
              className={`block w-full rounded-2xl px-4 py-2 text-center transition-all duration-300 hover:bg-white/40 ${
                isActive
                  ? "scale-[1.03] text-[#18181B]"
                  : "text-zinc-600/65 hover:text-zinc-800"
              }`}
            >
              <div
                className={`leading-relaxed ${
                  isActive ? "text-[22px] font-bold" : "text-base font-medium"
                }`}
              >
                {line.text}
              </div>
              {showRomaji && line.romaji && (
                <div className="mt-1 text-xs text-zinc-500">{line.romaji}</div>
              )}
              {showTranslation && line.translation && (
                <div
                  className={`mt-1 text-sm ${
                    isActive ? "text-zinc-700" : "text-zinc-500/80"
                  }`}
                >
                  {line.translation}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {(lyric.has_translation || lyric.has_romaji) && (
        <div className="absolute right-4 bottom-4 flex items-center gap-1.5">
          {lyric.has_translation && (
            <button
              type="button"
              onClick={() => setShowTranslation((v) => !v)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition active:scale-95 ${
                showTranslation
                  ? "bg-[#18181B] text-white shadow-sm"
                  : "liquid-glass-pill text-zinc-700 hover:text-[#18181B]"
              }`}
            >
              译
            </button>
          )}
          {lyric.has_romaji && (
            <button
              type="button"
              onClick={() => setShowRomaji((v) => !v)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition active:scale-95 ${
                showRomaji
                  ? "bg-[#18181B] text-white shadow-sm"
                  : "liquid-glass-pill text-zinc-700 hover:text-[#18181B]"
              }`}
            >
              音
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function NowPlayingView() {
  const detailOpen = usePlayerStore((s) => s.detailOpen);
  const setDetailOpen = usePlayerStore((s) => s.setDetailOpen);
  const snapshot = usePlayerStore((s) => s.snapshot);
  const likedIds = useLibraryStore((s) => s.likedIds);
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const openCollectModal = useLibraryStore((s) => s.openCollectModal);
  const search = useLibraryStore((s) => s.search);
  const openArtist = useLibraryStore((s) => s.openArtist);
  const openAlbum = useLibraryStore((s) => s.openAlbum);

  const [rightTab, setRightTab] = useState<"lyric" | "comment">("lyric");
  const [palette, setPalette] = useState<LuminousPalette>({
    primaryTint: "rgba(253, 226, 232, 0.78)",
    secondaryTint: "rgba(219, 234, 254, 0.72)",
    accentHalo: "rgba(255, 241, 242, 0.85)",
  });

  const track = snapshot.current_track;
  const isPlaying = snapshot.status === "playing";
  const aq = snapshot.actual_quality;
  const isLiked = track ? likedIds.has(track.id) : false;

  useEffect(() => {
    if (!track?.cover_url) return;
    let active = true;
    void extractLuminousPalette(track.cover_url).then((p) => {
      if (active) setPalette(p);
    });
    return () => {
      active = false;
    };
  }, [track?.cover_url]);

  if (!detailOpen || !track) return null;

  const cycleMode = () => {
    const order: PlayMode[] = ["sequence", "repeat_one", "shuffle"];
    const next = order[(order.indexOf(snapshot.play_mode) + 1) % order.length];
    void api.setPlayMode(next);
  };

  const handleArtistClick = (artist: string, idx: number) => {
    setDetailOpen(false);
    const artistId = track?.artist_ids?.[idx];
    if (artistId && artistId > 0) {
      void openArtist(artistId);
    } else {
      void search(artist, "artist");
    }
  };

  const handleAlbumClick = () => {
    if (!track?.album) return;
    setDetailOpen(false);
    if (track.album_id && track.album_id > 0) {
      void openAlbum(track.album_id);
    } else {
      void search(track.album, "album");
    }
  };

  const qualityLabel = aq
    ? `${getQualityMeta(aq.level).label} · ${aq.format.toUpperCase()}${
        aq.bitrate_kbps > 0 ? ` · ${aq.bitrate_kbps} kbps` : ""
      }${aq.sample_rate_hz ? ` · ${(aq.sample_rate_hz / 1000).toFixed(1)}kHz` : ""}`
    : null;

  return (
    <div className="animate-sheet-up fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#F5F7FC] text-[#18181B]">
      {/* 专辑封面大半径高饱和柔化底图 + 浅白柔光蒙版 */}
      {track.cover_url && (
        <CoverImage
          src={track.cover_url}
          size={64}
          alt=""
          ariaHidden
          className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-45 blur-[64px] saturate-[1.7] brightness-[1.08]"
        />
      )}
      <div className="pointer-events-none absolute inset-0 bg-white/36" />

      <div
        style={{ backgroundColor: palette.primaryTint }}
        className="animate-orb-a pointer-events-none absolute -top-28 -left-24 h-[480px] w-[480px] rounded-full opacity-50 blur-3xl"
      />
      <div
        style={{ backgroundColor: palette.secondaryTint }}
        className="animate-orb-b pointer-events-none absolute -right-24 -bottom-24 h-[520px] w-[520px] rounded-full opacity-50 blur-3xl"
      />

      {/* 固定顶部栏 */}
      <div className="relative z-30 flex h-16 shrink-0 items-center justify-between px-7">
        <button
          type="button"
          onClick={() => setDetailOpen(false)}
          className="liquid-glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-[#18181B] transition hover:bg-white/75 active:scale-95"
        >
          <ChevronDown className="h-4 w-4" />
          收起
        </button>

        <QualityMenu
          value={snapshot.preferred_quality}
          onChange={(level) => void api.setQuality(level)}
          placement="down"
          glass
        />
      </div>

      {/* 主体左右分栏 */}
      <div className="relative z-10 mx-auto flex min-h-0 w-full max-w-6xl flex-1 items-center gap-12 px-10 pb-8">
        {/* 左半区：黑胶唱片机 + 信息 + 播控 */}
        <div className="flex w-[390px] shrink-0 flex-col items-center">
          <VinylTurntable
            trackId={track.id}
            coverUrl={track.cover_url}
            trackName={track.name}
            isPlaying={isPlaying}
            onTogglePlay={() => void api.togglePause()}
          />

          <div className="mb-3.5 w-full text-center">
            <div className="flex items-center justify-center gap-2">
              <h1 className="truncate text-xl font-bold tracking-tight text-[#18181B]">
                {track.name}
              </h1>
              <button
                type="button"
                onClick={() => void toggleLike(track.id)}
                title={isLiked ? "取消喜欢" : "喜欢"}
                className={`shrink-0 rounded-full p-1 transition active:scale-90 ${
                  isLiked
                    ? "text-[#F43F5E] hover:bg-white/60"
                    : "text-zinc-500 hover:text-[#F43F5E]"
                }`}
              >
                <Heart className={`h-4 w-4 ${isLiked ? "fill-current" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => openCollectModal([track])}
                title="收藏到歌单"
                className="shrink-0 rounded-full p-1 text-zinc-500 transition hover:bg-white/60 hover:text-[#2563EB] active:scale-90"
              >
                <FolderPlus className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-1 text-xs text-zinc-600">
              {track.artists.map((artist, i) => (
                <span key={`${artist}-${i}`} className="inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => handleArtistClick(artist, i)}
                    className="hover:text-[#2563EB] hover:underline"
                  >
                    {artist}
                  </button>
                  {i < track.artists.length - 1 && <span className="mx-1">/</span>}
                </span>
              ))}
              {track.album && (
                <>
                  <span className="mx-1">·</span>
                  <button
                    type="button"
                    onClick={handleAlbumClick}
                    className="max-w-[160px] truncate hover:text-[#2563EB] hover:underline"
                  >
                    {track.album}
                  </button>
                </>
              )}
            </div>
          </div>

          <DetailProgressSlider
            qualityLevel={aq?.level ?? null}
            qualityLabel={qualityLabel}
            isTrial={Boolean(aq?.is_trial)}
          />

          <div className="mt-5 flex w-full items-center justify-between px-2">
            <button
              type="button"
              onClick={cycleMode}
              title="切换播放模式"
              className="text-zinc-600 transition hover:text-[#18181B] active:scale-90"
            >
              {snapshot.play_mode === "repeat_one" ? (
                <Repeat1 className="h-4 w-4 text-[#2563EB]" />
              ) : snapshot.play_mode === "shuffle" ? (
                <Shuffle className="h-4 w-4 text-[#2563EB]" />
              ) : (
                <Repeat className="h-4 w-4" />
              )}
            </button>

            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={() => void api.prev()}
                className="text-[#18181B] transition hover:text-[#2563EB] active:scale-90"
              >
                <SkipBack className="h-5 w-5 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => void api.togglePause()}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-[#18181B] text-white shadow-lg shadow-zinc-900/20 transition hover:bg-zinc-800 active:scale-95"
              >
                {isPlaying ? (
                  <Pause className="h-5 w-5 fill-current" />
                ) : (
                  <Play className="h-5 w-5 translate-x-0.5 fill-current" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void api.next()}
                className="text-[#18181B] transition hover:text-[#2563EB] active:scale-90"
              >
                <SkipForward className="h-5 w-5 fill-current" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <Volume2 className="h-4 w-4 text-zinc-600" />
              <CapsuleSlider
                value={snapshot.volume}
                max={100}
                onChange={(val) => void api.setVolume(Math.round(val))}
                variant="volume"
                accent="ink"
                className="w-16"
              />
            </div>
          </div>
        </div>

        {/* 右半区：歌词 / 评论切换 */}
        <div className="flex h-[74vh] min-w-0 flex-1 flex-col">
          <div className="mb-3 flex shrink-0 justify-center">
            <div className="liquid-glass-pill inline-flex items-center gap-1 rounded-full p-1">
              <button
                type="button"
                onClick={() => setRightTab("lyric")}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1 text-xs font-semibold transition ${
                  rightTab === "lyric"
                    ? "bg-[#18181B] text-white shadow-xs"
                    : "text-zinc-600 hover:text-[#18181B]"
                }`}
              >
                <Music2 className="h-3.5 w-3.5" />
                歌词
              </button>
              <button
                type="button"
                onClick={() => setRightTab("comment")}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1 text-xs font-semibold transition ${
                  rightTab === "comment"
                    ? "bg-[#18181B] text-white shadow-xs"
                    : "text-zinc-600 hover:text-[#18181B]"
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                评论
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-hidden rounded-[24px]">
            {rightTab === "lyric" ? (
              <LyricPane songId={track.id} />
            ) : (
              <CommentPanel songId={track.id} variant="nowPlaying" />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
