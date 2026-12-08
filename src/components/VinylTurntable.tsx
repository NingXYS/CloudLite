import { useEffect, useRef, useState } from "react";
import { CoverImage } from "./CoverImage";

interface VinylTurntableProps {
  trackId: number;
  coverUrl: string;
  trackName: string;
  isPlaying: boolean;
  onTogglePlay: () => void;
}

export function VinylTurntable({
  trackId,
  coverUrl,
  trackName,
  isPlaying,
  onTogglePlay,
}: VinylTurntableProps) {
  const prevTrackIdRef = useRef(trackId);
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    if (prevTrackIdRef.current !== trackId) {
      prevTrackIdRef.current = trackId;
      setSwitching(true);
      const timer = setTimeout(() => {
        setSwitching(false);
      }, 340);
      return () => clearTimeout(timer);
    }
  }, [trackId]);

  const armEngaged = isPlaying && !switching;
  const discSpinning = isPlaying && !switching;

  return (
    <div
      role="button"
      onClick={onTogglePlay}
      title={isPlaying ? "暂停播放" : "继续播放"}
      aria-label={isPlaying ? "暂停播放" : "继续播放"}
      className="relative mb-3 flex h-[340px] w-[320px] cursor-pointer flex-col items-center pt-[52px] select-none"
    >
      {/* 外圈透明磨砂光环唱片（保留原有浅色液态玻璃质感） */}
      <div className="liquid-vinyl-ring relative flex h-[284px] w-[284px] items-center justify-center rounded-full">
        <div className="flex h-[248px] w-[248px] items-center justify-center rounded-full border border-white/75 bg-gradient-to-tr from-white/55 via-white/20 to-white/60 shadow-inner">
          <div
            style={{ animationPlayState: discSpinning ? "running" : "paused" }}
            className="animate-vinyl h-[212px] w-[212px] overflow-hidden rounded-full border-4 border-white/95 bg-zinc-100 shadow-lg"
          >
            <div key={trackId} className="animate-cover-swap h-full w-full">
              <CoverImage
                src={coverUrl}
                size={480}
                alt={trackName}
                loading="eager"
                decoding="auto"
                className="h-full w-full object-cover"
                placeholderClassName="h-full w-full"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 旋转金属唱臂 */}
      <div
        style={{
          transformOrigin: "160px 20px",
          transform: `rotate(${armEngaged ? 0 : -36}deg)`,
          transition: "transform 440ms cubic-bezier(0.32, 0.72, 0, 1)",
        }}
        className="pointer-events-none absolute top-0 left-0 z-20 h-[220px] w-[320px]"
      >
        <svg
          viewBox="0 0 320 220"
          width="320"
          height="220"
          className="overflow-visible"
          style={{ filter: "drop-shadow(0 5px 8px rgba(15, 23, 42, 0.24))" }}
        >
          <defs>
            <linearGradient id="tonearm-metal" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="55%" stopColor="#E8ECF3" />
              <stop offset="100%" stopColor="#CFD6E2" />
            </linearGradient>
            <linearGradient id="cartridge-metal" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="50%" stopColor="#DCE2EC" />
              <stop offset="100%" stopColor="#BFC8D8" />
            </linearGradient>
          </defs>

          {/* 浅色背景下的细微描边，增强金属唱臂边缘立体感 */}
          <path
            d="M 160 20 L 175 74 Q 178 86 188 94 L 236 125"
            stroke="rgba(15, 23, 42, 0.16)"
            strokeWidth="7.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <path
            d="M 160 20 L 175 74 Q 178 86 188 94 L 236 125"
            stroke="url(#tonearm-metal)"
            strokeWidth="6.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />

          {/* 唱头组件 */}
          <g transform="translate(236, 125) rotate(34.5)">
            <rect
              x="-2"
              y="-4.5"
              width="16"
              height="9"
              rx="2.5"
              fill="url(#cartridge-metal)"
              stroke="rgba(15, 23, 42, 0.18)"
              strokeWidth="0.9"
            />
            <rect
              x="12"
              y="-7.5"
              width="22"
              height="15"
              rx="3.5"
              fill="url(#cartridge-metal)"
              stroke="rgba(15, 23, 42, 0.18)"
              strokeWidth="1"
            />
            <line
              x1="17"
              y1="-4"
              x2="17"
              y2="4"
              stroke="rgba(15, 23, 42, 0.16)"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
            <line
              x1="28"
              y1="-4.5"
              x2="28"
              y2="4.5"
              stroke="rgba(15, 23, 42, 0.16)"
              strokeWidth="1.2"
              strokeLinecap="round"
            />
          </g>
        </svg>
      </div>

      {/* 顶部静止金属轴座 */}
      <div className="pointer-events-none absolute top-[4px] left-1/2 z-30 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full border border-white/90 bg-gradient-to-b from-[#FFFFFF] to-[#D6DCE6] shadow-[0_4px_12px_rgba(15,23,42,0.22),inset_0_1px_1px_rgba(255,255,255,0.95)]">
        <div className="h-3 w-3 rounded-full bg-gradient-to-b from-[#94A3B8] to-[#CBD5E1] ring-2 ring-white/90" />
      </div>
    </div>
  );
}
