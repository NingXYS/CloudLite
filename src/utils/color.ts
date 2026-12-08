import { api } from "../api/tauri";
import { coverThumb } from "./image";

function loadImage(src: string, withCors: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    if (withCors) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function isNeteaseImageUrl(url: string): boolean {
  try {
    return new URL(url).hostname.toLowerCase().endsWith(".126.net");
  } catch {
    return false;
  }
}

async function loadThumbForSampling(coverUrl: string): Promise<HTMLImageElement | null> {
  const httpsUrl = coverThumb(coverUrl, 32, 0);
  if (isNeteaseImageUrl(httpsUrl)) {
    try {
      const dataUrl = await api.fetchCoverThumbDataUrl(httpsUrl);
      return await loadImage(dataUrl, false);
    } catch {
      return null;
    }
  }

  return await loadImage(httpsUrl, true);
}

const DEFAULT_SOFT_TINT = "rgb(239, 244, 250)";

export interface LuminousPalette {
  primaryTint: string;
  secondaryTint: string;
  accentHalo: string;
}

const DEFAULT_PALETTE: LuminousPalette = {
  primaryTint: "rgba(253, 226, 232, 0.78)",
  secondaryTint: "rgba(219, 234, 254, 0.72)",
  accentHalo: "rgba(255, 241, 242, 0.85)",
};

/**
 * 从专辑封面极小缩略图提取低饱和高亮度浅色氛围色，用于详情页或卡片背景。
 */
export async function extractSoftLightTint(coverUrl: string): Promise<string> {
  if (!coverUrl) {
    return DEFAULT_SOFT_TINT;
  }

  const img = await loadThumbForSampling(coverUrl);
  if (!img) {
    return DEFAULT_SOFT_TINT;
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return DEFAULT_SOFT_TINT;
    }
    ctx.drawImage(img, 0, 0, 16, 16);
    const { data } = ctx.getImageData(0, 0, 16, 16);
    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      count++;
    }
    if (count === 0) {
      return DEFAULT_SOFT_TINT;
    }
    const softR = Math.round((r / count) * 0.18 + 248 * 0.82);
    const softG = Math.round((g / count) * 0.18 + 249 * 0.82);
    const softB = Math.round((b / count) * 0.18 + 251 * 0.82);
    return `rgb(${softR}, ${softG}, ${softB})`;
  } catch {
    return DEFAULT_SOFT_TINT;
  }
}

/**
 * 提取 3 组晨曦柔彩光斑色，用于全屏详情页漂浮流光氛围。
 */
export async function extractLuminousPalette(coverUrl: string): Promise<LuminousPalette> {
  if (!coverUrl) {
    return DEFAULT_PALETTE;
  }

  const img = await loadThumbForSampling(coverUrl);
  if (!img) {
    return DEFAULT_PALETTE;
  }

  try {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return DEFAULT_PALETTE;
    }
    ctx.drawImage(img, 0, 0, 16, 16);
    const { data } = ctx.getImageData(0, 0, 16, 16);

    const sampleAvg = (startRow: number, endRow: number) => {
      let r = 0;
      let g = 0;
      let b = 0;
      let c = 0;
      for (let y = startRow; y < endRow; y++) {
        for (let x = 0; x < 16; x++) {
          const i = (y * 16 + x) * 4;
          if (data[i + 3] < 128) continue;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          c++;
        }
      }
      if (c === 0) return [245, 232, 238];
      return [
        Math.round((r / c) * 0.32 + 250 * 0.68),
        Math.round((g / c) * 0.32 + 248 * 0.68),
        Math.round((b / c) * 0.32 + 252 * 0.68),
      ];
    };

    const [r1, g1, b1] = sampleAvg(0, 8);
    const [r2, g2, b2] = sampleAvg(8, 16);
    const [r3, g3, b3] = sampleAvg(4, 12);

    return {
      primaryTint: `rgba(${r1}, ${g1}, ${b1}, 0.82)`,
      secondaryTint: `rgba(${r2}, ${g2}, ${b2}, 0.74)`,
      accentHalo: `rgba(${r3}, ${g3}, ${b3}, 0.85)`,
    };
  } catch {
    return DEFAULT_PALETTE;
  }
}

export interface CardMoodColor {
  rgb: [number, number, number];
  solid: string;
  gradientTop: string;
  gradientSoft: string;
  gradientMid: string;
}

export const DEFAULT_CARD_MOOD_COLOR: CardMoodColor = {
  rgb: [48, 54, 66],
  solid: "rgb(48, 54, 66)",
  gradientTop: "rgba(48, 54, 66, 0)",
  gradientSoft: "rgba(48, 54, 66, 0.52)",
  gradientMid: "rgba(48, 54, 66, 0.94)",
};

const cardMoodCache = new Map<string, CardMoodColor>();
const pendingMoodMap = new Map<string, Promise<CardMoodColor>>();
const MAX_MOOD_CONCURRENCY = 2;
let activeMoodCount = 0;
const moodTaskQueue: Array<() => void> = [];
let sharedMoodCanvas: HTMLCanvasElement | null = null;

function getSharedMoodContext(): CanvasRenderingContext2D | null {
  if (!sharedMoodCanvas) {
    sharedMoodCanvas = document.createElement("canvas");
    sharedMoodCanvas.width = 16;
    sharedMoodCanvas.height = 16;
  }
  return sharedMoodCanvas.getContext("2d", { willReadFrequently: true });
}

function runMoodQueued<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const exec = () => {
      activeMoodCount++;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeMoodCount--;
          const next = moodTaskQueue.shift();
          if (next) next();
        });
    };
    if (activeMoodCount < MAX_MOOD_CONCURRENCY) {
      exec();
    } else {
      moodTaskQueue.push(exec);
    }
  });
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function srgbLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * srgbLinear(r) + 0.7152 * srgbLinear(g) + 0.0722 * srgbLinear(b);
}

export function getCachedCardMoodColor(coverUrl: string): CardMoodColor | null {
  if (!coverUrl) return null;
  return cardMoodCache.get(coverThumb(coverUrl, 32)) ?? null;
}

export function extractCardMoodColor(coverUrl: string): Promise<CardMoodColor> {
  if (!coverUrl) {
    return Promise.resolve(DEFAULT_CARD_MOOD_COLOR);
  }
  const thumb = coverThumb(coverUrl, 32);
  const cached = cardMoodCache.get(thumb);
  if (cached) {
    return Promise.resolve(cached);
  }
  const inflight = pendingMoodMap.get(thumb);
  if (inflight) {
    return inflight;
  }

  const promise = runMoodQueued(async () => {
    const img = await loadThumbForSampling(coverUrl);
    if (!img) {
      return DEFAULT_CARD_MOOD_COLOR;
    }

    try {
      const ctx = getSharedMoodContext();
      if (!ctx) {
        return DEFAULT_CARD_MOOD_COLOR;
      }
      ctx.clearRect(0, 0, 16, 16);
      ctx.drawImage(img, 0, 0, 16, 16);
      const { data } = ctx.getImageData(0, 0, 16, 16);

      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let weightSum = 0;

      for (let y = 4; y < 16; y++) {
        const rowWeight = y >= 8 ? 1.6 : 0.8;
        for (let x = 0; x < 16; x++) {
          const i = (y * 16 + x) * 4;
          if (data[i + 3] < 128) continue;
          const pr = data[i];
          const pg = data[i + 1];
          const pb = data[i + 2];
          const [, s, l] = rgbToHsl(pr, pg, pb);
          const chromaWeight = 0.55 + s * 1.4;
          const extremeWeight = l > 0.92 || l < 0.06 ? 0.35 : 1.0;
          const w = rowWeight * chromaWeight * extremeWeight;
          rSum += pr * w;
          gSum += pg * w;
          bSum += pb * w;
          weightSum += w;
        }
      }

      if (weightSum === 0) {
        return DEFAULT_CARD_MOOD_COLOR;
      }

      const [h, s, l] = rgbToHsl(
        rSum / weightSum,
        gSum / weightSum,
        bSum / weightSum
      );
      const normS = s < 0.08 ? s : Math.min(0.62, s * 1.08);
      let targetL = Math.max(0.22, Math.min(0.56, l * 0.85 + 0.06));
      let [mr, mg, mb] = hslToRgb(h, normS, targetL);

      for (let iter = 0; iter < 12; iter++) {
        if (relativeLuminance(mr, mg, mb) <= 0.22 || targetL <= 0.20) {
          break;
        }
        targetL = Math.max(0.20, targetL - 0.03);
        [mr, mg, mb] = hslToRgb(h, normS, targetL);
      }

      const mood: CardMoodColor = {
        rgb: [mr, mg, mb],
        solid: `rgb(${mr}, ${mg}, ${mb})`,
        gradientTop: `rgba(${mr}, ${mg}, ${mb}, 0)`,
        gradientSoft: `rgba(${mr}, ${mg}, ${mb}, 0.52)`,
        gradientMid: `rgba(${mr}, ${mg}, ${mb}, 0.94)`,
      };
      cardMoodCache.set(thumb, mood);
      return mood;
    } catch {
      return DEFAULT_CARD_MOOD_COLOR;
    }
  }).finally(() => {
    pendingMoodMap.delete(thumb);
  });

  pendingMoodMap.set(thumb, promise);
  return promise;
}
