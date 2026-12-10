import type { QualityLevel } from "../types";

export interface QualityStyleMeta {
  label: string;
  subtitle: string;
  dotClass: string;
  badgeClass: string;
}

export const QUALITY_META: Record<QualityLevel, QualityStyleMeta> = {
  jymaster: {
    label: "超清母带",
    subtitle: "24bit / 192kHz 殿堂母带",
    dotClass: "bg-[#D97706] dark:bg-amber-400",
    badgeClass:
      "bg-orange-500/12 text-orange-700 border-orange-400/35 dark:bg-orange-400/16 dark:text-orange-200 dark:border-orange-300/25",
  },
  sky: {
    label: "沉浸环绕",
    subtitle: "空间多声道沉浸听感",
    dotClass: "bg-[#8B5CF6] dark:bg-violet-400",
    badgeClass:
      "bg-violet-500/12 text-violet-700 border-violet-400/35 dark:bg-violet-400/16 dark:text-violet-200 dark:border-violet-300/25",
  },
  jyeffect: {
    label: "高清环绕",
    subtitle: "高清臻音 · 宽广声场",
    dotClass: "bg-[#06B6D4] dark:bg-cyan-400",
    badgeClass:
      "bg-cyan-500/12 text-cyan-700 border-cyan-400/35 dark:bg-cyan-400/16 dark:text-cyan-200 dark:border-cyan-300/25",
  },
  hires: {
    label: "Hi-Res",
    subtitle: "24bit 母带高解析度",
    dotClass: "bg-[#F59E0B] dark:bg-amber-400",
    badgeClass:
      "bg-amber-500/12 text-amber-700 border-amber-400/35 dark:bg-amber-400/16 dark:text-amber-200 dark:border-amber-300/25",
  },
  lossless: {
    label: "无损 FLAC",
    subtitle: "CD 级无损音质",
    dotClass: "bg-[#10B981] dark:bg-emerald-400",
    badgeClass:
      "bg-emerald-500/12 text-emerald-700 border-emerald-400/35 dark:bg-emerald-400/16 dark:text-emerald-200 dark:border-emerald-300/25",
  },
  exhigh: {
    label: "极高 320k",
    subtitle: "320 kbps 高品流媒体",
    dotClass: "bg-[#E02D3E] dark:bg-[#FF4B5C]",
    badgeClass:
      "bg-rose-500/12 text-rose-700 border-rose-400/35 dark:bg-rose-400/16 dark:text-rose-200 dark:border-rose-300/25",
  },
  higher: {
    label: "较高 192k",
    subtitle: "192 kbps 均衡流媒体",
    dotClass: "bg-[#6366F1] dark:bg-indigo-400",
    badgeClass:
      "bg-indigo-500/12 text-indigo-700 border-indigo-400/30 dark:bg-indigo-400/16 dark:text-indigo-200 dark:border-indigo-300/25",
  },
  standard: {
    label: "标准",
    subtitle: "128 kbps 省流模式",
    dotClass: "bg-[#71717A] dark:bg-zinc-400",
    badgeClass:
      "bg-zinc-500/10 text-zinc-600 border-zinc-400/25 dark:bg-white/10 dark:text-zinc-300 dark:border-white/15",
  },
};

export const QUALITY_OPTIONS: QualityLevel[] = [
  "jymaster",
  "sky",
  "jyeffect",
  "hires",
  "lossless",
  "exhigh",
  "standard",
];

export function getQualityMeta(level: QualityLevel | string): QualityStyleMeta {
  return QUALITY_META[level as QualityLevel] ?? QUALITY_META.standard;
}
