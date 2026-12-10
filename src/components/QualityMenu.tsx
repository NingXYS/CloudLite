import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { QualityLevel } from "../types";
import { getQualityMeta, QUALITY_OPTIONS } from "../utils/qualityStyle";

interface QualityMenuProps {
  value: QualityLevel;
  onChange: (level: QualityLevel) => void;
  placement?: "up" | "down";
  glass?: boolean;
  variant?: "light" | "immersive";
}

export function QualityMenu({
  value,
  onChange,
  placement = "up",
  glass = true,
  variant = "light",
}: QualityMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [open]);

  const current = getQualityMeta(value);
  const isImmersive = variant === "immersive";

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        style={
          isImmersive
            ? { color: open ? "var(--np-fg)" : "var(--np-muted)" }
            : undefined
        }
        className={
          isImmersive
            ? "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-1.5 py-1 text-xs font-semibold transition hover:opacity-100 active:scale-95"
            : `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium text-[var(--cl-ink)] transition active:scale-95 ${
                glass
                  ? "liquid-glass-pill"
                  : "border border-[var(--cl-hairline)] bg-[var(--cl-glass-card-bg)] hover:bg-[var(--cl-glass-card-hover)]"
              }`
        }
      >
        <span className={`h-2 w-2 rounded-full ${current.dotClass}`} />
        <span>{current.label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform duration-150 ${
            isImmersive ? "opacity-75" : "text-[var(--cl-muted)]"
          } ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          className={`animate-popover-in absolute right-0 z-50 max-h-80 w-56 overflow-y-auto rounded-2xl p-1.5 ${
            isImmersive ? "np-popover" : "liquid-glass-popover"
          } ${placement === "up" ? "bottom-full mb-2.5" : "top-full mt-2"}`}
        >
          {QUALITY_OPTIONS.map((opt) => {
            const meta = getQualityMeta(opt);
            const selected = opt === value;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  onChange(opt);
                  setOpen(false);
                }}
                style={
                  isImmersive
                    ? {
                        backgroundColor: selected ? "var(--np-hover)" : undefined,
                        color: selected ? "var(--np-fg)" : "var(--np-muted)",
                      }
                    : undefined
                }
                className={
                  isImmersive
                    ? "flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition hover:bg-white/10"
                    : `flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition ${
                        selected
                          ? "bg-[var(--cl-primary-soft)] text-[var(--cl-ink)]"
                          : "text-[var(--cl-ink)]/80 hover:bg-black/[0.04] dark:hover:bg-white/[0.08]"
                      }`
                }
              >
                <div className="flex items-center gap-2.5">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dotClass}`} />
                  <div>
                    <div className="text-xs font-semibold leading-tight">
                      {meta.label}
                    </div>
                    <div
                      className={`mt-0.5 text-[10px] ${
                        isImmersive ? "opacity-65" : "text-[var(--cl-muted)]"
                      }`}
                    >
                      {meta.subtitle}
                    </div>
                  </div>
                </div>
                {selected && (
                  <Check
                    className={`h-3.5 w-3.5 ${isImmersive ? "" : "text-[var(--cl-primary)]"}`}
                    style={isImmersive ? { color: "var(--np-fg)" } : undefined}
                  />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
