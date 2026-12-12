import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  Disc3,
  Image as ImageIcon,
  Music2,
  SlidersHorizontal,
  Trash2,
  Volume1,
  Volume2,
  X,
} from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import { usePlayerStore } from "../stores/usePlayerStore";
import type { PlayMode, QualityLevel } from "../types";
import {
  DEFAULT_IMMERSIVE_THEME,
  extractImmersiveTheme,
  getCachedImmersiveTheme,
  type ImmersiveTheme,
} from "../utils/color";
import { coverThumb } from "../utils/image";
import { getCachedCoverUrl, prefetchCovers } from "../utils/imageCache";
import { getQualityMeta } from "../utils/qualityStyle";
import { CommentPanel } from "./CommentPanel";
import { CoverImage } from "./CoverImage";
import { EqualizerBars } from "./EqualizerBars";
import { FluidBackdrop, type BackdropMode } from "./FluidBackdrop";
import { ImmersiveLyricView } from "./ImmersiveLyricView";
import { ImmersiveSlider } from "./ImmersiveSlider";
import {
  NcmCollectIcon,
  NcmCommentIcon,
  NcmHeartIcon,
  NcmLoopIcon,
  NcmLoopOneIcon,
  NcmNextIcon,
  NcmPauseIcon,
  NcmPlayIcon,
  NcmPrevIcon,
  NcmQueueIcon,
  NcmShuffleIcon,
} from "./NeteaseIcons";
import { QualityMenu } from "./QualityMenu";
import { SpectrumProgressBar } from "./SpectrumProgressBar";
import { VinylTurntable } from "./VinylTurntable";

type ArtworkStyle = "cover" | "vinyl";
type RightPanelMode = "lyric" | "comment" | "queue" | "none";

interface NowPlayingPrefs {
  artworkStyle: ArtworkStyle;
  backdropMode: BackdropMode;
  rightPanel: RightPanelMode;
  lyricBlur: boolean;
  wordMotion: boolean;
  showSpectrum: boolean;
  showTranslation: boolean;
  showRomaji: boolean;
}

const PREFS_STORAGE_KEY = "cloudlite:nowplaying-prefs:v1";

const DEFAULT_PREFS: NowPlayingPrefs = {
  artworkStyle: "cover",
  backdropMode: "fluid",
  rightPanel: "lyric",
  lyricBlur: true,
  wordMotion: true,
  showSpectrum: true,
  showTranslation: true,
  showRomaji: false,
};

function loadPrefs(): NowPlayingPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<NowPlayingPrefs>;
    return {
      artworkStyle: parsed.artworkStyle === "vinyl" ? "vinyl" : "cover",
      backdropMode:
        parsed.backdropMode === "fluid-static" || parsed.backdropMode === "blur"
          ? parsed.backdropMode
          : "fluid",
      rightPanel:
        parsed.rightPanel === "comment" ||
        parsed.rightPanel === "queue" ||
        parsed.rightPanel === "none"
          ? parsed.rightPanel
          : "lyric",
      lyricBlur: typeof parsed.lyricBlur === "boolean" ? parsed.lyricBlur : true,
      wordMotion: typeof parsed.wordMotion === "boolean" ? parsed.wordMotion : true,
      showSpectrum: typeof parsed.showSpectrum === "boolean" ? parsed.showSpectrum : true,
      showTranslation:
        typeof parsed.showTranslation === "boolean" ? parsed.showTranslation : true,
      showRomaji: typeof parsed.showRomaji === "boolean" ? parsed.showRomaji : false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function formatTimePadded(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "00:00";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

function ImmersiveTimeline({
  trackId,
  isPlaying,
  active,
  showSpectrum,
  qualityLevel,
  qualityLabel,
  isTrial,
}: {
  trackId: number;
  isPlaying: boolean;
  active: boolean;
  showSpectrum: boolean;
  qualityLevel: QualityLevel | null;
  qualityLabel: string | null;
  isTrial: boolean;
}) {
  const progress = usePlayerStore((s) => s.progress);
  const [scrubSecs, setScrubSecs] = useState<number | null>(null);
  const maxSecs = Math.max(progress.duration_secs, 1);
  const activeSecs = scrubSecs ?? progress.position_secs;
  const dotClass = qualityLevel ? getQualityMeta(qualityLevel).dotClass : "bg-white/60";

  return (
    <div className="w-full space-y-0.5">
      {showSpectrum ? (
        <SpectrumProgressBar
          trackId={trackId}
          value={progress.position_secs}
          max={maxSecs}
          isPlaying={isPlaying}
          active={active}
          onPreview={setScrubSecs}
          onCommit={(val) => void api.seek(val)}
        />
      ) : (
        <ImmersiveSlider
          value={progress.position_secs}
          max={maxSecs}
          onChange={() => {}}
          onPreview={setScrubSecs}
          onCommit={(val) => void api.seek(val)}
          ariaLabel="播放进度"
          size="progress"
        />
      )}
      <div
        className="grid grid-cols-[minmax(44px,1fr)_auto_minmax(44px,1fr)] items-center gap-2 text-[11px]"
        style={{ color: "var(--np-muted)" }}
      >
        <span className="font-mono-num justify-self-start opacity-85">
          {formatTimePadded(activeSecs)}
        </span>

        {qualityLabel ? (
          <span
            className="font-mono-num inline-flex max-w-[220px] items-center gap-1.5 truncate text-[10px] font-medium opacity-80"
            style={{ color: "var(--np-muted)" }}
          >
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
            <span className="truncate">{qualityLabel}</span>
            {isTrial && (
              <span className="rounded bg-amber-400/20 px-1 text-amber-200">试听</span>
            )}
          </span>
        ) : (
          <span />
        )}

        <span className="font-mono-num justify-self-end opacity-85">
          {formatTimePadded(progress.duration_secs)}
        </span>
      </div>
    </div>
  );
}

const IMMERSIVE_QUEUE_ROW_HEIGHT = 64;
const IMMERSIVE_QUEUE_OVERSCAN = 5;

function ImmersiveQueuePanel() {
  const queue = usePlayerStore((s) => s.snapshot.queue);
  const currentIndex = usePlayerStore((s) => s.snapshot.current_index);
  const isPlaying = usePlayerStore((s) => s.snapshot.status === "playing");
  const scrollRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setViewportHeight(el.clientHeight || 520);
    update();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleScroll = () => {
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      if (scrollRef.current) {
        setScrollTop(scrollRef.current.scrollTop);
      }
    });
  };

  const totalHeight = queue.length * IMMERSIVE_QUEUE_ROW_HEIGHT;
  const startIdx = Math.max(
    0,
    Math.floor(scrollTop / IMMERSIVE_QUEUE_ROW_HEIGHT) - IMMERSIVE_QUEUE_OVERSCAN
  );
  const endIdx = Math.min(
    queue.length,
    Math.ceil((scrollTop + viewportHeight) / IMMERSIVE_QUEUE_ROW_HEIGHT) +
      IMMERSIVE_QUEUE_OVERSCAN
  );
  const visibleSlice = queue.slice(startIdx, endIdx);

  return (
    <div className="flex h-full min-h-0 flex-col px-2">
      <div className="mb-3 flex shrink-0 items-center justify-between px-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight" style={{ color: "var(--np-fg)" }}>
            播放队列
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--np-muted)" }}>
            共 {queue.length} 首歌曲 · 点击即可切换播放
          </p>
        </div>
        {queue.length > 0 && (
          <button
            type="button"
            onClick={() => void api.clearQueue()}
            className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium opacity-75 transition hover:opacity-100 active:scale-95"
            style={{ color: "var(--np-fg)" }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            清空
          </button>
        )}
      </div>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="np-lyric-mask min-h-0 flex-1 overflow-y-auto px-1 pb-12"
      >
        {queue.length === 0 ? (
          <div
            className="flex h-full flex-col items-center justify-center gap-2 text-sm"
            style={{ color: "var(--np-muted)" }}
          >
            <NcmQueueIcon className="h-8 w-8 opacity-45" />
            <span>播放队列为空</span>
          </div>
        ) : (
          <div className="relative w-full" style={{ height: `${totalHeight}px` }}>
            {visibleSlice.map((item, offset) => {
              const idx = startIdx + offset;
              const active = idx === currentIndex;
              return (
                <div
                  key={`${item.id}-${idx}`}
                  onClick={() => void api.playPlaylist(queue, idx)}
                  style={{
                    position: "absolute",
                    top: `${idx * IMMERSIVE_QUEUE_ROW_HEIGHT}px`,
                    left: 0,
                    right: 0,
                    height: `${IMMERSIVE_QUEUE_ROW_HEIGHT - 4}px`,
                    ...(active
                      ? {
                          backgroundColor: "var(--np-hover)",
                          borderColor: "var(--np-border)",
                        }
                      : {}),
                  }}
                  className={`group flex cursor-pointer items-center gap-3 rounded-2xl border border-transparent px-3 transition ${
                    active ? "" : "hover:bg-white/[0.08]"
                  }`}
                >
                  <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-white/10">
                    <CoverImage
                      src={item.cover_url}
                      size={96}
                      alt={item.name}
                      className="h-full w-full object-cover"
                      placeholderClassName="h-full w-full"
                    />
                    {active && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                        <EqualizerBars playing={isPlaying} />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div
                      className="truncate text-sm font-semibold"
                      style={{ color: "var(--np-fg)", opacity: active ? 1 : 0.9 }}
                    >
                      {item.name}
                    </div>
                    <div
                      className="mt-0.5 truncate text-xs"
                      style={{ color: "var(--np-muted)" }}
                    >
                      {item.artists.join(" / ")}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void api.removeQueueItem(idx);
                    }}
                    title="从队列移除"
                    className="p-1.5 opacity-0 transition hover:opacity-100 group-hover:opacity-75"
                    style={{ color: "var(--np-muted)" }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function ImmersiveVolumeControl() {
  const volume = usePlayerStore((s) => s.snapshot.volume);
  const [volumeAdjusting, setVolumeAdjusting] = useState(false);
  const lastVolRef = useRef(volume);
  lastVolRef.current = volume;

  const handleVolumeChange = useCallback((val: number) => {
    const rounded = Math.max(0, Math.min(100, Math.round(val)));
    if (rounded === lastVolRef.current) return;
    lastVolRef.current = rounded;
    void api.setVolume(rounded);
  }, []);

  return (
    <div className="flex items-center gap-3 pt-0.5">
      <Volume1
        className="h-4 w-4 shrink-0"
        strokeWidth={1.75}
        style={{
          color: volumeAdjusting ? "var(--np-fg)" : "var(--np-muted)",
          transform: volumeAdjusting ? "scale(1.22)" : "scale(1)",
          transition: volumeAdjusting
            ? "transform 220ms cubic-bezier(0.32, 0.41, 0.52, 0.94), color 220ms ease"
            : "transform 420ms cubic-bezier(0.34, 1.56, 0.64, 1), color 300ms ease",
        }}
      />
      <ImmersiveSlider
        value={volume}
        max={100}
        onChange={handleVolumeChange}
        onAdjustingChange={setVolumeAdjusting}
        ariaLabel="音量"
        size="volume"
        className="flex-1"
      />
      <Volume2
        className="h-4 w-4 shrink-0"
        strokeWidth={1.75}
        style={{
          color: volumeAdjusting ? "var(--np-fg)" : "var(--np-muted)",
          transform: volumeAdjusting ? "scale(1.22)" : "scale(1)",
          transition: volumeAdjusting
            ? "transform 220ms cubic-bezier(0.32, 0.41, 0.52, 0.94), color 220ms ease"
            : "transform 420ms cubic-bezier(0.34, 1.56, 0.64, 1), color 300ms ease",
        }}
      />
    </div>
  );
}

export function NowPlayingView() {
  const detailOpen = usePlayerStore((s) => s.detailOpen);
  const setDetailOpen = usePlayerStore((s) => s.setDetailOpen);
  const currentTrack = usePlayerStore((s) => s.snapshot.current_track);
  const status = usePlayerStore((s) => s.snapshot.status);
  const actualQuality = usePlayerStore((s) => s.snapshot.actual_quality);
  const preferredQuality = usePlayerStore((s) => s.snapshot.preferred_quality);
  const playMode = usePlayerStore((s) => s.snapshot.play_mode);
  const isLiked = useLibraryStore((s) =>
    currentTrack ? s.likedIds.has(currentTrack.id) : false
  );
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const openCollectModal = useLibraryStore((s) => s.openCollectModal);
  const search = useLibraryStore((s) => s.search);
  const openArtist = useLibraryStore((s) => s.openArtist);
  const openAlbum = useLibraryStore((s) => s.openAlbum);

  const [prefs, setPrefs] = useState<NowPlayingPrefs>(loadPrefs);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lyricMeta, setLyricMeta] = useState({
    hasTranslation: false,
    hasRomaji: false,
    hasWordTiming: false,
  });

  // 渲染生命周期管理，支持完整丝滑退场与共享封面飞行
  const [rendered, setRendered] = useState(detailOpen);
  const [isClosing, setIsClosing] = useState(false);

  const pageRef = useRef<HTMLDivElement>(null);
  const backdropWrapRef = useRef<HTMLDivElement>(null);
  const topBarRef = useRef<HTMLDivElement>(null);
  const leftMetaRef = useRef<HTMLDivElement>(null);
  const rightPaneRef = useRef<HTMLDivElement>(null);
  const bottomToolbarRef = useRef<HTMLDivElement>(null);
  const coverTargetRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);

  const activeAnimsRef = useRef<Animation[]>([]);
  const flightNodeRef = useRef<HTMLDivElement | null>(null);
  const hiddenElsRef = useRef<HTMLElement[]>([]);
  const lastTrackRef = useRef(currentTrack);
  const prevRenderedTrackIdRef = useRef<number | null>(null);

  if (currentTrack) {
    lastTrackRef.current = currentTrack;
  }
  const track = currentTrack ?? lastTrackRef.current;

  // 清空队列导致当前无曲目时自动关闭沉浸播放页，避免展示残留歌曲
  useEffect(() => {
    if (detailOpen && !currentTrack) {
      setDetailOpen(false);
    }
  }, [detailOpen, currentTrack, setDetailOpen]);

  const [theme, setTheme] = useState<ImmersiveTheme>(() =>
    track?.cover_url
      ? getCachedImmersiveTheme(track.cover_url) ?? DEFAULT_IMMERSIVE_THEME
      : DEFAULT_IMMERSIVE_THEME
  );

  const updatePref = useCallback(
    <K extends keyof NowPlayingPrefs>(key: K, value: NowPlayingPrefs[K]) => {
      setPrefs((prev) => {
        const next = { ...prev, [key]: value };
        try {
          localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
    },
    []
  );

  // 切歌时统一预热 540px 高清封面并提取深色自适应配色与 5 色流体色板（去重单次请求）
  useEffect(() => {
    const coverUrl = track?.cover_url;
    if (!coverUrl) return;
    let active = true;
    prefetchCovers([coverUrl], 540);
    const cached = getCachedImmersiveTheme(coverUrl);
    if (cached) {
      setTheme(cached);
      return;
    }
    void extractImmersiveTheme(coverUrl).then((next) => {
      if (active) setTheme(next);
    });
    return () => {
      active = false;
    };
  }, [track?.cover_url]);

  // 点击外部关闭设置浮层
  useEffect(() => {
    if (!settingsOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    window.addEventListener("mousedown", onMouseDown);
    return () => window.removeEventListener("mousedown", onMouseDown);
  }, [settingsOpen]);

  // Esc 快捷键：先关设置浮层，再平滑收起播放页
  useEffect(() => {
    if (!rendered || isClosing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const target = e.target as HTMLElement | null;
      if (target?.tagName === "TEXTAREA" || target?.tagName === "INPUT") {
        target.blur();
        return;
      }
      e.preventDefault();
      if (settingsOpen) {
        setSettingsOpen(false);
      } else {
        setDetailOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [rendered, isClosing, settingsOpen, setDetailOpen]);

  const cleanupTransition = useCallback(() => {
    for (const anim of activeAnimsRef.current) {
      try {
        anim.cancel();
      } catch {
        // ignore
      }
    }
    activeAnimsRef.current = [];
    if (flightNodeRef.current) {
      flightNodeRef.current.remove();
      flightNodeRef.current = null;
    }
    for (const el of hiddenElsRef.current) {
      el.style.visibility = "";
    }
    hiddenElsRef.current = [];
  }, []);

  const resolveDecodedCoverSrc = useCallback(
    (
      primaryContainer: HTMLElement | null,
      fallbackContainer: HTMLElement | null,
      rawUrl: string
    ): string => {
      const readLoadedImg = (el: HTMLElement | null): string | null => {
        const img = el?.querySelector<HTMLImageElement>("img");
        if (img && img.complete && img.naturalWidth > 0) {
          return img.currentSrc || img.src || null;
        }
        return null;
      };
      return (
        readLoadedImg(primaryContainer) ||
        getCachedCoverUrl(rawUrl, 540) ||
        readLoadedImg(fallbackContainer) ||
        getCachedCoverUrl(rawUrl, 128) ||
        coverThumb(rawUrl, 128)
      );
    },
    []
  );

  // 共享封面飞行（FLIP）：始终以大封面尺寸建层并向下缩放，保证锐度与圆角平滑过渡
  const spawnCoverFlight = useCallback(
    (
      largeRect: DOMRect,
      smallRect: DOMRect,
      largeRadius: string,
      direction: "open" | "close",
      duration: number,
      easing: string,
      coverSrc: string,
      elementsToHide: Array<HTMLElement | null>
    ): Animation | null => {
      if (largeRect.width <= 0 || smallRect.width <= 0 || !coverSrc) return null;

      for (const el of elementsToHide) {
        if (el) {
          el.style.visibility = "hidden";
          hiddenElsRef.current.push(el);
        }
      }

      const node = document.createElement("div");
      Object.assign(node.style, {
        position: "fixed",
        left: `${largeRect.left}px`,
        top: `${largeRect.top}px`,
        width: `${largeRect.width}px`,
        height: `${largeRect.height}px`,
        zIndex: "75",
        overflow: "hidden",
        pointerEvents: "none",
        transformOrigin: "top left",
        backgroundImage: `url(${JSON.stringify(coverSrc)})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
        boxShadow: "0 24px 56px rgba(0, 0, 0, 0.42)",
        willChange: "transform, border-radius",
      });

      const img = document.createElement("img");
      img.src = coverSrc;
      img.alt = "";
      img.decoding = "sync";
      img.referrerPolicy = "no-referrer";
      Object.assign(img.style, {
        width: "100%",
        height: "100%",
        objectFit: "cover",
        display: "block",
      });
      node.appendChild(img);
      document.body.appendChild(node);
      flightNodeRef.current = node;

      const dx = smallRect.left - largeRect.left;
      const dy = smallRect.top - largeRect.top;
      const sx = smallRect.width / largeRect.width;
      const sy = smallRect.height / largeRect.height;
      const circleRadius = `${(largeRect.width / 2).toFixed(1)}px`;

      const smallFrame = {
        transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`,
        borderRadius: circleRadius,
      };
      const largeFrame = {
        transform: "translate3d(0, 0, 0) scale(1, 1)",
        borderRadius: largeRadius,
      };

      const anim = node.animate(
        direction === "open" ? [smallFrame, largeFrame] : [largeFrame, smallFrame],
        {
          duration,
          easing,
          fill: "both",
        }
      );
      activeAnimsRef.current.push(anim);
      return anim;
    },
    []
  );

  useEffect(() => {
    if (detailOpen && track) {
      setRendered(true);
      setIsClosing(false);
    } else if (!detailOpen && rendered) {
      setSettingsOpen(false);
      setIsClosing(true);
    }
  }, [detailOpen, track, rendered]);

  useEffect(() => {
    if (rendered && !isClosing && track) {
      prevRenderedTrackIdRef.current = track.id;
    }
  }, [rendered, isClosing, track?.id]);

  // 入场动画
  useLayoutEffect(() => {
    if (!rendered || isClosing || !track) return;
    cleanupTransition();
    prevRenderedTrackIdRef.current = track.id;

    const pageEl = pageRef.current;
    if (!pageEl) return;

    // 恢复可能被上一次中途打断的关闭流程锁定的行内样式
    pageEl.style.opacity = "";
    pageEl.style.visibility = "";
    pageEl.style.pointerEvents = "";

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      const a = pageEl.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 180,
        easing: "ease-out",
      });
      activeAnimsRef.current.push(a);
      return;
    }

    const ease = "cubic-bezier(0.22, 1, 0.36, 1)";
    const sourceEl = document.querySelector<HTMLElement>('[data-player-bar-cover="true"]');
    const targetEl = coverTargetRef.current;

    if (backdropWrapRef.current) {
      activeAnimsRef.current.push(
        backdropWrapRef.current.animate(
          [
            { opacity: 0, transform: "scale(1.04)" },
            { opacity: 1, transform: "scale(1)" },
          ],
          { duration: 360, easing: ease, fill: "both" }
        )
      );
    }

    if (topBarRef.current) {
      activeAnimsRef.current.push(
        topBarRef.current.animate(
          [
            { opacity: 0, transform: "translate3d(0, -10px, 0)" },
            { opacity: 1, transform: "translate3d(0, 0, 0)" },
          ],
          { duration: 340, delay: 70, easing: ease, fill: "both" }
        )
      );
    }

    if (leftMetaRef.current) {
      activeAnimsRef.current.push(
        leftMetaRef.current.animate(
          [
            { opacity: 0, transform: "translate3d(0, 18px, 0)" },
            { opacity: 1, transform: "translate3d(0, 0, 0)" },
          ],
          { duration: 400, delay: 80, easing: ease, fill: "both" }
        )
      );
    }

    if (rightPaneRef.current) {
      activeAnimsRef.current.push(
        rightPaneRef.current.animate(
          [
            { opacity: 0, transform: "translate3d(0, 24px, 0)" },
            { opacity: 1, transform: "translate3d(0, 0, 0)" },
          ],
          { duration: 440, delay: 110, easing: ease, fill: "both" }
        )
      );
    }

    if (bottomToolbarRef.current) {
      activeAnimsRef.current.push(
        bottomToolbarRef.current.animate(
          [
            { opacity: 0, transform: "translate3d(0, 10px, 0)" },
            { opacity: 1, transform: "translate3d(0, 0, 0)" },
          ],
          { duration: 360, delay: 140, easing: ease, fill: "both" }
        )
      );
    }

    let flightAnim: Animation | null = null;
    if (sourceEl && targetEl && track.cover_url) {
      const smallRect = sourceEl.getBoundingClientRect();
      const largeRect = targetEl.getBoundingClientRect();
      const largeRadius =
        prefs.artworkStyle === "vinyl"
          ? `${(largeRect.width / 2).toFixed(1)}px`
          : "22px";
      const decodedSrc = resolveDecodedCoverSrc(targetEl, sourceEl, track.cover_url);
      flightAnim = spawnCoverFlight(
        largeRect,
        smallRect,
        largeRadius,
        "open",
        440,
        ease,
        decodedSrc,
        [sourceEl, targetEl]
      );
    }

    let aborted = false;
    const donePromise = flightAnim?.finished ?? Promise.resolve();
    void donePromise.then(
      () => {
        if (aborted) return;
        for (const el of hiddenElsRef.current) {
          el.style.visibility = "";
        }
        hiddenElsRef.current = [];
        if (flightNodeRef.current) {
          flightNodeRef.current.remove();
          flightNodeRef.current = null;
        }
      },
      () => {}
    );
    return () => {
      aborted = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rendered, isClosing]);

  // 退场动画：封面飞回底栏，整页柔和下沉淡出，结束瞬间同步锁死隐藏根除闪屏
  useLayoutEffect(() => {
    if (!rendered || !isClosing) return;
    cleanupTransition();

    const pageEl = pageRef.current;
    if (!pageEl) {
      setRendered(false);
      setIsClosing(false);
      return;
    }

    let aborted = false;
    const finishExitCleanly = () => {
      if (aborted) return;
      // 关键：在取消任何 WAAPI 动画与等待 React 卸载之前，同步锁死页面不可见，彻底消除退出末帧闪回 opacity: 1
      pageEl.style.opacity = "0";
      pageEl.style.visibility = "hidden";
      pageEl.style.pointerEvents = "none";

      // 先恢复底栏封面可见（此时仍在飞行节点正下方），再移除飞行节点，实现 0 帧无缝交接
      for (const el of hiddenElsRef.current) {
        if (el !== coverTargetRef.current) {
          el.style.visibility = "";
        }
      }
      if (flightNodeRef.current) {
        flightNodeRef.current.remove();
        flightNodeRef.current = null;
      }
      hiddenElsRef.current = [];

      for (const anim of activeAnimsRef.current) {
        try {
          anim.cancel();
        } catch {
          // ignore
        }
      }
      activeAnimsRef.current = [];
      setRendered(false);
      setIsClosing(false);
    };

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      const a = pageEl.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 160,
        easing: "ease-in",
        fill: "both",
      });
      activeAnimsRef.current.push(a);
      void a.finished.then(finishExitCleanly, () => {});
      return () => {
        aborted = true;
      };
    }

    const duration = 340;
    const ease = "cubic-bezier(0.32, 0.72, 0, 1)";
    const sourceEl = document.querySelector<HTMLElement>('[data-player-bar-cover="true"]');
    const targetEl = coverTargetRef.current;

    let flightAnim: Animation | null = null;
    if (sourceEl && targetEl && track?.cover_url) {
      const largeRect = targetEl.getBoundingClientRect();
      const smallRect = sourceEl.getBoundingClientRect();
      const largeRadius =
        prefs.artworkStyle === "vinyl"
          ? `${(largeRect.width / 2).toFixed(1)}px`
          : "22px";
      const decodedSrc = resolveDecodedCoverSrc(targetEl, sourceEl, track.cover_url);
      flightAnim = spawnCoverFlight(
        largeRect,
        smallRect,
        largeRadius,
        "close",
        duration,
        ease,
        decodedSrc,
        [targetEl, sourceEl]
      );
    }

    const sinkAnim = pageEl.animate(
      [
        { opacity: 1, transform: "translate3d(0, 0, 0)" },
        { opacity: 0, transform: "translate3d(0, 26px, 0)" },
      ],
      { duration, easing: ease, fill: "both" }
    );
    activeAnimsRef.current.push(sinkAnim);

    void Promise.all([
      sinkAnim.finished.catch(() => {}),
      flightAnim ? flightAnim.finished.catch(() => {}) : Promise.resolve(),
    ]).then(finishExitCleanly);

    return () => {
      aborted = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClosing]);

  useEffect(() => cleanupTransition, [cleanupTransition]);

  const isPlaying = status === "playing";

  // 仅当沉浸式全屏播放页打开、正在播放、用户开启音波开关且窗口可见时启用后端实时 FFT 频谱，暂停/离开/隐藏时自动关闭实现零额外开销
  useEffect(() => {
    const syncSpectrum = () => {
      const visible = document.visibilityState !== "hidden";
      const shouldEnable =
        rendered && !isClosing && isPlaying && prefs.showSpectrum && visible;
      void api.setSpectrumEnabled(shouldEnable);
    };
    syncSpectrum();
    document.addEventListener("visibilitychange", syncSpectrum);
    return () => {
      document.removeEventListener("visibilitychange", syncSpectrum);
    };
  }, [rendered, isClosing, isPlaying, prefs.showSpectrum]);

  useEffect(() => {
    return () => {
      void api.setSpectrumEnabled(false);
    };
  }, []);

  if (!rendered || !track) return null;

  const aq = actualQuality;
  const pureCover = prefs.rightPanel === "none";

  const cycleMode = () => {
    const order: PlayMode[] = ["sequence", "repeat_one", "shuffle"];
    const next = order[(order.indexOf(playMode) + 1) % order.length];
    void api.setPlayMode(next);
  };

  const handleArtistClick = (artist: string, idx: number) => {
    setDetailOpen(false);
    const artistId = track.artist_ids?.[idx];
    if (artistId && artistId > 0) {
      void openArtist(artistId);
    } else {
      void search(artist, "artist");
    }
  };

  const handleAlbumClick = () => {
    if (!track.album) return;
    setDetailOpen(false);
    if (track.album_id && track.album_id > 0) {
      void openAlbum(track.album_id);
    } else {
      void search(track.album, "album");
    }
  };

  const toggleRightPanel = (panel: Exclude<RightPanelMode, "none">) => {
    updatePref("rightPanel", prefs.rightPanel === panel ? "none" : panel);
  };

  const qualityLabel = aq
    ? `${getQualityMeta(aq.level).label}${
        aq.format ? ` · ${aq.format.toUpperCase()}` : ""
      }${aq.bitrate_kbps > 0 ? ` · ${aq.bitrate_kbps}k` : ""}`
    : null;

  return (
    <div
      ref={pageRef}
      style={theme.cssVars as CSSProperties}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden select-none"
    >
      {/* 动态 5 色流体 / 模糊氛围背景 */}
      <div ref={backdropWrapRef} className="pointer-events-none absolute inset-0">
        <FluidBackdrop
          mode={prefs.backdropMode}
          coverUrl={track.cover_url}
          theme={theme}
          active={rendered && !isClosing}
          isPlaying={isPlaying}
        />
      </div>

      {/* 顶部沉浸栏：居中极简收起把手 + 右上角无框音质与外观设置 */}
      <div
        ref={topBarRef}
        className="relative z-30 flex h-14 shrink-0 items-center justify-between px-6 sm:px-8"
      >
        <div className="min-w-0 flex-1" />

        {/* 居中 Apple Music 风格胶囊收起把手 */}
        <button
          type="button"
          onClick={() => setDetailOpen(false)}
          title="收起播放页 (Esc)"
          aria-label="收起播放页"
          className="group flex h-9 w-20 shrink-0 items-center justify-center transition active:scale-95"
        >
          <span
            className="h-1.5 w-12 rounded-full transition-all duration-200 group-hover:w-14"
            style={{ backgroundColor: "var(--np-grip)" }}
          />
        </button>

        {/* 右上角：无框音质切换 + 无框外观设置图标 */}
        <div className="flex min-w-0 flex-1 items-center justify-end gap-3.5">
          <QualityMenu
            value={preferredQuality}
            onChange={(level) => void api.setQuality(level)}
            placement="down"
            variant="immersive"
          />

          <div ref={settingsRef} className="relative">
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              title="外观与动效设置"
              aria-label="外观与动效设置"
              aria-expanded={settingsOpen}
              style={{
                color: settingsOpen ? "var(--np-fg)" : "var(--np-muted)",
              }}
              className="flex h-8 w-8 items-center justify-center transition hover:opacity-100 active:scale-90"
            >
              <SlidersHorizontal className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>

            {settingsOpen && (
              <div className="np-popover animate-popover-in absolute top-full right-0 z-50 mt-2.5 w-72 rounded-2xl p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span
                    className="text-xs font-bold tracking-wide"
                    style={{ color: "var(--np-fg)" }}
                  >
                    播放页外观
                  </span>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    className="p-1 opacity-75 transition hover:opacity-100"
                    style={{ color: "var(--np-muted)" }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="space-y-3.5 text-xs">
                  <div>
                    <div className="mb-1.5 font-medium" style={{ color: "var(--np-muted)" }}>
                      封面样式
                    </div>
                    <div
                      className="grid grid-cols-2 gap-1 rounded-xl p-1"
                      style={{ backgroundColor: "var(--np-inset)" }}
                    >
                      {(
                        [
                          ["cover", "大圆角封面"],
                          ["vinyl", "黑胶唱片"],
                        ] as const
                      ).map(([val, label]) => {
                        const selected = prefs.artworkStyle === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => updatePref("artworkStyle", val)}
                            style={
                              selected
                                ? {
                                    backgroundColor: "var(--np-selected)",
                                    color: "var(--np-selected-ink)",
                                  }
                                : { color: "var(--np-muted)" }
                            }
                            className="rounded-lg py-1.5 font-semibold transition"
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 font-medium" style={{ color: "var(--np-muted)" }}>
                      动态背景
                    </div>
                    <div
                      className="grid grid-cols-3 gap-1 rounded-xl p-1"
                      style={{ backgroundColor: "var(--np-inset)" }}
                    >
                      {(
                        [
                          ["fluid", "动态流体"],
                          ["fluid-static", "静态流体"],
                          ["blur", "模糊封面"],
                        ] as const
                      ).map(([val, label]) => {
                        const selected = prefs.backdropMode === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => updatePref("backdropMode", val)}
                            style={
                              selected
                                ? {
                                    backgroundColor: "var(--np-selected)",
                                    color: "var(--np-selected-ink)",
                                  }
                                : { color: "var(--np-muted)" }
                            }
                            className="rounded-lg py-1.5 text-[11px] font-semibold transition"
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    className="space-y-2.5 border-t pt-3"
                    style={{ borderColor: "var(--np-border)" }}
                  >
                    <label className="flex cursor-pointer items-center justify-between gap-2">
                      <div>
                        <div className="font-medium" style={{ color: "var(--np-fg)" }}>
                          歌词景深模糊
                        </div>
                        <div className="text-[10px]" style={{ color: "var(--np-muted)" }}>
                          非当前句按距离渐隐虚化
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={prefs.lyricBlur}
                        onClick={() => updatePref("lyricBlur", !prefs.lyricBlur)}
                        style={{
                          backgroundColor: prefs.lyricBlur
                            ? "var(--np-selected)"
                            : "var(--np-track)",
                        }}
                        className="relative h-5 w-9 shrink-0 rounded-full transition-colors"
                      >
                        <span
                          style={{
                            backgroundColor: prefs.lyricBlur
                              ? "var(--np-selected-ink)"
                              : "var(--np-fg)",
                            transform: prefs.lyricBlur ? "translateX(16px)" : "translateX(2px)",
                          }}
                          className="block h-4 w-4 rounded-full shadow transition-transform"
                        />
                      </button>
                    </label>

                    <label className="flex cursor-pointer items-center justify-between gap-2">
                      <div>
                        <div className="font-medium" style={{ color: "var(--np-fg)" }}>
                          逐字扫光动效
                        </div>
                        <div className="text-[10px]" style={{ color: "var(--np-muted)" }}>
                          {lyricMeta.hasWordTiming
                            ? "当前曲目支持官方逐字时间戳"
                            : "当前曲目为逐行歌词，有逐字时自动启用"}
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={prefs.wordMotion}
                        onClick={() => updatePref("wordMotion", !prefs.wordMotion)}
                        style={{
                          backgroundColor: prefs.wordMotion
                            ? "var(--np-selected)"
                            : "var(--np-track)",
                        }}
                        className="relative h-5 w-9 shrink-0 rounded-full transition-colors"
                      >
                        <span
                          style={{
                            backgroundColor: prefs.wordMotion
                              ? "var(--np-selected-ink)"
                              : "var(--np-fg)",
                            transform: prefs.wordMotion ? "translateX(16px)" : "translateX(2px)",
                          }}
                          className="block h-4 w-4 rounded-full shadow transition-transform"
                        />
                      </button>
                    </label>

                    <label className="flex cursor-pointer items-center justify-between gap-2">
                      <div>
                        <div className="font-medium" style={{ color: "var(--np-fg)" }}>
                          全曲山峰音波
                        </div>
                        <div className="text-[10px]" style={{ color: "var(--np-muted)" }}>
                          全曲真实响度起伏与副歌高潮点
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={prefs.showSpectrum}
                        onClick={() => updatePref("showSpectrum", !prefs.showSpectrum)}
                        style={{
                          backgroundColor: prefs.showSpectrum
                            ? "var(--np-selected)"
                            : "var(--np-track)",
                        }}
                        className="relative h-5 w-9 shrink-0 rounded-full transition-colors"
                      >
                        <span
                          style={{
                            backgroundColor: prefs.showSpectrum
                              ? "var(--np-selected-ink)"
                              : "var(--np-fg)",
                            transform: prefs.showSpectrum ? "translateX(16px)" : "translateX(2px)",
                          }}
                          className="block h-4 w-4 rounded-full shadow transition-transform"
                        />
                      </button>
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 主体区域：自适应双栏 / 纯封面居中 */}
      <div
        className={`relative z-10 mx-auto grid min-h-0 w-full flex-1 items-center px-8 pb-12 sm:px-14 ${
          pureCover
            ? "max-w-xl grid-cols-1 justify-items-center"
            : "max-w-[1360px] grid-cols-1 gap-8 md:grid-cols-[minmax(310px,41fr)_minmax(0,59fr)] md:gap-12 lg:gap-16"
        }`}
      >
        {/* 左半区：大圆角封面 / 深色黑胶 + 曲目信息 + 音波进度条 + 播控 + 弹性音量 */}
        <div
          className={`flex w-full flex-col items-center transition-all duration-500 ease-out ${
            pureCover ? "max-w-[430px]" : "max-w-[390px] justify-self-center"
          }`}
        >
          {/* 封面视觉槽 */}
          <div className="mb-5 flex w-full items-center justify-center">
            {prefs.artworkStyle === "vinyl" ? (
              <VinylTurntable
                trackId={track.id}
                coverUrl={track.cover_url}
                trackName={track.name}
                isPlaying={isPlaying}
                onTogglePlay={() => void api.togglePause()}
                variant="immersive"
                discRef={coverTargetRef}
              />
            ) : (
              <div
                ref={coverTargetRef}
                role="button"
                tabIndex={0}
                onClick={() => void api.togglePause()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void api.togglePause();
                  }
                }}
                title={isPlaying ? "暂停播放" : "继续播放"}
                style={{
                  transform: isPlaying ? "scale(1)" : "scale(0.93)",
                  transition:
                    "transform 360ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 360ms ease",
                  boxShadow: isPlaying
                    ? "0 24px 60px rgba(0, 0, 0, 0.44), 0 4px 16px rgba(0, 0, 0, 0.24)"
                    : "0 12px 30px rgba(0, 0, 0, 0.32)",
                  backgroundImage: track.cover_url
                    ? `url(${JSON.stringify(
                        getCachedCoverUrl(track.cover_url, 128) ??
                          coverThumb(track.cover_url, 128)
                      )})`
                    : undefined,
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                }}
                className={`relative aspect-square w-full cursor-pointer overflow-hidden rounded-[22px] bg-white/10 ${
                  pureCover ? "max-w-[390px]" : "max-w-[356px]"
                }`}
              >
                <div
                  key={track.id}
                  className={
                    prevRenderedTrackIdRef.current !== null &&
                    prevRenderedTrackIdRef.current !== track.id
                      ? "animate-cover-swap h-full w-full"
                      : "h-full w-full"
                  }
                >
                  <CoverImage
                    src={track.cover_url}
                    size={540}
                    alt={track.name}
                    loading="eager"
                    decoding="sync"
                    className="h-full w-full object-cover"
                    placeholderClassName="h-full w-full"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 曲目元信息 + 动态音波进度条 + 网易云风格无框播控 + 弹性音量 */}
          <div ref={leftMetaRef} className="w-full space-y-3.5">
            {/* 左对齐歌名/歌手 + 右侧网易云手机版无外框 喜欢 / 收藏 / 评论 图标 */}
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <h1
                  className="truncate text-xl font-bold tracking-tight sm:text-[22px]"
                  style={{ color: "var(--np-fg)" }}
                >
                  {track.name}
                </h1>
                <div
                  className="mt-1 flex items-center truncate text-sm font-medium"
                  style={{ color: "var(--np-muted)" }}
                >
                  <div className="truncate">
                    {track.artists.map((artist, i) => (
                      <span key={`${artist}-${i}`}>
                        <button
                          type="button"
                          onClick={() => handleArtistClick(artist, i)}
                          className="transition hover:underline"
                          style={{ color: "var(--np-muted)" }}
                        >
                          {artist}
                        </button>
                        {i < track.artists.length - 1 && <span className="mx-1">/</span>}
                      </span>
                    ))}
                    {track.album && (
                      <>
                        <span className="mx-1.5 opacity-60">—</span>
                        <button
                          type="button"
                          onClick={handleAlbumClick}
                          className="transition hover:underline"
                          style={{ color: "var(--np-muted)" }}
                        >
                          {track.album}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-4">
                <button
                  type="button"
                  onClick={() => void toggleLike(track.id)}
                  title={isLiked ? "取消喜欢" : "喜欢"}
                  aria-label={isLiked ? "取消喜欢" : "喜欢"}
                  style={{
                    color: isLiked ? "#FE3A3B" : "var(--np-muted)",
                  }}
                  className="transition duration-150 hover:scale-110 hover:opacity-100 active:scale-90"
                >
                  <NcmHeartIcon filled={isLiked} className="h-[22px] w-[22px]" />
                </button>

                <button
                  type="button"
                  onClick={() => openCollectModal([track])}
                  title="收藏到歌单"
                  aria-label="收藏到歌单"
                  style={{ color: "var(--np-muted)" }}
                  className="transition duration-150 hover:scale-110 hover:opacity-100 active:scale-90"
                >
                  <NcmCollectIcon className="h-[21px] w-[21px]" />
                </button>

                <button
                  type="button"
                  onClick={() => toggleRightPanel("comment")}
                  title={prefs.rightPanel === "comment" ? "关闭评论" : "查看评论"}
                  aria-label="查看评论"
                  style={{
                    color:
                      prefs.rightPanel === "comment" ? "var(--np-fg)" : "var(--np-muted)",
                  }}
                  className="transition duration-150 hover:scale-110 hover:opacity-100 active:scale-90"
                >
                  <NcmCommentIcon className="h-[22px] w-[22px]" />
                </button>
              </div>
            </div>

            {/* 进度条 + 全曲响度山峰音波与副歌点（左：已播时长，右：总时长） */}
            <ImmersiveTimeline
              trackId={track.id}
              isPlaying={isPlaying}
              active={rendered && !isClosing}
              showSpectrum={prefs.showSpectrum}
              qualityLevel={aq?.level ?? null}
              qualityLabel={qualityLabel}
              isTrial={Boolean(aq?.is_trial)}
            />

            {/* 网易云风格无外框播控栏 */}
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={cycleMode}
                title="切换播放模式"
                aria-label="切换播放模式"
                style={{
                  color:
                    playMode === "sequence" ? "var(--np-muted)" : "var(--np-fg)",
                }}
                className="flex h-9 w-9 items-center justify-center transition hover:scale-105 hover:opacity-100 active:scale-90"
              >
                {playMode === "repeat_one" ? (
                  <NcmLoopOneIcon className="h-[21px] w-[21px]" />
                ) : playMode === "shuffle" ? (
                  <NcmShuffleIcon className="h-[21px] w-[21px]" />
                ) : (
                  <NcmLoopIcon className="h-[21px] w-[21px]" />
                )}
              </button>

              <div className="flex items-center gap-8">
                <button
                  type="button"
                  onClick={() => void api.prev()}
                  title="上一首"
                  aria-label="上一首"
                  style={{ color: "var(--np-fg)" }}
                  className="flex h-10 w-10 items-center justify-center opacity-90 transition hover:scale-105 hover:opacity-100 active:scale-90"
                >
                  <NcmPrevIcon className="h-6 w-6" />
                </button>

                <button
                  type="button"
                  onClick={() => void api.togglePause()}
                  title={isPlaying ? "暂停" : "播放"}
                  aria-label={isPlaying ? "暂停" : "播放"}
                  style={{ color: "var(--np-fg)" }}
                  className="flex h-12 w-12 items-center justify-center transition hover:scale-105 active:scale-90"
                >
                  {isPlaying ? (
                    <NcmPauseIcon className="h-8 w-8" />
                  ) : (
                    <NcmPlayIcon className="h-8 w-8" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void api.next()}
                  title="下一首"
                  aria-label="下一首"
                  style={{ color: "var(--np-fg)" }}
                  className="flex h-10 w-10 items-center justify-center opacity-90 transition hover:scale-105 hover:opacity-100 active:scale-90"
                >
                  <NcmNextIcon className="h-6 w-6" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => toggleRightPanel("queue")}
                title="播放队列"
                aria-label="播放队列"
                style={{
                  color: prefs.rightPanel === "queue" ? "var(--np-fg)" : "var(--np-muted)",
                }}
                className="flex h-9 w-9 items-center justify-center transition hover:scale-105 hover:opacity-100 active:scale-90"
              >
                <NcmQueueIcon className="h-[21px] w-[21px]" />
              </button>
            </div>

            {/* 弹性音量条（独立订阅 volume，避免拖动重渲染整页） */}
            <ImmersiveVolumeControl />
          </div>
        </div>

        {/* 右半区：Apple Music 同步歌词 / 自适应深色评论 / 内嵌播放队列 */}
        {!pureCover && (
          <div
            ref={rightPaneRef}
            className="flex h-[76vh] min-h-0 min-w-0 flex-col overflow-hidden"
          >
            {prefs.rightPanel === "lyric" && (
              <ImmersiveLyricView
                songId={track.id}
                active={rendered && !isClosing}
                isPlaying={isPlaying}
                showTranslation={prefs.showTranslation}
                showRomaji={prefs.showRomaji}
                enableBlur={prefs.lyricBlur}
                enableWordMotion={prefs.wordMotion}
                onMetaChange={setLyricMeta}
              />
            )}

            {prefs.rightPanel === "comment" && (
              <div className="h-full min-h-0">
                <CommentPanel songId={track.id} variant="nowPlaying" />
              </div>
            )}

            {prefs.rightPanel === "queue" && <ImmersiveQueuePanel />}
          </div>
        )}
      </div>

      {/* 右下角无外框悬浮工具条：纯图标轮廓 + 激活态高亮与极简底部小点 */}
      <div
        ref={bottomToolbarRef}
        className="fixed right-7 bottom-5 z-30 flex items-center gap-4 px-1 py-1 opacity-60 transition-opacity duration-300 hover:opacity-100 focus-within:opacity-100"
      >
        {prefs.rightPanel === "lyric" && lyricMeta.hasTranslation && (
          <button
            type="button"
            onClick={() => updatePref("showTranslation", !prefs.showTranslation)}
            title="切换翻译歌词"
            style={{
              color: prefs.showTranslation ? "var(--np-fg)" : "var(--np-muted)",
              opacity: prefs.showTranslation ? 1 : 0.62,
            }}
            className="relative flex h-8 w-6 items-center justify-center text-sm font-bold transition hover:opacity-100 active:scale-90"
          >
            译
            {prefs.showTranslation && (
              <span
                className="absolute bottom-0 h-1 w-1 rounded-full"
                style={{ backgroundColor: "var(--np-fg)" }}
              />
            )}
          </button>
        )}

        {prefs.rightPanel === "lyric" && lyricMeta.hasRomaji && (
          <button
            type="button"
            onClick={() => updatePref("showRomaji", !prefs.showRomaji)}
            title="切换罗马音"
            style={{
              color: prefs.showRomaji ? "var(--np-fg)" : "var(--np-muted)",
              opacity: prefs.showRomaji ? 1 : 0.62,
            }}
            className="relative flex h-8 w-6 items-center justify-center text-sm font-bold transition hover:opacity-100 active:scale-90"
          >
            音
            {prefs.showRomaji && (
              <span
                className="absolute bottom-0 h-1 w-1 rounded-full"
                style={{ backgroundColor: "var(--np-fg)" }}
              />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() =>
            updatePref(
              "artworkStyle",
              prefs.artworkStyle === "cover" ? "vinyl" : "cover"
            )
          }
          title={prefs.artworkStyle === "cover" ? "切换为黑胶唱片" : "切换为大圆角封面"}
          style={{ color: "var(--np-muted)" }}
          className="flex h-8 w-7 items-center justify-center transition hover:scale-110 hover:opacity-100 active:scale-90"
        >
          {prefs.artworkStyle === "cover" ? (
            <Disc3 className="h-[19px] w-[19px]" strokeWidth={1.7} />
          ) : (
            <ImageIcon className="h-[19px] w-[19px]" strokeWidth={1.7} />
          )}
        </button>

        <button
          type="button"
          onClick={() => toggleRightPanel("lyric")}
          title={prefs.rightPanel === "lyric" ? "切换至纯封面模式" : "显示歌词"}
          style={{
            color: prefs.rightPanel === "lyric" ? "var(--np-fg)" : "var(--np-muted)",
            opacity: prefs.rightPanel === "lyric" ? 1 : 0.62,
          }}
          className="relative flex h-8 w-7 items-center justify-center transition hover:scale-110 hover:opacity-100 active:scale-90"
        >
          <Music2 className="h-[19px] w-[19px]" strokeWidth={1.75} />
          {prefs.rightPanel === "lyric" && (
            <span
              className="absolute bottom-0 h-1 w-1 rounded-full"
              style={{ backgroundColor: "var(--np-fg)" }}
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => toggleRightPanel("comment")}
          title={prefs.rightPanel === "comment" ? "切换至纯封面模式" : "查看评论"}
          style={{
            color: prefs.rightPanel === "comment" ? "var(--np-fg)" : "var(--np-muted)",
            opacity: prefs.rightPanel === "comment" ? 1 : 0.62,
          }}
          className="relative flex h-8 w-7 items-center justify-center transition hover:scale-110 hover:opacity-100 active:scale-90"
        >
          <NcmCommentIcon className="h-[19px] w-[19px]" />
          {prefs.rightPanel === "comment" && (
            <span
              className="absolute bottom-0 h-1 w-1 rounded-full"
              style={{ backgroundColor: "var(--np-fg)" }}
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => toggleRightPanel("queue")}
          title={prefs.rightPanel === "queue" ? "切换至纯封面模式" : "播放队列"}
          style={{
            color: prefs.rightPanel === "queue" ? "var(--np-fg)" : "var(--np-muted)",
            opacity: prefs.rightPanel === "queue" ? 1 : 0.62,
          }}
          className="relative flex h-8 w-7 items-center justify-center transition hover:scale-110 hover:opacity-100 active:scale-90"
        >
          <NcmQueueIcon className="h-[19px] w-[19px]" />
          {prefs.rightPanel === "queue" && (
            <span
              className="absolute bottom-0 h-1 w-1 rounded-full"
              style={{ backgroundColor: "var(--np-fg)" }}
            />
          )}
        </button>
      </div>
    </div>
  );
}
