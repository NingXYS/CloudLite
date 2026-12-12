import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Music2 } from "lucide-react";
import { api } from "../api/tauri";
import { usePlayerStore } from "../stores/usePlayerStore";
import type { LyricData, LyricLine } from "../types";

export interface ImmersiveLyricViewProps {
  songId: number;
  active: boolean;
  isPlaying: boolean;
  showTranslation: boolean;
  showRomaji: boolean;
  enableBlur: boolean;
  enableWordMotion: boolean;
  onMetaChange?: (meta: {
    hasTranslation: boolean;
    hasRomaji: boolean;
    hasWordTiming: boolean;
  }) => void;
}

type LyricItem =
  | {
      kind: "line";
      key: string;
      line: LyricLine;
      startSecs: number;
      endSecs: number;
      lineIndex: number;
    }
  | {
      kind: "interlude";
      key: string;
      startSecs: number;
      endSecs: number;
    };

function buildLyricItems(lyric: LyricData | null): LyricItem[] {
  if (!lyric || lyric.instrumental || lyric.lines.length === 0) return [];

  const items: LyricItem[] = [];
  const lines = lyric.lines;

  // 前奏呼吸点（首句超过 4.5s 时展示）
  if (lines[0].time_secs >= 4.5) {
    items.push({
      kind: "interlude",
      key: `intro-0-${lines[0].time_secs}`,
      startSecs: 0,
      endSecs: lines[0].time_secs,
    });
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const nextLine = lines[i + 1];
    const hasWords = Boolean(line.words && line.words.length > 0);
    const inferredEnd =
      line.end_secs ??
      (nextLine ? nextLine.time_secs : line.time_secs + 6);

    items.push({
      kind: "line",
      key: `${line.time_secs}-${i}`,
      line,
      startSecs: line.time_secs,
      endSecs: Math.max(inferredEnd, line.time_secs + 0.2),
      lineIndex: i,
    });

    // 间奏呼吸点：有精确逐字结束时间时 >= 4.5s 触发；普通 LRC 句间 >= 10s 触发
    if (nextLine) {
      if (hasWords && line.end_secs != null) {
        const gap = nextLine.time_secs - line.end_secs;
        if (gap >= 4.5) {
          items.push({
            kind: "interlude",
            key: `gap-${i}-${line.end_secs}`,
            startSecs: line.end_secs,
            endSecs: nextLine.time_secs,
          });
        }
      } else {
        const span = nextLine.time_secs - line.time_secs;
        if (span >= 11) {
          items.push({
            kind: "interlude",
            key: `gap-lrc-${i}-${line.time_secs}`,
            startSecs: line.time_secs + 4.5,
            endSecs: nextLine.time_secs,
          });
        }
      }
    }
  }

  return items;
}

function findActiveItemIndex(items: LyricItem[], posSecs: number): number {
  if (items.length === 0) return -1;
  const t = posSecs + 0.08;
  let active = -1;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === "interlude") {
      if (t >= item.startSecs && t < item.endSecs - 0.12) {
        active = i;
      }
    } else if (item.startSecs <= t) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}

export function ImmersiveLyricView({
  songId,
  active,
  isPlaying,
  showTranslation,
  showRomaji,
  enableBlur,
  enableWordMotion,
  onMetaChange,
}: ImmersiveLyricViewProps) {
  const [lyric, setLyric] = useState<LyricData | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [browsing, setBrowsing] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<(HTMLElement | null)[]>([]);
  const wordRefs = useRef<Map<number, (HTMLSpanElement | null)[]>>(new Map());
  const interludeDotRefs = useRef<Map<number, (HTMLSpanElement | null)[]>>(new Map());

  // 60fps 音频时钟插值状态
  const clockRef = useRef({
    anchorPos: usePlayerStore.getState().progress.position_secs,
    anchorNow: performance.now(),
    playing: isPlaying,
  });

  // 弹簧物理滚动 + 错落波浪状态
  const springRef = useRef({
    active: false,
    pos: 0,
    vel: 0,
    target: 0,
  });
  const waveOffsetsRef = useRef<Map<number, { offset: number; vel: number; delayMs: number }>>(
    new Map()
  );
  const browseTimerRef = useRef<number | null>(null);
  const browsingRef = useRef(false);
  const activeIndexRef = useRef(-1);
  const prevActiveIndexRef = useRef(-1);
  const wordStyleCacheRef = useRef<Map<HTMLSpanElement, string>>(new Map());
  const ensureLoopRef = useRef<() => void>(() => {});

  const items = useMemo(() => buildLyricItems(lyric), [lyric]);
  const itemsRef = useRef<LyricItem[]>(items);
  itemsRef.current = items;

  const enableWordMotionRef = useRef(enableWordMotion);
  enableWordMotionRef.current = enableWordMotion;

  // 同步播放状态到插值时钟，并按需唤醒动画循环
  useEffect(() => {
    const now = performance.now();
    const curPos = usePlayerStore.getState().progress.position_secs;
    clockRef.current.anchorPos = curPos;
    clockRef.current.anchorNow = now;
    clockRef.current.playing = isPlaying;
    if (active) {
      ensureLoopRef.current();
    }
  }, [active, isPlaying, enableWordMotion]);

  // 订阅后端进度事件，平滑锚定插值时钟（无 React 频繁重渲染，且在 rAF 休眠时驱动逐行切换）
  useEffect(() => {
    return usePlayerStore.subscribe((state, prev) => {
      if (state.progress.position_secs !== prev.progress.position_secs) {
        const now = performance.now();
        const c = clockRef.current;
        const incoming = state.progress.position_secs;
        const estimated = c.playing
          ? c.anchorPos + (now - c.anchorNow) / 1000
          : c.anchorPos;

        // 发生 seek 或漂移超过 160ms 时立刻硬同步；微小抖动用轻微阻尼融合
        if (!c.playing || Math.abs(incoming - estimated) > 0.16) {
          c.anchorPos = incoming;
          c.anchorNow = now;
        } else {
          c.anchorPos = estimated * 0.45 + incoming * 0.55;
          c.anchorNow = now;
        }

        const currentItems = itemsRef.current;
        if (currentItems.length > 0) {
          const nextIdx = findActiveItemIndex(currentItems, c.anchorPos);
          if (nextIdx !== activeIndexRef.current) {
            activeIndexRef.current = nextIdx;
            setActiveIndex(nextIdx);
            ensureLoopRef.current();
          } else {
            const activeItem = nextIdx >= 0 ? currentItems[nextIdx] : undefined;
            if (
              activeItem &&
              (activeItem.kind === "interlude" ||
                (activeItem.kind === "line" &&
                  enableWordMotionRef.current &&
                  activeItem.line.words &&
                  activeItem.line.words.length > 0))
            ) {
              ensureLoopRef.current();
            }
          }
        }
      }
    });
  }, []);

  // 加载歌词
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLyric(null);
    setActiveIndex(-1);
    activeIndexRef.current = -1;
    prevActiveIndexRef.current = -1;
    rowRefs.current = [];
    wordRefs.current.clear();
    wordStyleCacheRef.current.clear();
    interludeDotRefs.current.clear();
    waveOffsetsRef.current.clear();
    springRef.current.active = false;

    api
      .getSongLyric(songId)
      .then((data) => {
        if (cancelled) return;
        setLyric(data);
        setLoading(false);
        ensureLoopRef.current();
        onMetaChange?.({
          hasTranslation: data.has_translation,
          hasRomaji: data.has_romaji,
          hasWordTiming: Boolean(data.has_word_timing),
        });
      })
      .catch(() => {
        if (cancelled) return;
        const fallback: LyricData = {
          song_id: songId,
          lines: [],
          has_translation: false,
          has_romaji: false,
          has_word_timing: false,
          instrumental: true,
        };
        setLyric(fallback);
        setLoading(false);
        onMetaChange?.({
          hasTranslation: false,
          hasRomaji: false,
          hasWordTiming: false,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [songId, onMetaChange]);

  const enterBrowsingMode = useCallback(() => {
    springRef.current.active = false;
    if (!browsingRef.current) {
      browsingRef.current = true;
      setBrowsing(true);
    }
    if (browseTimerRef.current !== null) {
      window.clearTimeout(browseTimerRef.current);
    }
    browseTimerRef.current = window.setTimeout(() => {
      browseTimerRef.current = null;
      browsingRef.current = false;
      setBrowsing(false);
    }, 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (browseTimerRef.current !== null) {
        window.clearTimeout(browseTimerRef.current);
      }
    };
  }, []);

  // 切行时触发弹簧滚动与错落波浪（自动恢复浏览后也会平滑归位）
  useEffect(() => {
    if (!active || browsing || activeIndex < 0) return;
    const container = containerRef.current;
    const targetRow = rowRefs.current[activeIndex];
    if (!container || !targetRow) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const anchorOffset = container.clientHeight * 0.34;
    const targetTop = Math.max(
      0,
      targetRow.offsetTop - anchorOffset + targetRow.clientHeight * 0.5
    );

    if (reducedMotion || prevActiveIndexRef.current === -1) {
      container.scrollTop = targetTop;
      springRef.current.active = false;
      springRef.current.pos = targetTop;
      springRef.current.vel = 0;
      springRef.current.target = targetTop;
      prevActiveIndexRef.current = activeIndex;
      return;
    }

    const deltaScroll = targetTop - container.scrollTop;
    springRef.current.pos = container.scrollTop;
    springRef.current.target = targetTop;
    springRef.current.active = true;

    // 邻近行施加轻微错落延迟波浪（像 Apple Music 歌词逐行起伏）
    if (Math.abs(deltaScroll) > 12 && Math.abs(deltaScroll) < 420) {
      const sign = deltaScroll > 0 ? 1 : -1;
      const baseKick = Math.min(20, Math.abs(deltaScroll) * 0.22) * sign;
      for (let i = Math.max(0, activeIndex - 3); i <= Math.min(items.length - 1, activeIndex + 6); i++) {
        const dist = Math.abs(i - activeIndex);
        if (dist === 0) continue;
        waveOffsetsRef.current.set(i, {
          offset: baseKick * Math.max(0.28, 1 - dist * 0.12),
          vel: 0,
          delayMs: dist * 26,
        });
      }
    }

    prevActiveIndexRef.current = activeIndex;
    ensureLoopRef.current();
  }, [active, activeIndex, browsing, items.length]);

  // 按需驱动的 60fps 渲染循环：仅在弹簧滚动、波浪衰减、逐字扫光或间奏呼吸点活跃时运行，静止/暂停/后台时自动停表零 CPU
  useEffect(() => {
    if (!active) return;

    let rafId = 0;
    let lastNow = performance.now();

    const needsContinuousLoop = (activeItem: LyricItem | undefined): boolean => {
      if (springRef.current.active || waveOffsetsRef.current.size > 0) {
        return true;
      }
      if (!clockRef.current.playing || !activeItem) {
        return false;
      }
      if (activeItem.kind === "interlude") {
        return true;
      }
      return Boolean(
        enableWordMotionRef.current &&
          activeItem.line.words &&
          activeItem.line.words.length > 0
      );
    };

    const tick = (now: number) => {
      rafId = 0;
      if (document.hidden) {
        return;
      }

      const dtMs = Math.min(48, Math.max(1, now - lastNow));
      const dt = dtMs / 1000;
      lastNow = now;

      const c = clockRef.current;
      const currentPos = c.playing
        ? c.anchorPos + Math.max(0, (now - c.anchorNow) / 1000)
        : c.anchorPos;

      const currentItems = itemsRef.current;
      const nextIdx = findActiveItemIndex(currentItems, currentPos);
      if (nextIdx !== activeIndexRef.current) {
        activeIndexRef.current = nextIdx;
        setActiveIndex(nextIdx);
      }

      // 1. 弹簧物理滚动容器
      const sp = springRef.current;
      const container = containerRef.current;
      if (sp.active && container && !browsingRef.current) {
        const stiffness = 110;
        const damping = 18.8;
        const force = -stiffness * (sp.pos - sp.target) - damping * sp.vel;
        sp.vel += force * dt;
        sp.pos += sp.vel * dt;

        if (Math.abs(sp.target - sp.pos) < 0.4 && Math.abs(sp.vel) < 3) {
          sp.pos = sp.target;
          sp.vel = 0;
          sp.active = false;
        }
        container.scrollTop = sp.pos;
      }

      // 2. 错落波浪弹簧衰减
      if (waveOffsetsRef.current.size > 0) {
        const waveStiff = 155;
        const waveDamp = 19;
        for (const [idx, state] of waveOffsetsRef.current) {
          const el = rowRefs.current[idx];
          if (!el) {
            waveOffsetsRef.current.delete(idx);
            continue;
          }
          if (state.delayMs > 0) {
            state.delayMs = Math.max(0, state.delayMs - dtMs);
            el.style.setProperty("--lyric-wave-y", `${state.offset.toFixed(2)}px`);
            continue;
          }
          const acc = -waveStiff * state.offset - waveDamp * state.vel;
          state.vel += acc * dt;
          state.offset += state.vel * dt;

          if (Math.abs(state.offset) < 0.15 && Math.abs(state.vel) < 2) {
            el.style.setProperty("--lyric-wave-y", "0px");
            waveOffsetsRef.current.delete(idx);
          } else {
            el.style.setProperty("--lyric-wave-y", `${state.offset.toFixed(2)}px`);
          }
        }
      }

      // 3. 当前行逐字扫光 + 微微上浮（仅对发生变化的字写入样式，跳过已唱完/未开始字）
      const activeItem = nextIdx >= 0 ? currentItems[nextIdx] : undefined;
      if (
        activeItem &&
        activeItem.kind === "line" &&
        enableWordMotionRef.current &&
        activeItem.line.words &&
        activeItem.line.words.length > 0
      ) {
        const spans = wordRefs.current.get(nextIdx);
        const words = activeItem.line.words;
        const cache = wordStyleCacheRef.current;
        if (spans) {
          for (let wIdx = 0; wIdx < words.length; wIdx++) {
            const span = spans[wIdx];
            if (!span) continue;
            const w = words[wIdx];
            const dur = Math.max(w.duration_secs, 0.08);
            const rawP = (currentPos - w.start_secs) / dur;
            const p = Math.max(0, Math.min(1, rawP));

            const sweepPct = p <= 0 ? -16 : p >= 1 ? 116 : -8 + p * 120;
            const lift =
              p <= 0
                ? 0
                : p >= 1
                  ? -0.8
                  : -2.4 * Math.sin(Math.min(1, p * 1.15) * Math.PI * 0.5) - 0.5 * p;

            const sig = `${sweepPct.toFixed(1)}|${lift.toFixed(2)}`;
            if (cache.get(span) === sig) continue;
            cache.set(span, sig);
            span.style.setProperty("--w-p", `${sweepPct.toFixed(1)}%`);
            span.style.setProperty("--w-lift", `${lift.toFixed(2)}px`);
          }
        }
      }

      // 4. 间奏三点呼吸进度
      if (activeItem && activeItem.kind === "interlude") {
        const dots = interludeDotRefs.current.get(nextIdx);
        if (dots) {
          const totalDur = Math.max(0.5, activeItem.endSecs - activeItem.startSecs);
          const progress = Math.max(
            0,
            Math.min(1, (currentPos - activeItem.startSecs) / totalDur)
          );
          for (let d = 0; d < 3; d++) {
            const dot = dots[d];
            if (!dot) continue;
            const segStart = d * 0.31;
            const segP = Math.max(0, Math.min(1, (progress - segStart) / 0.34));
            const breath = 0.92 + 0.14 * Math.sin(now / 360 + d * 0.9);
            const opacity = 0.24 + 0.76 * segP;
            const scale = (0.8 + 0.28 * segP) * breath;
            dot.style.opacity = opacity.toFixed(2);
            dot.style.transform = `scale(${scale.toFixed(3)})`;
          }
        }
      }

      if (needsContinuousLoop(activeItem)) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const ensureLoop = () => {
      if (rafId !== 0 || document.hidden) return;
      lastNow = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };
    ensureLoopRef.current = ensureLoop;

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        ensureLoop();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    ensureLoop();

    return () => {
      ensureLoopRef.current = () => {};
      document.removeEventListener("visibilitychange", onVisibility);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, [active]);

  const handleSeek = (secs: number) => {
    browsingRef.current = false;
    setBrowsing(false);
    if (browseTimerRef.current !== null) {
      window.clearTimeout(browseTimerRef.current);
      browseTimerRef.current = null;
    }
    clockRef.current.anchorPos = secs;
    clockRef.current.anchorNow = performance.now();
    ensureLoopRef.current();
    void api.seek(secs);
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center px-6">
        <span
          className="np-loading-sweep text-xl font-bold tracking-tight"
          style={{ color: "var(--np-muted)" }}
        >
          正在加载歌词…
        </span>
      </div>
    );
  }

  if (!lyric || lyric.instrumental || items.length === 0) {
    return (
      <div
        className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center"
        style={{ color: "var(--np-muted)" }}
      >
        <Music2 className="h-10 w-10 opacity-45" />
        <p className="text-lg font-semibold tracking-tight">纯音乐或暂无歌词，请静心欣赏</p>
      </div>
    );
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div
        ref={containerRef}
        onWheel={enterBrowsingMode}
        onTouchMove={enterBrowsingMode}
        className={`relative flex-1 overflow-y-auto px-3 sm:px-6 ${
          browsing ? "" : "np-lyric-mask"
        }`}
        style={{
          paddingTop: "32vh",
          paddingBottom: "44vh",
        }}
      >
        <div className="flex flex-col gap-2">
          {items.map((item, idx) => {
            const isCurrent = idx === activeIndex;
            const dist = activeIndex >= 0 ? Math.abs(idx - activeIndex) : 0;

            if (item.kind === "interlude") {
              return (
                <div
                  key={item.key}
                  ref={(el) => {
                    rowRefs.current[idx] = el;
                  }}
                  aria-hidden={!isCurrent}
                  className="overflow-hidden px-4 transition-all duration-500 ease-out"
                  style={{
                    height: isCurrent ? "48px" : "0px",
                    opacity: isCurrent ? 1 : 0,
                    marginTop: isCurrent ? "4px" : "0px",
                    marginBottom: isCurrent ? "4px" : "0px",
                  }}
                >
                  <div className="flex h-full items-center gap-3">
                    {[0, 1, 2].map((d) => (
                      <span
                        key={d}
                        ref={(el) => {
                          let arr = interludeDotRefs.current.get(idx);
                          if (!arr) {
                            arr = [];
                            interludeDotRefs.current.set(idx, arr);
                          }
                          arr[d] = el;
                        }}
                        className="block h-3 w-3 rounded-full will-change-transform"
                        style={{
                          backgroundColor: "var(--np-fg)",
                          opacity: 0.28,
                          boxShadow: "0 0 12px var(--np-word-halo)",
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            }

            const hasWords =
              enableWordMotion && Boolean(item.line.words && item.line.words.length > 0);

            const blurPx =
              browsing || !enableBlur || isCurrent || dist > 5
                ? 0
                : Math.min(4.8, dist * 1.15);
            const rowOpacity = browsing
              ? isCurrent
                ? 1
                : 0.78
              : isCurrent
                ? 1
                : dist === 1
                  ? 0.62
                  : dist === 2
                    ? 0.44
                    : dist === 3
                      ? 0.30
                      : 0.20;
            const rowScale = isCurrent ? 1 : dist === 1 ? 0.965 : 0.945;

            return (
              <button
                key={item.key}
                ref={(el) => {
                  rowRefs.current[idx] = el;
                }}
                type="button"
                onClick={() => handleSeek(item.startSecs)}
                className="np-lyric-row group block w-full origin-left rounded-2xl px-4 py-3 text-left"
                style={{
                  transform: `translate3d(0, var(--lyric-wave-y, 0px), 0) scale(${rowScale})`,
                  opacity: rowOpacity,
                  filter: blurPx > 0 ? `blur(${blurPx.toFixed(2)}px)` : "none",
                }}
              >
                <div
                  className="leading-[1.28] font-bold tracking-tight"
                  style={{
                    fontSize: "clamp(22px, 2.65vw, 36px)",
                    color: isCurrent ? "var(--np-fg)" : "var(--np-accent)",
                    textShadow:
                      isCurrent && !hasWords ? "0 0 18px var(--np-word-halo)" : "none",
                  }}
                >
                  {hasWords && isCurrent && item.line.words ? (
                    item.line.words.map((w, wIdx) => (
                      <span
                        key={wIdx}
                        ref={(el) => {
                          let arr = wordRefs.current.get(idx);
                          if (!arr) {
                            arr = [];
                            wordRefs.current.set(idx, arr);
                          }
                          arr[wIdx] = el;
                        }}
                        className="np-word-sweep"
                      >
                        {w.text}
                      </span>
                    ))
                  ) : (
                    item.line.text
                  )}
                </div>

                {showRomaji && item.line.romaji && (
                  <div
                    className="mt-1.5 font-medium leading-snug"
                    style={{
                      fontSize: "clamp(13px, 1.15vw, 17px)",
                      color: isCurrent ? "var(--np-muted)" : "var(--np-idle)",
                    }}
                  >
                    {item.line.romaji}
                  </div>
                )}

                {showTranslation && item.line.translation && (
                  <div
                    className="mt-1.5 font-semibold leading-snug"
                    style={{
                      fontSize: "clamp(14px, 1.35vw, 20px)",
                      color: isCurrent ? "var(--np-muted)" : "var(--np-idle)",
                    }}
                  >
                    {item.line.translation}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
