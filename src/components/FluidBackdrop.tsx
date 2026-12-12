import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ImmersiveTheme } from "../utils/color";
import { coverThumb } from "../utils/image";

export type BackdropMode = "fluid" | "fluid-static" | "blur";

interface FluidBackdropProps {
  mode: BackdropMode;
  coverUrl: string;
  theme: ImmersiveTheme;
  active: boolean;
  isPlaying?: boolean;
}

const STAMP_SIZE = 128;
const TARGET_FPS = 30;
const FRAME_INTERVAL_MS = 1000 / TARGET_FPS;
const CROSSFADE_MS = 720;

function withAlpha(rgbColor: string, alpha: number): string {
  const m = rgbColor.match(/\d+/g);
  if (!m || m.length < 3) return rgbColor;
  return `rgba(${m[0]}, ${m[1]}, ${m[2]}, ${alpha})`;
}

function createRadialStamp(color: string): HTMLCanvasElement {
  const tile = document.createElement("canvas");
  tile.width = STAMP_SIZE;
  tile.height = STAMP_SIZE;
  const ctx = tile.getContext("2d");
  if (ctx) {
    // 预烘焙柔和的高斯感径向衰减，配合 GPU 双线性放大彻底免除全屏 CSS filter: blur(26px) 重绘开销
    const grad = ctx.createRadialGradient(
      STAMP_SIZE / 2,
      STAMP_SIZE / 2,
      0,
      STAMP_SIZE / 2,
      STAMP_SIZE / 2,
      STAMP_SIZE / 2
    );
    grad.addColorStop(0, color);
    grad.addColorStop(0.24, withAlpha(color, 0.88));
    grad.addColorStop(0.56, withAlpha(color, 0.38));
    grad.addColorStop(0.82, withAlpha(color, 0.1));
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, STAMP_SIZE, STAMP_SIZE);
  }
  return tile;
}

function drawStampsLayer(
  ctx: CanvasRenderingContext2D,
  stamps: HTMLCanvasElement[],
  width: number,
  height: number,
  phase: number,
  alpha: number
) {
  if (alpha <= 0.002 || stamps.length === 0) return;
  const extent = Math.max(width, height);
  ctx.globalAlpha = alpha;
  for (let i = 0; i < stamps.length; i++) {
    const px = phase * (0.12 + i * 0.015) + i * 2.38;
    const py = phase * (0.105 + i * 0.011) + i * 1.69;
    const x = width * (0.5 + 0.44 * Math.cos(px));
    const y = height * (0.5 + 0.42 * Math.sin(py));
    const radius = extent * (0.72 + 0.1 * Math.sin(py + 0.7));

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.48 * Math.sin(px * 0.65 + i));
    ctx.scale(1.28, 0.8 + 0.12 * Math.sin(py));
    ctx.drawImage(stamps[i], -radius, -radius, radius * 2, radius * 2);
    ctx.restore();
  }
}

export function FluidBackdrop({
  mode,
  coverUrl,
  theme,
  active,
  isPlaying = true,
}: FluidBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const currentStampsRef = useRef<HTMLCanvasElement[]>([]);
  const prevStampsRef = useRef<HTMLCanvasElement[]>([]);
  const currentBaseRef = useRef<string>(theme.baseColor);
  const prevBaseRef = useRef<string>(theme.baseColor);
  const fadeStartRef = useRef<number>(0);
  const phaseRef = useRef<number>(0);
  const dirtyRef = useRef<boolean>(true);
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const ensureLoopRef = useRef<() => void>(() => {});

  // 双缓冲模糊封面（单一状态对象，StrictMode 安全）
  const [blurState, setBlurState] = useState<{
    slot: 0 | 1;
    layers: [string, string];
  }>(() => ({ slot: 0, layers: [coverUrl, ""] }));

  useEffect(() => {
    if (!coverUrl) return;
    setBlurState((prev) => {
      if (prev.layers[prev.slot] === coverUrl) return prev;
      const nextSlot: 0 | 1 = prev.slot === 0 ? 1 : 0;
      const nextLayers: [string, string] =
        nextSlot === 0 ? [coverUrl, prev.layers[1]] : [prev.layers[0], coverUrl];
      return { slot: nextSlot, layers: nextLayers };
    });
  }, [coverUrl]);

  // 主题变化时重建 5 色径向光斑贴图并触发 720ms 液态交叉淡入
  useEffect(() => {
    const nextStamps = theme.fluidColors.map(createRadialStamp);
    if (currentStampsRef.current.length > 0) {
      prevStampsRef.current = currentStampsRef.current;
      prevBaseRef.current = currentBaseRef.current;
      fadeStartRef.current = performance.now();
    } else {
      prevStampsRef.current = [];
      fadeStartRef.current = 0;
    }
    currentStampsRef.current = nextStamps;
    currentBaseRef.current = theme.baseColor;
    dirtyRef.current = true;
    ensureLoopRef.current();
  }, [theme]);

  useEffect(() => {
    dirtyRef.current = true;
    ensureLoopRef.current();
  }, [mode, active, isPlaying]);

  useLayoutEffect(() => {
    if (!active || mode === "blur") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let rafId = 0;
    let lastFrameTime = 0;
    let nextTickTime = 0;

    const syncCanvasSize = () => {
      const edge = 256;
      const ratio = window.innerWidth / Math.max(1, window.innerHeight);
      const w = ratio >= 1 ? edge : Math.max(128, Math.round(edge * ratio));
      const h = ratio >= 1 ? Math.max(128, Math.round(edge / ratio)) : edge;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        dirtyRef.current = true;
      }
    };

    const paintCanvas = (now: number, moving: boolean) => {
      const fading =
        prevStampsRef.current.length > 0 && now - fadeStartRef.current < CROSSFADE_MS;

      if (moving && lastFrameTime > 0) {
        phaseRef.current += Math.min(400, now - lastFrameTime) / 1000;
      }
      lastFrameTime = now;
      dirtyRef.current = false;

      const w = canvas.width;
      const h = canvas.height;
      const phase = phaseRef.current;

      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;

      if (fading) {
        const rawT = Math.max(0, Math.min(1, (now - fadeStartRef.current) / CROSSFADE_MS));
        const eased = rawT * rawT * (3 - 2 * rawT);

        ctx.fillStyle = prevBaseRef.current;
        ctx.fillRect(0, 0, w, h);
        drawStampsLayer(ctx, prevStampsRef.current, w, h, phase, 1 - eased);

        ctx.globalAlpha = eased;
        ctx.fillStyle = currentBaseRef.current;
        ctx.fillRect(0, 0, w, h);
        drawStampsLayer(ctx, currentStampsRef.current, w, h, phase, eased);
        ctx.globalAlpha = 1;
      } else {
        prevStampsRef.current = [];
        ctx.fillStyle = currentBaseRef.current;
        ctx.fillRect(0, 0, w, h);
        drawStampsLayer(ctx, currentStampsRef.current, w, h, phase, 1);
      }
    };

    const renderFrame = (now: number) => {
      rafId = 0;
      if (document.hidden) {
        lastFrameTime = 0;
        return;
      }

      const moving = mode === "fluid" && isPlayingRef.current && !reducedMotion.matches;
      const fading =
        prevStampsRef.current.length > 0 && now - fadeStartRef.current < CROSSFADE_MS;

      if (!dirtyRef.current && !fading && !moving) {
        lastFrameTime = 0;
        return;
      }

      if (dirtyRef.current || now + 0.5 >= nextTickTime) {
        nextTickTime =
          nextTickTime > now - FRAME_INTERVAL_MS
            ? nextTickTime + FRAME_INTERVAL_MS
            : now + FRAME_INTERVAL_MS;
        paintCanvas(now, moving);
      }

      const stillFading =
        prevStampsRef.current.length > 0 && now - fadeStartRef.current < CROSSFADE_MS;
      if (moving || stillFading) {
        rafId = window.requestAnimationFrame(renderFrame);
      } else {
        lastFrameTime = 0;
      }
    };

    const ensureLoop = () => {
      if (rafId !== 0 || document.hidden) return;
      const now = performance.now();
      const moving = mode === "fluid" && isPlayingRef.current && !reducedMotion.matches;
      const fading =
        prevStampsRef.current.length > 0 && now - fadeStartRef.current < CROSSFADE_MS;
      if (!dirtyRef.current && !moving && !fading) return;
      lastFrameTime = now;
      nextTickTime = now;
      rafId = window.requestAnimationFrame(renderFrame);
    };
    ensureLoopRef.current = ensureLoop;

    const onResize = () => {
      syncCanvasSize();
      ensureLoop();
    };
    const onVisibility = () => {
      if (document.hidden) {
        if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        lastFrameTime = 0;
      } else {
        dirtyRef.current = true;
        ensureLoop();
      }
    };

    // 首帧同步绘制，避免打开播放页瞬间出现黑屏或空白闪烁
    syncCanvasSize();
    if (currentStampsRef.current.length === 0) {
      currentStampsRef.current = theme.fluidColors.map(createRadialStamp);
      currentBaseRef.current = theme.baseColor;
    }
    paintCanvas(performance.now(), false);
    ensureLoop();

    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      ensureLoopRef.current = () => {};
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // theme 已通过上方 effect 同步进 ref，此处仅在激活或切换模式时重建循环
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode]);

  const blurSrc0 = blurState.layers[0] ? coverThumb(blurState.layers[0], 240) : "";
  const blurSrc1 = blurState.layers[1] ? coverThumb(blurState.layers[1], 240) : "";

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ backgroundColor: "var(--np-base)" }}
    >
      {mode !== "blur" ? (
        <canvas
          ref={canvasRef}
          className="absolute inset-0 block h-full w-full"
          style={{ filter: "saturate(1.18)" }}
        />
      ) : (
        <>
          {blurSrc0 && (
            <img
              src={blurSrc0}
              alt=""
              referrerPolicy="no-referrer"
              className={`absolute -inset-12 h-[calc(100%+96px)] w-[calc(100%+96px)] object-cover transition-opacity duration-700 ease-out ${
                blurState.slot === 0 ? "opacity-100" : "opacity-0"
              }`}
              style={{ filter: "blur(58px) saturate(1.38) brightness(0.66)" }}
            />
          )}
          {blurSrc1 && (
            <img
              src={blurSrc1}
              alt=""
              referrerPolicy="no-referrer"
              className={`absolute -inset-12 h-[calc(100%+96px)] w-[calc(100%+96px)] object-cover transition-opacity duration-700 ease-out ${
                blurState.slot === 1 ? "opacity-100" : "opacity-0"
              }`}
              style={{ filter: "blur(58px) saturate(1.38) brightness(0.66)" }}
            />
          )}
        </>
      )}

      {/* 极轻暗角柔光层，确保边角与高光区域对比度始终稳定 */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse at 30% 40%, rgba(0,0,0,0.06), rgba(0,0,0,0.28) 100%)",
        }}
      />
    </div>
  );
}
