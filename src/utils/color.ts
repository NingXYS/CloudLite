import { coverThumb } from "./image";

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
export function extractSoftLightTint(coverUrl: string): Promise<string> {
  if (!coverUrl) {
    return Promise.resolve(DEFAULT_SOFT_TINT);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(DEFAULT_SOFT_TINT);
          return;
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
          resolve(DEFAULT_SOFT_TINT);
          return;
        }
        const softR = Math.round((r / count) * 0.18 + 248 * 0.82);
        const softG = Math.round((g / count) * 0.18 + 249 * 0.82);
        const softB = Math.round((b / count) * 0.18 + 251 * 0.82);
        resolve(`rgb(${softR}, ${softG}, ${softB})`);
      } catch {
        resolve(DEFAULT_SOFT_TINT);
      }
    };
    img.onerror = () => resolve(DEFAULT_SOFT_TINT);
    img.src = coverThumb(coverUrl, 32);
  });
}

/**
 * 提取 3 组晨曦柔彩光斑色，用于全屏详情页漂浮流光氛围。
 */
export function extractLuminousPalette(coverUrl: string): Promise<LuminousPalette> {
  if (!coverUrl) {
    return Promise.resolve(DEFAULT_PALETTE);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(DEFAULT_PALETTE);
          return;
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

        resolve({
          primaryTint: `rgba(${r1}, ${g1}, ${b1}, 0.82)`,
          secondaryTint: `rgba(${r2}, ${g2}, ${b2}, 0.74)`,
          accentHalo: `rgba(${r3}, ${g3}, ${b3}, 0.85)`,
        });
      } catch {
        resolve(DEFAULT_PALETTE);
      }
    };
    img.onerror = () => resolve(DEFAULT_PALETTE);
    img.src = coverThumb(coverUrl, 32);
  });
}
