import { useCallback, useRef, useState, type PointerEvent } from "react";

interface ImmersiveSliderProps {
  value: number;
  max: number;
  onChange: (nextValue: number) => void;
  onCommit?: (nextValue: number) => void;
  onPreview?: (previewValue: number | null) => void;
  onAdjustingChange?: (adjusting: boolean) => void;
  ariaLabel: string;
  size?: "progress" | "volume";
  className?: string;
}

export function ImmersiveSlider({
  value,
  max,
  onChange,
  onCommit,
  onPreview,
  onAdjustingChange,
  ariaLabel,
  size = "progress",
  className = "",
}: ImmersiveSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [dragValue, setDragValue] = useState<number | null>(null);
  const [hovered, setHovered] = useState(false);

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
    onAdjustingChange?.(true);
    if (!onCommit) {
      onChange(next);
    }
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const next = computeValue(e.clientX);
    setDragValue(next);
    onPreview?.(next);
    if (!onCommit) {
      onChange(next);
    }
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (!dragging) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
    const finalValue = dragValue ?? computeValue(e.clientX);
    setDragging(false);
    setDragValue(null);
    onPreview?.(null);
    onAdjustingChange?.(false);
    if (!cancelled) {
      if (onCommit) {
        onCommit(finalValue);
      } else {
        onChange(finalValue);
      }
    }
  };

  const expanded = dragging || hovered;
  const trackHeight =
    size === "volume"
      ? dragging
        ? 14
        : hovered
          ? 10
          : 7
      : dragging
        ? 12
        : hovered
          ? 9
          : 6;

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={Math.round(safeMax)}
      aria-valuenow={Math.round(displayed)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e, false)}
      onPointerCancel={(e) => finishDrag(e, true)}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className={`relative flex h-7 cursor-pointer touch-none items-center select-none ${className}`}
    >
      <div
        className="relative w-full overflow-hidden rounded-full"
        style={{
          height: `${trackHeight}px`,
          backgroundColor: "var(--np-track)",
          transition: dragging
            ? "height 220ms cubic-bezier(0.32, 0.41, 0.52, 0.94)"
            : "height 420ms cubic-bezier(0.34, 1.56, 0.64, 1)",
        }}
      >
        <div
          className="h-full rounded-full"
          style={{
            width: percent,
            backgroundColor: "var(--np-fg)",
            opacity: expanded ? 1 : 0.84,
            transition: "opacity 220ms ease",
          }}
        />
      </div>
    </div>
  );
}
