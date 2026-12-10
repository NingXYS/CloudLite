import { useEffect, useState } from "react";
import { usePlayerStore } from "../stores/usePlayerStore";
import { useThemeStore } from "../stores/useThemeStore";
import {
  DEFAULT_IMMERSIVE_THEME,
  extractImmersiveTheme,
  extractLuminousPalette,
  getCachedImmersiveTheme,
  type LuminousPalette,
} from "../utils/color";

const DEFAULT_DAYLIGHT_ORBS: LuminousPalette = {
  primaryTint: "rgba(255, 214, 222, 0.68)",
  secondaryTint: "rgba(214, 232, 255, 0.60)",
  accentHalo: "rgba(255, 229, 212, 0.56)",
};

interface DarkOrbs {
  orbA: string;
  orbB: string;
  orbC: string;
}

const DEFAULT_DARK_ORBS: DarkOrbs = {
  orbA: "rgba(120, 38, 56, 0.40)",
  orbB: "rgba(42, 62, 98, 0.38)",
  orbC: "rgba(74, 48, 86, 0.34)",
};

/**
 * 主页最底层柔和漫反射氛围光背景：
 * 直接使用单层多层 radial-gradient 实现极轻量的专辑封面氛围扩散，
 * 避免在 Linux WebKitGTK 下叠加 filter:blur + 持续动画导致的高帧率重绘开销。
 */
export function AmbientShellBackdrop() {
  const mode = useThemeStore((s) => s.mode);
  const coverUrl = usePlayerStore((s) => s.snapshot.current_track?.cover_url ?? "");

  const [lightOrbs, setLightOrbs] = useState<LuminousPalette>(DEFAULT_DAYLIGHT_ORBS);
  const [darkOrbs, setDarkOrbs] = useState<DarkOrbs>(DEFAULT_DARK_ORBS);

  useEffect(() => {
    let cancelled = false;

    if (!coverUrl) {
      setLightOrbs(DEFAULT_DAYLIGHT_ORBS);
      setDarkOrbs(DEFAULT_DARK_ORBS);
      return;
    }

    if (mode === "light") {
      void extractLuminousPalette(coverUrl).then((pal) => {
        if (!cancelled) setLightOrbs(pal);
      });
    } else {
      const cachedDark = getCachedImmersiveTheme(coverUrl);
      if (cachedDark && cachedDark.fluidColors.length >= 3) {
        setDarkOrbs({
          orbA: cachedDark.fluidColors[1],
          orbB: cachedDark.fluidColors[2],
          orbC: cachedDark.fluidColors[3] ?? cachedDark.fluidColors[0],
        });
      } else {
        void extractImmersiveTheme(coverUrl).then((theme) => {
          if (cancelled) return;
          const cols =
            theme.fluidColors.length >= 3
              ? theme.fluidColors
              : DEFAULT_IMMERSIVE_THEME.fluidColors;
          setDarkOrbs({
            orbA: cols[1] ?? cols[0],
            orbB: cols[2] ?? cols[0],
            orbC: cols[3] ?? cols[1],
          });
        });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [coverUrl, mode]);

  const isDark = mode === "dark";

  const backgroundImage = isDark
    ? [
        `radial-gradient(620px circle at 14% 12%, ${darkOrbs.orbA} 0%, transparent 68%)`,
        `radial-gradient(680px circle at 88% 22%, ${darkOrbs.orbB} 0%, transparent 70%)`,
        `radial-gradient(720px circle at 52% 96%, ${darkOrbs.orbC} 0%, transparent 70%)`,
        "radial-gradient(circle at 18% 12%, #151A26 0%, #0D1017 55%, #0B0E14 100%)",
      ].join(", ")
    : [
        `radial-gradient(640px circle at 14% 12%, ${lightOrbs.primaryTint} 0%, transparent 66%)`,
        `radial-gradient(700px circle at 88% 22%, ${lightOrbs.secondaryTint} 0%, transparent 68%)`,
        `radial-gradient(740px circle at 52% 96%, ${lightOrbs.accentHalo} 0%, transparent 68%)`,
        "radial-gradient(circle at 18% 12%, #F6F8FC 0%, #ECEFF6 58%, #E7ECF4 100%)",
      ].join(", ");

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      style={{ background: backgroundImage }}
    />
  );
}
