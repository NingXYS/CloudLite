import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ImmersiveTheme } from "../utils/color";
import { coverThumb } from "../utils/image";

export type BackdropMode = "fluid" | "fluid-static" | "blur";

interface FluidBackdropProps {
  mode: BackdropMode;
  coverUrl: string;
  theme: ImmersiveTheme;
  active: boolean;
}

const STAMP_SIZE = 144;
const TARGET_FPS = 30;
const FRAME_INTERVAL_MS = 1000 / TARGET_FPS;
const CROSSFADE_MS = 720;

function createRadialStamp(color: string): HTMLCanvasElement {
  const tile = document.createElement("canvas");
  tile.width = STAMP_SIZE;
  tile.height = STAMP_SIZE;
  const ctx = tile.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(
      STAMP_SIZE / 2,
      STAMP_SIZE / 2,
      0,
      STAMP_SIZE / 2,
      STAMP_SIZE / 2,
      STAMP_SIZE / 2
    );
    grad.addColorStop(0, color);
    grad.addColorStop(0.32, color);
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
    const x = width * (0.5 + 0.45 * Math.cos(px));
    const y = height * (0.5 + 0.43 * Math.sin(py));
    const radius = extent * (0.62 + 0.1 * Math.sin(py + 0.7));

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.48 * Math.sin(px * 0.65 + i));
    ctx.scale(1.28, 0.78 + 0.12 * Math.sin(py));
    ctx.drawImage(stamps[i], -radius, -radius, radius * 2, radius * 2);
    ctx.restore();
  }
}

export function FluidBackdrop({ mode, coverUrl, theme, active }: FluidBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const currentStampsRef = useRef<HTMLCanvasElement[]>([]);
  const prevStampsRef = useRef<HTMLCanvasElement[]>([]);
  const currentBaseRef = useRef<string>(theme.baseColor);
  const prevBaseRef = useRef<string>(theme.baseColor);
  const fadeStartRef = useRef<number>(0);
  const phaseRef = useRef<number>(0);
  const dirtyRef = useRef<boolean>(true);

  // 双缓冲模糊封面（用于 blur 模式切歌平滑过渡）
  const [blurLayers, setBlurLayers] = useState<[string, string]>([coverUrl, ""]);
  const [blurSlot, setBlurSlot] = useState<0 | 1>(0);

  useEffect(() => {
    if (!coverUrl) return;
    setBlurSlot((prev) => {
      const next: 0 | 1 = prev === 0 ? 1 : 0;
      setBlurLayers((layers) =>
        next === 0 ? [coverUrl, layers[1]] : [layers[0], coverUrl]
      );
      return next;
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
  }, [theme]);

  useEffect(() => {
    dirtyRef.current = true;
  }, [mode, active]);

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
      const edge = 384;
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

    // 首帧同步绘制，避免打开播放页瞬间出现黑屏或空白闪烁
    syncCanvasSize();
    if (currentStampsRef.current.length === 0) {
      currentStampsRef.current = theme.fluidColors.map(createRadialStamp);
      currentBaseRef.current = theme.baseColor;
    }
    paintCanvas(performance.now(), false);

    window.addEventListener("resize", syncCanvasSize);

    const renderFrame = (now: number) => {
      rafId = window.requestAnimationFrame(renderFrame);
      if (document.hidden) return;

      const moving = mode === "fluid" && !reducedMotion.matches;
      const fading =
        prevStampsRef.current.length > 0 && now - fadeStartRef.current < CROSSFADE_MS;

      if (!dirtyRef.current && !fading && !moving) return;
      if (!dirtyRef.current && now + 0.5 < nextTickTime) return;

      nextTickTime =
        nextTickTime > now - FRAME_INTERVAL_MS
          ? nextTickTime + FRAME_INTERVAL_MS
          : now + FRAME_INTERVAL_MS;

      paintCanvas(now, moving);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", syncCanvasSize);
    };
    // theme 已通过上方 effect 同步进 ref，此处仅在激活或切换模式时重建循环
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mode]);

  const blurSrc0 = blurLayers[0] ? coverThumb(blurLayers[0], 240) : "";
  const blurSrc1 = blurLayers[1] ? coverThumb(blurLayers[1], 240) : "";

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ backgroundColor: "var(--np-base)" }}
    >
      {mode !== "blur" ? (
        <canvas
          ref={canvasRef}
          className="absolute -inset-20 h-[calc(100%+160px)] w-[calc(100%+160px)] block"
          style={{ filter: "blur(26px) saturate(1.16)" }}
        />
      ) : (
        <>
          {blurSrc0 && (
            <img
              src={blurSrc0}
              alt=""
              referrerPolicy="no-referrer"
              className={`absolute -inset-12 h-[calc(100%+96px)] w-[calc(100%+96px)] object-cover transition-opacity duration-700 ease-out ${
                blurSlot === 0 ? "opacity-100" : "opacity-0"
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
                blurSlot === 1 ? "opacity-100" : "opacity-0"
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
