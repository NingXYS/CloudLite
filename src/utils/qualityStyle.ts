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
    dotClass: "bg-[#D97706]",
    badgeClass: "bg-orange-500/14 text-orange-700 border-orange-400/35",
  },
  sky: {
    label: "沉浸环绕",
    subtitle: "空间多声道沉浸听感",
    dotClass: "bg-[#8B5CF6]",
    badgeClass: "bg-violet-500/14 text-violet-700 border-violet-400/35",
  },
  jyeffect: {
    label: "高清环绕",
    subtitle: "高清臻音 · 宽广声场",
    dotClass: "bg-[#06B6D4]",
    badgeClass: "bg-cyan-500/14 text-cyan-700 border-cyan-400/35",
  },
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
  higher: {
    label: "较高 192k",
    subtitle: "192 kbps 均衡流媒体",
    dotClass: "bg-[#6366F1]",
    badgeClass: "bg-indigo-500/12 text-indigo-700 border-indigo-400/30",
  },
  standard: {
    label: "标准",
    subtitle: "128 kbps 省流模式",
    dotClass: "bg-[#71717A]",
    badgeClass: "bg-zinc-500/10 text-zinc-600 border-zinc-400/25",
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
