import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { events } from "../api/tauri";

interface SpectrumProgressBarProps {
  value: number;
  max: number;
  isPlaying: boolean;
  active: boolean;
  onPreview?: (previewSecs: number | null) => void;
  onCommit: (nextSecs: number) => void;
}

// 84 根极细竖条，复刻网易云手机版细密山峰音波质感，完全由真实实时 FFT 驱动，无固定假山峰
const BAR_COUNT = 84;
// Canvas 向左右与底部各留出充足出血边距，确保 00:00 / 100% 处的滑块光晕永不被裁切，同时轨道与时间戳像素对齐
const PAD_X = 12;
const PAD_BOTTOM = 11;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * 使用 Catmull-Rom 样条把 48 段真实 GStreamer FFT 平滑插值到 84 根细条上，
 * 再做柔和山坡平滑 + 仅最外侧 9% 边缘优雅收尾：
 * - 山峰的位置、数量与高低 100% 随歌曲真实频谱实时流动（鼓点、贝斯、人声、高音各自成峰）；
 * - 视觉呈现网易云细密柔和的起伏山峦曲线，告别生硬柱状锯齿，也绝不会固定不动。
 */
function mapRealFftToMountainBars(
  incoming: readonly number[],
  out: Float32Array,
  scratch: Float32Array,
  runningPeakRef: { current: number }
): void {
  const srcLen = incoming.length;
  if (srcLen === 0) {
    out.fill(0);
    return;
  }

  // 统计当前帧真实峰值，配合慢衰减自适应增益（AGC），安静段与高潮段都能保持饱满起伏
  let framePeak = 0;
  for (let i = 0; i < srcLen; i++) {
    const v = incoming[i];
    if (Number.isFinite(v) && v > framePeak) {
      framePeak = v;
    }
  }
  const prevPeak = runningPeakRef.current;
  const nextPeak =
    framePeak > prevPeak
      ? prevPeak * 0.55 + framePeak * 0.45
      : Math.max(0.28, prevPeak * 0.965 + framePeak * 0.035);
  runningPeakRef.current = nextPeak;
  const gain = Math.min(1.45, 0.96 / Math.max(0.28, nextPeak));

  const getSrc = (idx: number): number => {
    const clamped = Math.max(0, Math.min(srcLen - 1, idx));
    const v = incoming[clamped];
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
  };

  // 1. 将 48 段真实 FFT 经 Catmull-Rom 曲线重采样到 84 根细条
  for (let i = 0; i < BAR_COUNT; i++) {
    const t = (i + 0.5) / BAR_COUNT;
    const pos = t * (srcLen - 1);
    const i1 = Math.floor(pos);
    const u = pos - i1;

    const p0 = getSrc(i1 - 1);
    const p1 = getSrc(i1);
    const p2 = getSrc(i1 + 1);
    const p3 = getSrc(i1 + 2);

    const u2 = u * u;
    const u3 = u2 * u;
    const interp =
      0.5 *
      (2 * p1 +
        (-p0 + p2) * u +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * u3);

    // 仅在最左/最右 9% 边缘做自然收坡，中间 82% 完全忠实呈现真实频谱移动山峰
    const edgeFade =
      (0.14 + 0.86 * smoothstep(0.0, 0.09, t)) *
      (0.14 + 0.86 * smoothstep(1.0, 0.91, t));

    const amplified = Math.max(0, Math.min(1, interp * gain));
    scratch[i] = Math.max(0, Math.min(1, Math.pow(amplified, 1.18) * edgeFade));
  }

  // 2. 适度 5 点山坡平滑：保留每座真实频谱山峰的动态位移，同时让坡度柔顺连贯
  for (let i = 0; i < BAR_COUNT; i++) {
    const m2 = scratch[Math.max(0, i - 2)];
    const m1 = scratch[Math.max(0, i - 1)];
    const c = scratch[i];
    const p1 = scratch[Math.min(BAR_COUNT - 1, i + 1)];
    const p2 = scratch[Math.min(BAR_COUNT - 1, i + 2)];
    out[i] = m2 * 0.09 + m1 * 0.22 + c * 0.38 + p1 * 0.22 + p2 * 0.09;
  }
}

export function SpectrumProgressBar({
  value,
  max,
  isPlaying,
  active,
  onPreview,
  onCommit,
}: SpectrumProgressBarProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [dragging, setDragging] = useState(false);
  const [dragValue, setDragValue] = useState<number | null>(null);
  const [hovered, setHovered] = useState(false);
  const [committedValue, setCommittedValue] = useState<number | null>(null);
  const commitTimerRef = useRef<number | null>(null);

  const safeMax = Math.max(max, 0.001);
  const displayed =
    dragging && dragValue !== null
      ? dragValue
      : committedValue !== null
        ? committedValue
        : value;
  const ratio = Math.max(0, Math.min(1, displayed / safeMax));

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

  const targetBarsRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));
  const smoothBarsRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));
  const scratchBarsRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));
  const runningPeakRef = useRef<number>(0.65);
  const lastPacketAtRef = useRef<number>(0);

  const uiRef = useRef({
    ratio,
    isPlaying,
    dragging,
    hovered,
  });
  uiRef.current.ratio = ratio;
  uiRef.current.isPlaying = isPlaying;
  uiRef.current.dragging = dragging;
  uiRef.current.hovered = hovered;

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

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const next = computeValue(e.clientX);
    setDragging(true);
    setDragValue(next);
    onPreview?.(next);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const next = computeValue(e.clientX);
    setDragValue(next);
    onPreview?.(next);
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
      setCommittedValue(finalVal);
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
      }
      commitTimerRef.current = window.setTimeout(() => {
        setCommittedValue(null);
        commitTimerRef.current = null;
      }, 1200);
      onCommit(finalVal);
    }
  };

  const paint = useCallback(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const trackWidth = wrap.clientWidth;
    const height = wrap.clientHeight;
    if (trackWidth <= 0 || height <= 0) return;

    const canvasWidth = trackWidth + PAD_X * 2;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(canvasWidth * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvasWidth, height);

    const { ratio: curRatio, dragging: isDrag, hovered: isHover } = uiRef.current;
    const bars = smoothBarsRef.current;

    const baselineY = height - PAD_BOTTOM;
    const maxBarHeight = Math.max(22, baselineY - 4);
    const step = trackWidth / BAR_COUNT;
    const barWidth = Math.max(1.25, Math.min(2.0, step * 0.44));
    const playedWidth = curRatio * trackWidth;
    const headX = PAD_X + playedWidth;

    // 1. 绘制 84 根细密真实实时频谱音波柱（随歌曲频段实时流动起伏）
    for (let i = 0; i < BAR_COUNT; i++) {
      const v = bars[i];
      const t = (i + 0.5) / BAR_COUNT;
      const x = PAD_X + t * trackWidth - barWidth / 2;
      const barH = Math.max(1.4, v * maxBarHeight);
      const y = baselineY - 2.2 - barH;
      const played = t <= curRatio;

      const alpha = played
        ? 0.22 + Math.min(0.76, v * 0.82)
        : 0.13 + Math.min(0.46, v * 0.52);

      ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barH, barWidth / 2);
      ctx.fill();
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

    // 3. 白色圆形进度滑块（两侧与底部均有充足留白，00:00 与末尾均无裁切）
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

  // 订阅后端真实频谱事件
  useEffect(() => {
    if (!active) return;
    let disposed = false;
    const unlistenPromise = events.onPlayerSpectrum((incoming) => {
      if (disposed || !incoming.length) return;
      mapRealFftToMountainBars(
        incoming,
        targetBarsRef.current,
        scratchBarsRef.current,
        runningPeakRef
      );
      lastPacketAtRef.current = performance.now();
    });

    return () => {
      disposed = true;
      void unlistenPromise.then((unlisten) => unlisten());
    };
  }, [active]);

  // 首帧与拖动时立即重绘
  useLayoutEffect(() => {
    paint();
  }, [paint, ratio, dragging, hovered]);

  // 60fps 丝滑攻放阻尼循环（暂停后自动平滑回落归零）
  useEffect(() => {
    if (!active) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    let rafId = 0;
    let lastNow = performance.now();

    const loop = (now: number) => {
      rafId = window.requestAnimationFrame(loop);
      if (document.hidden) {
        lastNow = now;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.004, (now - lastNow) / 1000));
      lastNow = now;

      const target = targetBarsRef.current;
      const smooth = smoothBarsRef.current;
      const playing = uiRef.current.isPlaying && !reducedMotion.matches;
      const stale = now - lastPacketAtRef.current > 240;

      // 极速起峰捕捉瞬态节拍，干脆回落呈现流动山峰
      const riseFactor = 1 - Math.exp(-38 * dt);
      const fallFactor = 1 - Math.exp(-13.5 * dt);

      let anyMoving = false;
      for (let i = 0; i < BAR_COUNT; i++) {
        const goal = playing && !stale ? target[i] : 0;
        const cur = smooth[i];
        const next =
          goal > cur
            ? cur + (goal - cur) * riseFactor
            : cur + (goal - cur) * fallFactor;
        const clamped = next < 0.003 && goal === 0 ? 0 : next;
        if (Math.abs(clamped - cur) > 0.0008) {
          anyMoving = true;
        }
        smooth[i] = clamped;
      }

      if (anyMoving || playing) {
        paint();
      }
    };

    rafId = window.requestAnimationFrame(loop);
    const onResize = () => paint();
    window.addEventListener("resize", onResize);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
    };
  }, [active, paint]);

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
      onPointerLeave={() => setHovered(false)}
      className="relative h-14 w-full cursor-pointer touch-none select-none overflow-visible"
    >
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
