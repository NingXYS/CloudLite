import type { QualityLevel } from "../types";

export interface QualityStyleMeta {
  label: string;
  subtitle: string;
  dotClass: string;
  badgeClass: string;
}

export const QUALITY_META: Record<QualityLevel, QualityStyleMeta> = {
  hires: {
    label: "Hi-Res",
    subtitle: "24bit 母带高解析度",
    dotClass: "bg-[#F59E0B]",
    badgeClass: "bg-amber-500/14 text-amber-700 border-amber-400/35",
  },
  lossless: {
    label: "无损 FLAC",
    subtitle: "CD 级无损音质",
    dotClass: "bg-[#10B981]",
    badgeClass: "bg-emerald-500/14 text-emerald-700 border-emerald-400/35",
  },
  exhigh: {
    label: "极高 320k",
    subtitle: "320 kbps 高品流媒体",
    dotClass: "bg-[#2563EB]",
    badgeClass: "bg-blue-500/14 text-blue-700 border-blue-400/35",
  },
  standard: {
    label: "标准",
    subtitle: "128 kbps 省流模式",
    dotClass: "bg-[#71717A]",
    badgeClass: "bg-zinc-500/10 text-zinc-600 border-zinc-400/25",
  },
};

export const QUALITY_OPTIONS: QualityLevel[] = [
  "hires",
  "lossless",
  "exhigh",
  "standard",
];
