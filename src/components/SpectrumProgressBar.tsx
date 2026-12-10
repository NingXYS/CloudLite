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

const BAR_COUNT = 84;
// Canvas 向左右与底部各留出充足出血边距，确保 00:00 / 100% 处的滑块光晕永不被裁切，同时轨道与时间戳像素对齐
const PAD_X = 12;
const PAD_BOTTOM = 11;
const CHORUS_HIT_PX = 10;
// 静止或暂停时的贴底微光水面高度
const IDLE_BAR_LEVEL = 0.035;
// 超过此毫秒数未收到新 FFT 帧则视为静音/缓冲，平滑回落水面
const SPECTRUM_STALE_MS = 380;

// 预计算边缘柔和收束包络（两端低伏、中间开阔），塑造连绵山峦构图
const EDGE_ENVELOPE = new Float32Array(BAR_COUNT);
for (let i = 0; i < BAR_COUNT; i++) {
  const u = i / Math.max(1, BAR_COUNT - 1);
  EDGE_ENVELOPE[i] = 0.16 + 0.84 * Math.pow(Math.sin(u * Math.PI), 0.48);
}

// 预计算 CAVA Monstercat 风格邻域山坡耦合衰减权重（半径 6 根柱）
const MONSTERCAT_RADIUS = 6;
const MONSTERCAT_DECAY = new Float32Array(MONSTERCAT_RADIUS + 1);
for (let d = 0; d <= MONSTERCAT_RADIUS; d++) {
  MONSTERCAT_DECAY[d] = Math.pow(0.81, d);
}

interface WavePhysicsState {
  // CAVA 风格自动灵敏度（AGC）峰值包络，确保抒情慢歌也能清晰起伏、重低音不削成平墙
  agcPeak: number;
  // 低频鼓点慢速基线与瞬态脉冲，驱动水波相位加速与山峰涌动
  bassAvg: number;
  beatPulse: number;
  wavePhase: number;
  // 中心扩散的鼓点水波涟漪半径（归一化 0..1.4）
  rippleRadius: number;
  rippleStrength: number;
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
 * 将实时 FFT 频段经由「AGC 自适应增益 + 居中交错山峦映射 + 节奏水波调制 + CAVA Monstercat 山坡耦合 + 高斯柔化」
 * 转换为 84 根如水波山峰般连绵起伏的目标高度。
 */
function buildMountainWaveTargets(
  raw: Float32Array,
  rawLen: number,
  dt: number,
  reducedMotion: boolean,
  phys: WavePhysicsState,
  workCoupled: Float32Array,
  outTarget: Float32Array
): void {
  if (rawLen <= 0) {
    outTarget.fill(IDLE_BAR_LEVEL);
    return;
  }

  // 1. 提取低频（鼓点/贝斯）、中频（人声/主旋律）、高频（泛音/镲片）能量与帧峰值
  const bassEnd = Math.max(1, Math.floor(rawLen * 0.18));
  const midEnd = Math.max(bassEnd + 1, Math.floor(rawLen * 0.62));
  let bassSum = 0;
  let midSum = 0;
  let highSum = 0;
  let maxVal = 0;
  let secondMax = 0;

  for (let i = 0; i < rawLen; i++) {
    const v = raw[i];
    if (v > maxVal) {
      secondMax = maxVal;
      maxVal = v;
    } else if (v > secondMax) {
      secondMax = v;
    }
    if (i < bassEnd) {
      bassSum += v;
    } else if (i < midEnd) {
      midSum += v;
    } else {
      highSum += v;
    }
  }

  const bassNow = bassSum / bassEnd;
  const midNow = midSum / Math.max(1, midEnd - bassEnd);
  const highNow = highSum / Math.max(1, rawLen - midEnd);
  const framePeak = maxVal * 0.45 + secondMax * 0.55;

  // 2. CAVA 自动灵敏度（快升慢落），让轻柔段有波纹、强鼓点有层次
  if (framePeak > phys.agcPeak) {
    phys.agcPeak += (framePeak - phys.agcPeak) * (1 - Math.exp(-6.5 * dt));
  } else {
    const floorTarget = Math.max(0.28, framePeak);
    phys.agcPeak += (floorTarget - phys.agcPeak) * (1 - Math.exp(-0.9 * dt));
  }
  const agcGain = Math.max(0.85, Math.min(2.35, 0.88 / Math.max(0.28, phys.agcPeak)));

  // 3. 节奏鼓点瞬态检测，推动水波向前涌动
  phys.bassAvg += (bassNow - phys.bassAvg) * (1 - Math.exp(-3.0 * dt));
  const bassOnset = Math.max(0, bassNow - phys.bassAvg * 1.07);
  const decayedPulse = phys.beatPulse * Math.exp(-8.0 * dt);
  const nextPulse = Math.min(1, Math.max(decayedPulse, bassOnset * 3.6));
  if (bassOnset > 0.065 && phys.rippleStrength < 0.25) {
    phys.rippleRadius = 0.0;
    phys.rippleStrength = Math.min(1, bassOnset * 3.8);
  }
  phys.beatPulse = nextPulse;

  const motionScale = reducedMotion ? 0.35 : 1.0;
  phys.wavePhase += dt * motionScale * (1.85 + phys.beatPulse * 4.4 + midNow * 2.1);
  if (phys.wavePhase > Math.PI * 200) {
    phys.wavePhase -= Math.PI * 200;
  }
  if (phys.rippleStrength > 0.005) {
    phys.rippleRadius += dt * motionScale * 1.35;
    phys.rippleStrength *= Math.exp(-3.2 * dt);
  } else {
    phys.rippleStrength = 0;
  }

  // 4. 居中奇偶交错山峰映射：
  // 中心呈现主峰（低中频主律动），左右两翼分别采奇偶交错的真实频段呈现次级连绵山峰，既有均衡构图又不机械镜像
  const maxBandIdx = Math.max(1, rawLen - 1);
  for (let i = 0; i < BAR_COUNT; i++) {
    const u = i / Math.max(1, BAR_COUNT - 1);
    const distFromCenter = Math.abs(u - 0.5) * 2; // 0 (中心) -> 1 (边缘)
    const sideOffset = u < 0.5 ? 0 : 0.65;

    // 非线性展开：让低频鼓点与人声主频占据更宽阔的中央山体，高频点缀两侧山麓
    const bandPos = Math.pow(distFromCenter, 0.92) * (maxBandIdx - 1) + sideOffset;
    const rawSample = sampleLinear(raw, rawLen, bandPos);
    const agcVal = Math.min(1, rawSample * agcGain);
    let val = agcVal * 0.68 + rawSample * 0.32;

    // 乘性水波起伏调制（静音时 val=0 不会产生虚假抖动；有声时随节奏形成流动水波峰谷）
    const swell1 = Math.sin(u * Math.PI * 3.4 - phys.wavePhase);
    const swell2 = Math.sin(u * Math.PI * 6.8 + phys.wavePhase * 0.68);
    const activeEnergy = Math.min(1, midNow * 0.8 + highNow * 0.4 + phys.beatPulse * 0.6);
    const waveMod = 0.80 + 0.20 * (0.68 * swell1 + 0.32 * swell2) * (0.4 + 0.6 * activeEnergy);
    val *= waveMod;

    // 鼓点触发由中心向两侧扩散的柔和波峰涌起
    if (phys.rippleStrength > 0.01 && val > 0.02) {
      const dr = distFromCenter - phys.rippleRadius;
      const ring = Math.exp(-(dr * dr) / 0.055);
      val += ring * phys.rippleStrength * 0.22 * (0.45 + 0.55 * val);
    }

    // 中央山峰随强鼓点适度抬升呼吸感
    val *= 1 + phys.beatPulse * 0.16 * (1 - 0.45 * distFromCenter);
    // 边缘包络收束，两端自然没入时间轴
    val *= EDGE_ENVELOPE[i];

    // 曲线压缩防顶死，保留峰顶呼吸空间
    const shaped = val <= 0.001 ? IDLE_BAR_LEVEL : Math.min(1, Math.pow(val, 1.06));
    outTarget[i] = Math.max(IDLE_BAR_LEVEL, shaped);
  }

  // 5. CAVA Monstercat 空间山坡耦合：高柱按距离衰减柔和拉起两侧邻柱，消除锯齿尖刺
  workCoupled.set(outTarget);
  for (let i = 0; i < BAR_COUNT; i++) {
    const peak = outTarget[i];
    if (peak <= IDLE_BAR_LEVEL) continue;
    for (let d = 1; d <= MONSTERCAT_RADIUS; d++) {
      const lifted = peak * MONSTERCAT_DECAY[d];
      const left = i - d;
      if (left >= 0 && lifted > workCoupled[left]) {
        workCoupled[left] = lifted;
      }
      const right = i + d;
      if (right < BAR_COUNT && lifted > workCoupled[right]) {
        workCoupled[right] = lifted;
      }
    }
  }

  for (let i = 0; i < BAR_COUNT; i++) {
    // 兼顾山坡丝滑度与独立节奏起伏
    outTarget[i] = workCoupled[i] * 0.60 + outTarget[i] * 0.40;
  }

  // 6. 5 点高斯空间柔化，勾勒流动的水波山脊轮廓
  for (let i = 0; i < BAR_COUNT; i++) {
    const m2 = outTarget[Math.max(0, i - 2)];
    const m1 = outTarget[Math.max(0, i - 1)];
    const c = outTarget[i];
    const p1 = outTarget[Math.min(BAR_COUNT - 1, i + 1)];
    const p2 = outTarget[Math.min(BAR_COUNT - 1, i + 2)];
    workCoupled[i] = Math.min(
      1,
      Math.max(IDLE_BAR_LEVEL, m2 * 0.09 + m1 * 0.22 + c * 0.38 + p1 * 0.22 + p2 * 0.09)
    );
  }
  outTarget.set(workCoupled);
}

/**
 * 使用平滑二次样条（中点贝塞尔）沿山峰顶点绘制水波轮廓路径，避免尖折线与自交过冲。
 */
function traceMountainCrest(
  ctx: CanvasRenderingContext2D,
  xs: Float32Array,
  ys: Float32Array,
  count: number,
  moveToFirst: boolean
): void {
  if (count < 2) return;
  if (moveToFirst) {
    ctx.moveTo(xs[0], ys[0]);
  }
  for (let i = 1; i < count - 1; i++) {
    const midX = (xs[i] + xs[i + 1]) * 0.5;
    const midY = (ys[i] + ys[i + 1]) * 0.5;
    ctx.quadraticCurveTo(xs[i], ys[i], midX, midY);
  }
  ctx.lineTo(xs[count - 1], ys[count - 1]);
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

  const [dragging, setDragging] = useState(false);
  const [dragValue, setDragValue] = useState<number | null>(null);
  const [hovered, setHovered] = useState(false);
  const [committedValue, setCommittedValue] = useState<number | null>(null);
  const [chorus, setChorus] = useState<ChorusSegment[]>([]);
  const [hoveredChorusIdx, setHoveredChorusIdx] = useState<number | null>(null);
  const commitTimerRef = useRef<number | null>(null);

  const safeMax = Math.max(max, 0.001);
  const displayed =
    dragging && dragValue !== null
      ? dragValue
      : committedValue !== null
        ? committedValue
        : value;
  const ratio = Math.max(0, Math.min(1, displayed / safeMax));

  // 实时频谱缓冲与物理状态（全部放在 ref 中，60fps 零 React 重渲染开销）
  const rawSpectrumRef = useRef<Float32Array>(new Float32Array(64));
  const rawSpectrumLenRef = useRef<number>(0);
  const lastSpectrumAtRef = useRef<number>(0);

  const targetBarsRef = useRef<Float32Array>(new Float32Array(BAR_COUNT).fill(IDLE_BAR_LEVEL));
  const smoothBarsRef = useRef<Float32Array>(new Float32Array(BAR_COUNT).fill(IDLE_BAR_LEVEL));
  const fallVelRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));
  const workCoupledRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));
  const crestXsRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));
  const crestYsRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));

  const physRef = useRef<WavePhysicsState>({
    agcPeak: 0.45,
    bassAvg: 0.15,
    beatPulse: 0,
    wavePhase: 0,
    rippleRadius: 1.5,
    rippleStrength: 0,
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

    const {
      ratio: curRatio,
      safeMax: curMax,
      isPlaying: playing,
      dragging: isDrag,
      hovered: isHover,
      hoveredChorusIdx: chorusHover,
    } = uiRef.current;
    const bars = smoothBarsRef.current;
    const crestXs = crestXsRef.current;
    const crestYs = crestYsRef.current;

    const baselineY = height - PAD_BOTTOM;
    const barBottomY = baselineY - 2.2;
    const maxBarHeight = Math.max(20, barBottomY - 4);
    const step = trackWidth / BAR_COUNT;
    const barWidth = Math.max(1.25, Math.min(1.85, step * 0.44));
    const playedWidth = curRatio * trackWidth;
    const headX = PAD_X + playedWidth;

    let peakBar = 0;
    for (let i = 0; i < BAR_COUNT; i++) {
      const v = bars[i];
      if (v > peakBar) peakBar = v;
      const t = (i + 0.5) / BAR_COUNT;
      const cx = PAD_X + t * trackWidth;
      const barH = Math.max(1.4, v * maxBarHeight);
      crestXs[i] = cx;
      crestYs[i] = barBottomY - barH;
    }

    // 1. 半透明水波山峰丝滑剪影与峰脊微光（位于阶梯条背后，增强连续山峦流动感）
    if (peakBar > IDLE_BAR_LEVEL + 0.015) {
      const drawMountainSilhouette = (
        clipX: number,
        clipW: number,
        topAlpha: number,
        ridgeAlpha: number
      ) => {
        if (clipW <= 0.5) return;
        ctx.save();
        ctx.beginPath();
        ctx.rect(clipX, 0, clipW, barBottomY + 1);
        ctx.clip();

        // 填充柔和垂直渐变山体
        ctx.beginPath();
        ctx.moveTo(crestXs[0], barBottomY);
        ctx.lineTo(crestXs[0], crestYs[0]);
        traceMountainCrest(ctx, crestXs, crestYs, BAR_COUNT, false);
        ctx.lineTo(crestXs[BAR_COUNT - 1], barBottomY);
        ctx.closePath();

        const fillGrad = ctx.createLinearGradient(0, barBottomY - maxBarHeight, 0, barBottomY);
        fillGrad.addColorStop(0, `rgba(255, 255, 255, ${topAlpha.toFixed(3)})`);
        fillGrad.addColorStop(1, "rgba(255, 255, 255, 0.008)");
        ctx.fillStyle = fillGrad;
        ctx.fill();

        // 勾勒极细半透明峰脊水波线
        ctx.beginPath();
        traceMountainCrest(ctx, crestXs, crestYs, BAR_COUNT, true);
        ctx.strokeStyle = `rgba(255, 255, 255, ${ridgeAlpha.toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.restore();
      };

      const energyFade = Math.min(1, (peakBar - IDLE_BAR_LEVEL) / 0.22);
      drawMountainSilhouette(
        PAD_X,
        playedWidth,
        0.15 * energyFade,
        0.34 * energyFade
      );
      drawMountainSilhouette(
        headX,
        Math.max(0, trackWidth - playedWidth),
        0.075 * energyFade,
        0.15 * energyFade
      );
    }

    // 2. 绘制 84 根随节奏实时起伏的圆角阶梯条（沿水波山峰轮廓排布）
    const beatBoost = playing ? physRef.current.beatPulse * 0.10 : 0;
    for (let i = 0; i < BAR_COUNT; i++) {
      const v = bars[i];
      const t = (i + 0.5) / BAR_COUNT;
      const x = crestXs[i] - barWidth / 2;
      const y = crestYs[i];
      const barH = barBottomY - y;
      const played = t <= curRatio;

      // 当前播放头附近给予柔和提亮
      const headProximity = playing ? Math.max(0, 1 - Math.abs(t - curRatio) / 0.04) : 0;
      const alpha = played
        ? 0.24 + Math.min(0.74, v * 0.68 + headProximity * 0.14 + beatBoost)
        : 0.11 + Math.min(0.38, v * 0.35 + beatBoost * 0.5);

      ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barH, barWidth / 2);
      ctx.fill();
    }

    // 3. 极细水平进度轨道（与左右时间戳严格对齐）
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
      if (disposed) {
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
      const fallVel = fallVelRef.current;
      const phys = physRef.current;

      if (hasFreshSpectrum) {
        buildMountainWaveTargets(
          rawSpectrumRef.current,
          rawSpectrumLenRef.current,
          dt,
          reducedMotion,
          phys,
          workCoupledRef.current,
          target
        );
      } else {
        // 暂停、缓冲或静音时，目标平滑回落至贴底微光水面
        phys.beatPulse *= Math.exp(-7.0 * dt);
        phys.rippleStrength *= Math.exp(-5.0 * dt);
        target.fill(IDLE_BAR_LEVEL);
      }

      // CAVA 风格快升慢落（Attack + Gravity Release）时间滤波
      const attackFactor = 1 - Math.exp(-22.0 * dt);
      const releaseFactor = 1 - Math.exp(-6.8 * dt);
      let anyMoving = hasFreshSpectrum;

      for (let i = 0; i < BAR_COUNT; i++) {
        const dst = target[i];
        const cur = smooth[i];
        const diff = dst - cur;

        if (diff > 0.001) {
          smooth[i] = cur + diff * attackFactor;
          fallVel[i] = 0;
          anyMoving = true;
        } else if (diff < -0.001) {
          fallVel[i] = Math.min(2.4, fallVel[i] + 3.2 * dt);
          const eased = cur + diff * releaseFactor - fallVel[i] * dt * 0.18;
          smooth[i] = Math.max(dst, eased);
          anyMoving = true;
        } else if (cur !== dst) {
          smooth[i] = dst;
          fallVel[i] = 0;
          anyMoving = true;
        }
      }

      paint();

      // 播放中或尚未完全落回水面时继续下一帧；暂停并彻底静止后自动停表以零 CPU 占用
      if (anyMoving || playing) {
        animRafRef.current = window.requestAnimationFrame(tick);
      } else {
        animRafRef.current = 0;
      }
    };

    const ensureLoop = () => {
      if (disposed || animRafRef.current !== 0) return;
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

    const onResize = () => paint();
    window.addEventListener("resize", onResize);
    ensureLoop();

    return () => {
      disposed = true;
      ensureLoopRef.current = () => {};
      window.removeEventListener("resize", onResize);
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
    physRef.current.agcPeak = 0.45;
    physRef.current.bassAvg = 0.15;
    physRef.current.beatPulse = 0;
    physRef.current.rippleStrength = 0;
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

  // 首帧与交互状态变动时立即重绘
  useLayoutEffect(() => {
    paint();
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
