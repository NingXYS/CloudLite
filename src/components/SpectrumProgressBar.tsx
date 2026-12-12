import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { api, events } from "../api/tauri";
import type { ChorusSegment } from "../types";

interface SpectrumProgressBarProps {
  trackId: number;
  value: number;
  max: number;
  isPlaying: boolean;
  active: boolean;
  onPreview?: (previewSecs: number | null) => void;
  onCommit: (nextSecs: number) => void;
}

const BAR_COUNT = 96;
// Canvas 向左右与底部各留出充足出血边距，确保 00:00 / 100% 处的滑块光晕永不被裁切，同时轨道与时间戳像素对齐
const PAD_X = 12;
const PAD_BOTTOM = 11;
const CHORUS_HIT_PX = 10;
// 静止或暂停时彻底回落贴底，保持进度条干净通透
const IDLE_BAR_LEVEL = 0;
// 超过此毫秒数未收到新 FFT 帧则视为静音/缓冲，平滑回落归零
const SPECTRUM_STALE_MS = 380;

// 预计算网易云同款两端渐隐窗：左侧 18% 柔和滚降（收束超低频避免顶死左墙），右侧 14% 自然渐隐归零
const EDGE_WINDOW = new Float32Array(BAR_COUNT);
for (let i = 0; i < BAR_COUNT; i++) {
  const u = i / Math.max(1, BAR_COUNT - 1);
  const leftFade =
    u < 0.18 ? Math.pow(Math.sin(0.5 * Math.PI * (u / 0.18)), 0.85) : 1.0;
  const rightFade =
    u > 0.86 ? Math.pow(Math.sin(0.5 * Math.PI * ((1 - u) / 0.14)), 0.85) : 1.0;
  EDGE_WINDOW[i] = leftFade * rightFade;
}

interface LoudnessGuardState {
  // 极慢速全局响度护栏：仅在极轻柔曲目或极高响度曲目间做窄幅自适应（0.88x ~ 1.35x），不破坏主副歌动态反差
  slowPeak: number;
}

function formatShortTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "00:00";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

function sampleLinear(arr: Float32Array, len: number, pos: number): number {
  if (len <= 0) return 0;
  const clamped = Math.max(0, Math.min(len - 1, pos));
  const i0 = Math.floor(clamped);
  const i1 = Math.min(len - 1, i0 + 1);
  const frac = clamped - i0;
  return arr[i0] * (1 - frac) + arr[i1] * frac;
}

/**
 * 将后端已做线性低中频（20Hz~2350Hz）提取与宽核高斯柔化的实时频谱，
 * 按从左到右真实频率顺序映射至 96 根音阶柱，叠加极轻度响度护栏与两端渐隐窗。
 */
function buildLinearSpectrumTargets(
  raw: Float32Array,
  rawLen: number,
  dt: number,
  guard: LoudnessGuardState,
  outTarget: Float32Array
): void {
  if (rawLen <= 0) {
    outTarget.fill(IDLE_BAR_LEVEL);
    return;
  }

  let frameMax = 0;
  for (let i = 0; i < rawLen; i++) {
    const v = raw[i];
    if (v > frameMax) frameMax = v;
  }

  // 慢速响度护栏（上升 ~1.5s / 下降 ~4.5s），保留前奏/主歌/副歌真实动态反差
  if (frameMax > guard.slowPeak) {
    guard.slowPeak += (frameMax - guard.slowPeak) * (1 - Math.exp(-0.7 * dt));
  } else {
    const floorRef = Math.max(0.45, frameMax);
    guard.slowPeak += (floorRef - guard.slowPeak) * (1 - Math.exp(-0.22 * dt));
  }
  const gentleGain = Math.max(
    0.88,
    Math.min(1.35, 0.85 / Math.max(0.45, guard.slowPeak))
  );

  const maxIdx = Math.max(1, rawLen - 1);
  for (let i = 0; i < BAR_COUNT; i++) {
    const u = i / Math.max(1, BAR_COUNT - 1);
    const sampled =
      rawLen === BAR_COUNT ? raw[i] : sampleLinear(raw, rawLen, u * maxIdx);
    const val = Math.min(1, sampled * gentleGain) * EDGE_WINDOW[i];
    outTarget[i] = val < 0.004 ? 0 : val;
  }
}

export function SpectrumProgressBar({
  trackId,
  value,
  max,
  isPlaying,
  active,
  onPreview,
  onCommit,
}: SpectrumProgressBarProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const unitBarGradRef = useRef<CanvasGradient | null>(null);
  const sizeRef = useRef<{ trackWidth: number; height: number }>({
    trackWidth: 0,
    height: 0,
  });

  const [dragging, setDragging] = useState(false);
  const [dragValue, setDragValue] = useState<number | null>(null);
  const [hovered, setHovered] = useState(false);
  const [committedValue, setCommittedValue] = useState<number | null>(null);
  const [chorus, setChorus] = useState<ChorusSegment[]>([]);
  const [hoveredChorusIdx, setHoveredChorusIdx] = useState<number | null>(null);
  const commitTimerRef = useRef<number | null>(null);

  const safeMax = Number.isFinite(max) && max > 0 ? max : 1;
  const displayed =
    dragging && dragValue !== null
      ? dragValue
      : committedValue !== null
        ? committedValue
        : value;
  const ratio = Math.max(0, Math.min(1, displayed / safeMax));

  // 实时频谱缓冲与动效状态（全部放在 ref 中，60fps 零 React 重渲染开销）
  const rawSpectrumRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));
  const rawSpectrumLenRef = useRef<number>(0);
  const lastSpectrumAtRef = useRef<number>(0);

  const targetBarsRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));
  const smoothBarsRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));
  const loudnessGuardRef = useRef<LoudnessGuardState>({
    slowPeak: 0.78,
  });

  const chorusRef = useRef<ChorusSegment[]>([]);
  chorusRef.current = chorus;

  const uiRef = useRef({
    ratio,
    safeMax,
    isPlaying,
    dragging,
    hovered,
    hoveredChorusIdx,
  });
  uiRef.current.ratio = ratio;
  uiRef.current.safeMax = safeMax;
  uiRef.current.isPlaying = isPlaying;
  uiRef.current.dragging = dragging;
  uiRef.current.hovered = hovered;
  uiRef.current.hoveredChorusIdx = hoveredChorusIdx;

  // 当后端进度追上刚刚提交的 seek 目标后自动解除短暂锁定
  useEffect(() => {
    if (committedValue !== null && Math.abs(value - committedValue) < 1.5) {
      setCommittedValue(null);
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
        commitTimerRef.current = null;
      }
    }
  }, [value, committedValue]);

  useEffect(() => {
    return () => {
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
      }
    };
  }, []);

  const findHoveredChorus = useCallback(
    (clientX: number): number | null => {
      const el = wrapRef.current;
      const list = chorusRef.current;
      if (!el || list.length === 0) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const localX = clientX - rect.left;

      let bestIdx: number | null = null;
      let bestDist = CHORUS_HIT_PX;
      for (let i = 0; i < list.length; i++) {
        const seg = list[i];
        const segRatio = Math.max(0, Math.min(1, seg.start_secs / safeMax));
        const dotX = segRatio * rect.width;
        const dist = Math.abs(localX - dotX);
        if (dist <= bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      return bestIdx;
    },
    [safeMax]
  );

  const computeValue = useCallback(
    (clientX: number) => {
      const el = wrapRef.current;
      if (!el) return value;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return value;
      const nextRatio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return nextRatio * safeMax;
    },
    [safeMax, value]
  );

  const commitSeek = useCallback(
    (targetSecs: number) => {
      setCommittedValue(targetSecs);
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
      }
      commitTimerRef.current = window.setTimeout(() => {
        setCommittedValue(null);
        commitTimerRef.current = null;
      }, 1200);
      onCommit(targetSecs);
    },
    [onCommit]
  );

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // 点击副歌高潮小圆点时直接精准跳至副歌起点
    const chorusHit = findHoveredChorus(e.clientX);
    if (chorusHit !== null && chorusRef.current[chorusHit]) {
      const target = chorusRef.current[chorusHit].start_secs;
      commitSeek(target);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    const next = computeValue(e.clientX);
    setDragging(true);
    setDragValue(next);
    setHoveredChorusIdx(null);
    onPreview?.(next);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging) {
      const next = computeValue(e.clientX);
      setDragValue(next);
      onPreview?.(next);
      return;
    }
    const hit = findHoveredChorus(e.clientX);
    setHoveredChorusIdx((prev) => (prev === hit ? prev : hit));
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (!dragging) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const finalVal = dragValue ?? computeValue(e.clientX);
    setDragging(false);
    setDragValue(null);
    onPreview?.(null);
    if (!cancelled) {
      commitSeek(finalVal);
    }
  };

  const paint = useCallback(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    let { trackWidth, height } = sizeRef.current;
    if (trackWidth <= 0 || height <= 0) {
      trackWidth = wrap.clientWidth;
      height = wrap.clientHeight;
      sizeRef.current.trackWidth = trackWidth;
      sizeRef.current.height = height;
    }
    if (trackWidth <= 0 || height <= 0) return;

    const canvasWidth = trackWidth + PAD_X * 2;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(canvasWidth * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      ctxRef.current = null;
      unitBarGradRef.current = null;
    }

    let ctx = ctxRef.current;
    if (!ctx) {
      ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctxRef.current = ctx;
      const g = ctx.createLinearGradient(0, 0, 0, -1);
      g.addColorStop(0, "rgba(255, 255, 255, 1)");
      g.addColorStop(0.55, "rgba(255, 255, 255, 0.46)");
      g.addColorStop(1, "rgba(255, 255, 255, 0)");
      unitBarGradRef.current = g;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvasWidth, height);

    const {
      ratio: curRatio,
      safeMax: curMax,
      dragging: isDrag,
      hovered: isHover,
      hoveredChorusIdx: chorusHover,
    } = uiRef.current;
    const bars = smoothBarsRef.current;

    const baselineY = height - PAD_BOTTOM;
    const barBottomY = baselineY - 2.0;
    const maxBarHeight = Math.max(22, barBottomY - 2);
    const step = trackWidth / BAR_COUNT;
    // 约 1:1 的柱宽与间隙比例，贴合网易云克制细密的竖条观感
    const barWidth = Math.max(1.5, Math.min(2.6, step * 0.52));
    const playedWidth = curRatio * trackWidth;
    const headX = PAD_X + playedWidth;

    // 1. 绘制 96 根网易云同款纯离散垂直渐变羽化音阶条（复用单一单位渐变 + setTransform + fillRect，零分配且避免 WebKitGTK 离屏 canvas drawImage 开销）
    const unitGrad = unitBarGradRef.current;
    if (unitGrad) {
      ctx.fillStyle = unitGrad;
      for (let i = 0; i < BAR_COUNT; i++) {
        const v = bars[i];
        if (v <= 0.006) continue;

        const t = (i + 0.5) / BAR_COUNT;
        const barH = v * maxBarHeight;
        if (barH < 0.8) continue;

        const x = PAD_X + t * trackWidth - barWidth / 2;
        const played = t <= curRatio;

        // 矮柱底座透明度随之柔和减弱，高柱稳定在克制的半透明光感（不抢进度条主体）
        const heightFade = Math.min(1, v / 0.28);
        const baseAlpha = (played ? 0.44 : 0.36) * (0.28 + 0.72 * heightFade);

        ctx.globalAlpha = baseAlpha;
        ctx.setTransform(dpr, 0, 0, dpr * barH, x * dpr, barBottomY * dpr);
        ctx.fillRect(0, -1, barWidth, 1);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
    }

    // 2. 极细水平进度轨道（与左右时间戳严格对齐）
    const trackH = isDrag ? 2.4 : isHover ? 2 : 1.5;
    ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
    ctx.beginPath();
    ctx.roundRect(PAD_X, baselineY - trackH / 2, trackWidth, trackH, trackH / 2);
    ctx.fill();

    if (playedWidth > 0.5) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.90)";
      ctx.beginPath();
      ctx.roundRect(PAD_X, baselineY - trackH / 2, playedWidth, trackH, trackH / 2);
      ctx.fill();
    }

    // 4. 副歌高潮小白点标记（网易云同款：位于轨道上，悬停微放大，点击一键跳副歌）
    const chorusList = chorusRef.current;
    for (let i = 0; i < chorusList.length; i++) {
      const seg = chorusList[i];
      const segRatio = Math.max(0.02, Math.min(0.98, seg.start_secs / curMax));
      const dotX = PAD_X + segRatio * trackWidth;
      // 若与主滑块高度重叠则跳过，保持视觉干净
      if (Math.abs(dotX - headX) < 7) continue;

      const isDotHovered = chorusHover === i;
      const dotR = isDotHovered ? 3.4 : 2.35;

      ctx.fillStyle = isDotHovered
        ? "rgba(255, 255, 255, 0.34)"
        : "rgba(255, 255, 255, 0.20)";
      ctx.beginPath();
      ctx.arc(dotX, baselineY, dotR + 2.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isDotHovered ? "#FFFFFF" : "rgba(255, 255, 255, 0.92)";
      ctx.beginPath();
      ctx.arc(dotX, baselineY, dotR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. 白色圆形进度滑块（始终位于最顶层，00:00 与末尾均无裁切）
    const thumbR = isDrag ? 5.2 : isHover ? 4.4 : 3.4;
    if (isDrag || isHover) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
      ctx.beginPath();
      ctx.arc(headX, baselineY, thumbR + 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(headX, baselineY, thumbR, 0, Math.PI * 2);
    ctx.fill();
  }, []);

  const animRafRef = useRef<number>(0);
  const ensureLoopRef = useRef<() => void>(() => {});

  // 订阅后端实时 FFT 频谱，并驱动 60fps 水波山峰物理动画循环
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let lastNow = performance.now();
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const tick = (now: number) => {
      if (disposed || document.hidden) {
        animRafRef.current = 0;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;

      const playing = uiRef.current.isPlaying;
      const hasFreshSpectrum =
        playing &&
        rawSpectrumLenRef.current > 0 &&
        now - lastSpectrumAtRef.current < SPECTRUM_STALE_MS;

      const target = targetBarsRef.current;
      const smooth = smoothBarsRef.current;
      const guard = loudnessGuardRef.current;

      if (hasFreshSpectrum) {
        buildLinearSpectrumTargets(
          rawSpectrumRef.current,
          rawSpectrumLenRef.current,
          dt,
          guard,
          target
        );
      } else {
        // 暂停、缓冲或静音时，目标平滑回落归零
        target.fill(IDLE_BAR_LEVEL);
      }

      // 网易云同款纯指数快升慢落时间滤波（约 2:1 上升/回落速度比，无重力砸底、无高频抽搐）
      const attackRate = reducedMotion ? 12.0 : 26.0;
      const releaseRate = reducedMotion ? 5.0 : 8.5;
      const attackFactor = 1 - Math.exp(-attackRate * dt);
      const releaseFactor = 1 - Math.exp(-releaseRate * dt);
      let anyMoving = hasFreshSpectrum;

      for (let i = 0; i < BAR_COUNT; i++) {
        const dst = target[i];
        const cur = smooth[i];
        const diff = dst - cur;

        if (diff > 0.001) {
          smooth[i] = cur + diff * attackFactor;
          anyMoving = true;
        } else if (diff < -0.001) {
          const next = cur + diff * releaseFactor;
          smooth[i] = next < 0.004 && dst === 0 ? 0 : next;
          anyMoving = true;
        } else if (cur !== dst) {
          smooth[i] = dst;
          anyMoving = true;
        }
      }

      paint();

      // 播放中且有鲜活频谱、或尚未完全落回水面时继续下一帧；彻底静止后自动停表以零 CPU 占用
      if (anyMoving) {
        animRafRef.current = window.requestAnimationFrame(tick);
      } else {
        animRafRef.current = 0;
      }
    };

    const ensureLoop = () => {
      if (disposed || document.hidden || animRafRef.current !== 0) return;
      lastNow = performance.now();
      animRafRef.current = window.requestAnimationFrame(tick);
    };
    ensureLoopRef.current = ensureLoop;

    const unlistenSpectrum = events.onPlayerSpectrum((incoming) => {
      if (disposed || incoming.length === 0) return;
      if (rawSpectrumRef.current.length < incoming.length) {
        rawSpectrumRef.current = new Float32Array(incoming.length);
      }
      const buf = rawSpectrumRef.current;
      for (let i = 0; i < incoming.length; i++) {
        const v = incoming[i];
        buf[i] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
      }
      rawSpectrumLenRef.current = incoming.length;
      lastSpectrumAtRef.current = performance.now();
      ensureLoop();
    });

    const wrap = wrapRef.current;
    let resizeObserver: ResizeObserver | null = null;
    if (wrap && typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        sizeRef.current.trackWidth = entry.contentRect.width;
        sizeRef.current.height = entry.contentRect.height;
        paint();
      });
      resizeObserver.observe(wrap);
    }

    const onVisibility = () => {
      if (document.hidden) {
        if (animRafRef.current) {
          window.cancelAnimationFrame(animRafRef.current);
          animRafRef.current = 0;
        }
      } else {
        paint();
        if (uiRef.current.isPlaying) {
          ensureLoop();
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    ensureLoop();

    return () => {
      disposed = true;
      ensureLoopRef.current = () => {};
      resizeObserver?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      if (animRafRef.current) {
        window.cancelAnimationFrame(animRafRef.current);
        animRafRef.current = 0;
      }
      void unlistenSpectrum.then((unlisten) => unlisten());
    };
  }, [active, paint]);

  // 播放状态切换时唤醒动画循环（起播立即响应、暂停平滑落回水面后自动停帧）
  useEffect(() => {
    if (active) {
      ensureLoopRef.current();
    }
  }, [active, isPlaying]);

  // 切歌时重置实时频谱残影，并订阅后端推送的副歌高潮点（保留小白点一键跳副歌功能）
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    rawSpectrumLenRef.current = 0;
    lastSpectrumAtRef.current = 0;
    loudnessGuardRef.current.slowPeak = 0.78;
    setChorus([]);
    setHoveredChorusIdx(null);
    ensureLoopRef.current();

    const applyChorus = (
      wf: { song_id: number; peaks: number[]; chorus: ChorusSegment[] } | null
    ) => {
      if (disposed || !wf || wf.song_id !== trackId) return;
      setChorus(wf.chorus ?? []);
    };

    void api.getPlayerWaveform().then(applyChorus).catch(() => {});
    const unlistenWaveform = events.onPlayerWaveform(applyChorus);

    return () => {
      disposed = true;
      void unlistenWaveform.then((unlisten) => unlisten());
    };
  }, [active, trackId]);

  // 首帧与交互状态变动时立即重绘（若 60fps 动画循环已活跃则跳过重复绘制）
  useLayoutEffect(() => {
    if (animRafRef.current === 0 || dragging) {
      paint();
    }
  }, [paint, ratio, dragging, hovered, chorus, hoveredChorusIdx]);

  const hoveredSeg =
    hoveredChorusIdx !== null ? chorus[hoveredChorusIdx] ?? null : null;
  const tooltipLeftPct = hoveredSeg
    ? Math.max(8, Math.min(92, (hoveredSeg.start_secs / safeMax) * 100))
    : 50;

  return (
    <div
      ref={wrapRef}
      role="slider"
      tabIndex={0}
      aria-label="播放进度"
      aria-valuemin={0}
      aria-valuemax={Math.round(safeMax)}
      aria-valuenow={Math.round(displayed)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e, false)}
      onPointerCancel={(e) => finishDrag(e, true)}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => {
        setHovered(false);
        setHoveredChorusIdx(null);
      }}
      className="relative h-12 w-full cursor-pointer touch-none select-none overflow-visible"
    >
      {hoveredSeg && !dragging && (
        <div
          style={{ left: `${tooltipLeftPct}%` }}
          className="pointer-events-none absolute -top-5 z-20 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white/95 backdrop-blur-md"
        >
          副歌 · {formatShortTime(hoveredSeg.start_secs)}
        </div>
      )}
      <canvas
        ref={canvasRef}
        className="pointer-events-none block h-full"
        style={{
          width: `calc(100% + ${PAD_X * 2}px)`,
          marginLeft: `-${PAD_X}px`,
        }}
      />
    </div>
  );
}
