import { useCallback, useRef, useState, type PointerEvent } from "react";

interface CapsuleSliderProps {
  value: number;
  max: number;
  onChange?: (nextValue: number) => void;
  onPreview?: (previewValue: number | null) => void;
  onCommit?: (nextValue: number) => void;
  variant?: "progress" | "volume";
  accent?: "blue" | "ink" | "vermilion";
  className?: string;
}

export function CapsuleSlider({
  value,
  max,
  onChange,
  onPreview,
  onCommit,
  variant = "progress",
  accent = "vermilion",
  className = "",
}: CapsuleSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [dragValue, setDragValue] = useState<number | null>(null);

  const safeMax = Number.isFinite(max) && max > 0 ? max : 1;
  const displayed = dragging && dragValue !== null ? dragValue : value;
  const ratio = Math.max(0, Math.min(1, displayed / safeMax));
  const percent = `${(ratio * 100).toFixed(2)}%`;

  const computeValue = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el) return value;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return value;
      const nextRatio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return nextRatio * safeMax;
    },
    [safeMax, value]
  );

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const next = computeValue(e.clientX);
    setDragging(true);
    setDragValue(next);
    onPreview?.(next);
    if (!onCommit) {
      onChange?.(next);
    }
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const next = computeValue(e.clientX);
    setDragValue(next);
    onPreview?.(next);
    if (!onCommit) {
      onChange?.(next);
    }
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!dragging) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    const finalVal = dragValue ?? computeValue(e.clientX);
    setDragging(false);
    setDragValue(null);
    onPreview?.(null);
    if (!cancelled) {
      if (onCommit) {
        onCommit(finalVal);
      } else {
        onChange?.(finalVal);
      }
    }
  };

  const fillStyle =
    accent === "ink"
      ? { backgroundColor: "var(--cl-slider-ink)" }
      : {
          background:
            "linear-gradient(90deg, var(--cl-primary) 0%, var(--cl-coral) 100%)",
        };

  return (
    <div
      ref={trackRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e, false)}
      onPointerCancel={(e) => finishDrag(e, true)}
      className={`group relative flex cursor-pointer touch-none items-center ${
        variant === "progress" ? "h-5" : "h-5"
      } ${className}`}
    >
      <div
        style={{ backgroundColor: "var(--cl-slider-track)" }}
        className={`relative w-full overflow-hidden rounded-full transition-all duration-150 ${
          dragging ? "h-1.5" : "h-1 group-hover:h-1.5"
        }`}
      >
        <div
          style={{ width: percent, ...fillStyle }}
          className="h-full rounded-full"
        />
      </div>

      <span
        style={{ left: percent }}
        className={`pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_1px_5px_rgba(15,23,42,0.32)] ring-1 ring-black/10 transition-transform duration-150 ${
          dragging
            ? "scale-110 opacity-100"
            : "scale-0 opacity-0 group-hover:scale-100 group-hover:opacity-100"
        }`}
      />
    </div>
  );
}
