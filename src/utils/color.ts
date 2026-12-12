import { api } from "../api/tauri";
import { coverThumbDirect } from "./image";

function loadImage(src: string, withCors: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    if (withCors) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => {
      img.onload = null;
      img.onerror = null;
      resolve(img);
    };
    img.onerror = () => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    };
    img.src = src;
  });
}

function lruSet<K, V>(map: Map<K, V>, key: K, value: V, limit: number): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function lruGet<K, V>(map: Map<K, V>, key: K): V | undefined {
  const value = map.get(key);
  if (value !== undefined) {
    map.delete(key);
    map.set(key, value);
  }
  return value;
}

function isNeteaseImageUrl(url: string): boolean {
  try {
    return new URL(url).hostname.toLowerCase().endsWith(".126.net");
  } catch {
    return false;
  }
}

async function loadThumbForSampling(
  coverUrl: string,
  size = 64
): Promise<HTMLImageElement | null> {
  const httpsUrl = coverThumbDirect(coverUrl, size, 0);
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

const MAX_LUMINOUS_CACHE = 64;
const luminousPaletteCache = new Map<string, LuminousPalette>();
const pendingLuminousMap = new Map<string, Promise<LuminousPalette>>();

/**
 * 提取 3 组晨曦柔彩光斑色，用于详情页漂浮流光氛围。
 */
export function extractLuminousPalette(coverUrl: string): Promise<LuminousPalette> {
  if (!coverUrl) {
    return Promise.resolve(DEFAULT_PALETTE);
  }
  const cached = lruGet(luminousPaletteCache, coverUrl);
  if (cached) {
    return Promise.resolve(cached);
  }
  const inflight = pendingLuminousMap.get(coverUrl);
  if (inflight) {
    return inflight;
  }

  const promise = (async () => {
    const img = await loadThumbForSampling(coverUrl);
    if (!img) {
      return DEFAULT_PALETTE;
    }

    try {
      const ctx = getSharedMoodContext();
      if (!ctx) {
        return DEFAULT_PALETTE;
      }
      ctx.clearRect(0, 0, 16, 16);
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

      const palette: LuminousPalette = {
        primaryTint: `rgba(${r1}, ${g1}, ${b1}, 0.82)`,
        secondaryTint: `rgba(${r2}, ${g2}, ${b2}, 0.74)`,
        accentHalo: `rgba(${r3}, ${g3}, ${b3}, 0.85)`,
      };
      lruSet(luminousPaletteCache, coverUrl, palette, MAX_LUMINOUS_CACHE);
      return palette;
    } catch {
      return DEFAULT_PALETTE;
    }
  })().finally(() => {
    pendingLuminousMap.delete(coverUrl);
  });

  pendingLuminousMap.set(coverUrl, promise);
  return promise;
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

const MAX_CARD_MOOD_CACHE = 200;
const cardMoodCache = new Map<string, CardMoodColor>();
const pendingMoodMap = new Map<string, Promise<CardMoodColor>>();
const MAX_MOOD_CONCURRENCY = 6;
let activeMoodCount = 0;
const moodTaskQueue: Array<() => void> = [];
let sharedMoodCanvas: HTMLCanvasElement | null = null;
let sharedImmersiveCanvas: HTMLCanvasElement | null = null;

function getSharedMoodContext(): CanvasRenderingContext2D | null {
  if (!sharedMoodCanvas) {
    sharedMoodCanvas = document.createElement("canvas");
    sharedMoodCanvas.width = 16;
    sharedMoodCanvas.height = 16;
  }
  return sharedMoodCanvas.getContext("2d", { willReadFrequently: true });
}

function getSharedImmersiveContext(): CanvasRenderingContext2D | null {
  if (!sharedImmersiveCanvas) {
    sharedImmersiveCanvas = document.createElement("canvas");
    sharedImmersiveCanvas.width = 48;
    sharedImmersiveCanvas.height = 48;
  }
  return sharedImmersiveCanvas.getContext("2d", { willReadFrequently: true });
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
  return lruGet(cardMoodCache, coverThumbDirect(coverUrl, 64)) ?? null;
}

export function extractCardMoodColor(coverUrl: string): Promise<CardMoodColor> {
  if (!coverUrl) {
    return Promise.resolve(DEFAULT_CARD_MOOD_COLOR);
  }
  const thumb = coverThumbDirect(coverUrl, 64);
  const cached = lruGet(cardMoodCache, thumb);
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
      lruSet(cardMoodCache, thumb, mood, MAX_CARD_MOOD_CACHE);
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

export interface ImmersiveTheme {
  baseColor: string;
  fluidColors: string[];
  cssVars: Record<string, string>;
}

type Rgb = [number, number, number];

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function mixRgb(rgb: Rgb, target: number, amount: number): Rgb {
  return [
    Math.round(rgb[0] * (1 - amount) + target * amount),
    Math.round(rgb[1] * (1 - amount) + target * amount),
    Math.round(rgb[2] * (1 - amount) + target * amount),
  ];
}

function formatRgb(rgb: Rgb, alpha?: number): string {
  if (alpha === undefined) {
    return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
  }
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

function contrastRatio(lumA: number, lumB: number): number {
  const hi = Math.max(lumA, lumB);
  const lo = Math.min(lumA, lumB);
  return (hi + 0.05) / (lo + 0.05);
}

function buildImmersiveTheme(columnSamples: Rgb[], fluidSwatches: Rgb[]): ImmersiveTheme {
  const meanTint: Rgb = [
    columnSamples.reduce((s, c) => s + c[0], 0) / columnSamples.length,
    columnSamples.reduce((s, c) => s + c[1], 0) / columnSamples.length,
    columnSamples.reduce((s, c) => s + c[2], 0) / columnSamples.length,
  ];

  // 选取色度最鲜明的一组作为强调色基础；纯灰封面维持中性银白
  const chroma = (rgb: Rgb) => Math.max(rgb[0], rgb[1], rgb[2]) - Math.min(rgb[0], rgb[1], rgb[2]);
  const vividSwatch = columnSamples.reduce(
    (best, cur) => (chroma(cur) > chroma(best) ? cur : best),
    columnSamples[0]
  );
  const [h, s] = rgbToHsl(vividSwatch[0], vividSwatch[1], vividSwatch[2]);
  let accentInk: Rgb =
    chroma(vividSwatch) < 15 || s < 0.12
      ? [226, 228, 232]
      : hslToRgb(h, clampNum(s * 0.88, 0.44, 0.76), 0.77);

  const fg = mixRgb(meanTint, 255, 0.96);
  const base = mixRgb(meanTint, 0, 0.30);

  // WCAG 4.5:1 对比度迭代校准，保证高亮或特殊色调封面下文本依然清晰
  const baseLum = relativeLuminance(base[0], base[1], base[2]);
  for (let i = 0; i < 16; i++) {
    const blended: Rgb = [
      accentInk[0] * 0.86 + base[0] * 0.14,
      accentInk[1] * 0.86 + base[1] * 0.14,
      accentInk[2] * 0.86 + base[2] * 0.14,
    ];
    const textLum = relativeLuminance(blended[0], blended[1], blended[2]);
    if (contrastRatio(textLum, baseLum) >= 4.5) {
      break;
    }
    accentInk = mixRgb(accentInk, 255, 0.08);
  }

  const surface = mixRgb(meanTint, 0, 0.72);
  const selectedInk = mixRgb(meanTint, 0, 0.68);
  const inset = mixRgb(meanTint, 0, 0.84);

  const fluidColors = fluidSwatches.map((rgb) => formatRgb(rgb));
  const baseColor = formatRgb(base);

  return {
    baseColor,
    fluidColors,
    cssVars: {
      "--np-base": baseColor,
      "--np-grad-a": formatRgb(columnSamples[0]),
      "--np-grad-b": formatRgb(columnSamples[1]),
      "--np-grad-c": formatRgb(columnSamples[2]),
      "--np-fg": formatRgb(fg),
      "--np-accent": formatRgb(accentInk),
      "--np-muted": formatRgb(accentInk, 0.84),
      "--np-idle": formatRgb(accentInk, 0.42),
      "--np-near": formatRgb(accentInk, 0.66),
      "--np-unlit": formatRgb(fg, 0.42),
      "--np-surface": formatRgb(surface, 0.90),
      "--np-surface-soft": formatRgb(surface, 0.56),
      "--np-inset": formatRgb(inset, 0.36),
      "--np-hover": formatRgb(accentInk, 0.15),
      "--np-track": formatRgb(accentInk, 0.28),
      "--np-selected": formatRgb(accentInk, 0.94),
      "--np-selected-ink": formatRgb(selectedInk),
      "--np-grip": formatRgb(accentInk, 0.44),
      "--np-focus": formatRgb(accentInk, 0.38),
      "--np-border": formatRgb(fg, 0.13),
      "--np-word-halo": formatRgb(fg, 0.36),
    },
  };
}

export const DEFAULT_IMMERSIVE_THEME: ImmersiveTheme = buildImmersiveTheme(
  [
    [54, 62, 78],
    [66, 74, 92],
    [38, 44, 58],
  ],
  [
    [38, 45, 62],
    [76, 88, 114],
    [48, 62, 86],
    [62, 54, 84],
    [32, 38, 52],
  ]
);

const MAX_IMMERSIVE_THEME_CACHE = 64;
const immersiveThemeCache = new Map<string, ImmersiveTheme>();
const pendingImmersiveMap = new Map<string, Promise<ImmersiveTheme>>();

export function getCachedImmersiveTheme(coverUrl: string): ImmersiveTheme | null {
  if (!coverUrl) return null;
  return lruGet(immersiveThemeCache, coverUrl) ?? null;
}

/**
 * 从专辑封面提取深色沉浸式自适应配色与 5 色流体光斑色板。
 */
export function extractImmersiveTheme(coverUrl: string): Promise<ImmersiveTheme> {
  if (!coverUrl) return Promise.resolve(DEFAULT_IMMERSIVE_THEME);
  const cached = lruGet(immersiveThemeCache, coverUrl);
  if (cached) return Promise.resolve(cached);
  const inflight = pendingImmersiveMap.get(coverUrl);
  if (inflight) return inflight;

  const promise = (async () => {
    const img = await loadThumbForSampling(coverUrl, 48);
    if (!img) return DEFAULT_IMMERSIVE_THEME;

    try {
      const ctx = getSharedImmersiveContext();
      if (!ctx) return DEFAULT_IMMERSIVE_THEME;

      ctx.clearRect(0, 0, 48, 48);
      ctx.drawImage(img, 0, 0, 48, 48);
      const pixels = ctx.getImageData(0, 0, 48, 48).data;

      // 1. 按左/中/右三列进行饱和度加权取样，生成深色主题主色调
      const columnSamples: Rgb[] = [];
      const colSat = [1.65, 0.85, 1.2];
      const colShade = [0.84, 0.88, 0.66];
      const colBias = [4, 8, 14];

      for (let col = 0; col < 3; col++) {
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let wSum = 0;
        for (let y = 0; y < 48; y += 2) {
          for (let x = col * 16; x < (col + 1) * 16; x += 2) {
            const i = (y * 48 + x) * 4;
            if (pixels[i + 3] < 128) continue;
            const r = pixels[i];
            const g = pixels[i + 1];
            const b = pixels[i + 2];
            const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
            const w = 0.16 + sat * 3.4;
            rSum += r * w;
            gSum += g * w;
            bSum += b * w;
            wSum += w;
          }
        }
        if (wSum === 0) {
          columnSamples.push([54, 62, 78]);
          continue;
        }
        const avg: Rgb = [rSum / wSum, gSum / wSum, bSum / wSum];
        const mid = (Math.min(...avg) + Math.max(...avg)) / 2;
        const adjusted: Rgb = [
          clampNum((mid + (avg[0] - mid) * colSat[col]) * colShade[col] + colBias[0], 6, 224),
          clampNum((mid + (avg[1] - mid) * colSat[col]) * colShade[col] + colBias[1], 6, 224),
          clampNum((mid + (avg[2] - mid) * colSat[col]) * colShade[col] + colBias[2], 6, 224),
        ];
        const luma = 0.2126 * adjusted[0] + 0.7152 * adjusted[1] + 0.0722 * adjusted[2];
        const capScale = Math.min(1, 112 / Math.max(1, luma));
        columnSamples.push([
          Math.round(adjusted[0] * capScale),
          Math.round(adjusted[1] * capScale),
          Math.round(adjusted[2] * capScale),
        ]);
      }

      // 2. 6x6 局部网格采样，按暗部/亮部锚点 + 最大色差贪心挑选 5 个流体光斑色
      const tiles: Rgb[] = [];
      for (let gy = 0; gy < 48; gy += 8) {
        for (let gx = 0; gx < 48; gx += 8) {
          let r = 0;
          let g = 0;
          let b = 0;
          for (let dy = 0; dy < 8; dy++) {
            for (let dx = 0; dx < 8; dx++) {
              const k = ((gy + dy) * 48 + (gx + dx)) * 4;
              r += pixels[k];
              g += pixels[k + 1];
              b += pixels[k + 2];
            }
          }
          tiles.push([r / 64, g / 64, b / 64]);
        }
      }

      const lumaOf = (rgb: Rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
      tiles.sort((a, b) => lumaOf(a) - lumaOf(b));
      const chosen: Rgb[] = [tiles[4], tiles[28]];
      while (chosen.length < 5) {
        let bestTile = tiles[0];
        let bestDist = -1;
        for (const t of tiles) {
          let minDist = Infinity;
          for (const p of chosen) {
            const d = (t[0] - p[0]) ** 2 + (t[1] - p[1]) ** 2 + (t[2] - p[2]) ** 2;
            if (d < minDist) minDist = d;
          }
          if (minDist > bestDist) {
            bestDist = minDist;
            bestTile = t;
          }
        }
        chosen.push(bestTile);
      }

      const fluidSwatches: Rgb[] = chosen.map((rgb) => {
        const luma = lumaOf(rgb);
        const gain = Math.min(0.92, 132 / Math.max(1, luma));
        return [
          Math.round(clampNum(8 + (luma + 1.15 * (rgb[0] - luma)) * gain, 0, 240)),
          Math.round(clampNum(8 + (luma + 1.15 * (rgb[1] - luma)) * gain, 0, 240)),
          Math.round(clampNum(8 + (luma + 1.15 * (rgb[2] - luma)) * gain, 0, 240)),
        ];
      });

      const theme = buildImmersiveTheme(columnSamples, fluidSwatches);
      lruSet(immersiveThemeCache, coverUrl, theme, MAX_IMMERSIVE_THEME_CACHE);
      return theme;
    } catch {
      return DEFAULT_IMMERSIVE_THEME;
    }
  })().finally(() => {
    pendingImmersiveMap.delete(coverUrl);
  });

  pendingImmersiveMap.set(coverUrl, promise);
  return promise;
}
