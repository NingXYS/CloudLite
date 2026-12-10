interface EqualizerBarsProps {
  playing: boolean;
}

export function EqualizerBars({ playing }: EqualizerBarsProps) {
  return (
    <span className="inline-flex h-3.5 items-end justify-center gap-[2px]">
      <span
        className={`w-[2.5px] rounded-full bg-[var(--cl-primary)] ${
          playing ? "h-3.5 animate-eq-1" : "h-1.5"
        }`}
      />
      <span
        className={`w-[2.5px] rounded-full bg-[#FB7185] ${
          playing ? "h-3.5 animate-eq-2" : "h-2.5"
        }`}
      />
      <span
        className={`w-[2.5px] rounded-full bg-[var(--cl-primary)] ${
          playing ? "h-3.5 animate-eq-3" : "h-2"
        }`}
      />
    </span>
  );
}
