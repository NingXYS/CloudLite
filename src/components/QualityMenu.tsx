import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { QualityLevel } from "../types";
import { QUALITY_META, QUALITY_OPTIONS } from "../utils/qualityStyle";

interface QualityMenuProps {
  value: QualityLevel;
  onChange: (level: QualityLevel) => void;
  placement?: "up" | "down";
  glass?: boolean;
}

export function QualityMenu({
  value,
  onChange,
  placement = "up",
  glass = true,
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

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };

    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open]);

  const current = QUALITY_META[value];

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[#18181B] transition active:scale-95 ${
          glass
            ? "liquid-glass-pill hover:bg-white/75"
            : "border border-[#E6E8EC] bg-[#F8F9FB] hover:bg-[#ECEEF2]"
        }`}
      >
        <span className={`h-2 w-2 rounded-full ${current.dotClass}`} />
        <span>{current.label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-zinc-500 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          className={`liquid-glass-popover animate-popover-in absolute right-0 z-50 w-52 rounded-2xl p-1.5 ${
            placement === "up" ? "bottom-full mb-2.5" : "top-full mt-2"
          }`}
        >
          {QUALITY_OPTIONS.map((opt) => {
            const meta = QUALITY_META[opt];
            const selected = opt === value;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  onChange(opt);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition ${
                  selected
                    ? "bg-blue-500/10 text-[#18181B]"
                    : "text-zinc-700 hover:bg-black/[0.04]"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dotClass}`} />
                  <div>
                    <div className="text-xs font-semibold leading-tight">
                      {meta.label}
                    </div>
                    <div className="mt-0.5 text-[10px] text-zinc-500">
                      {meta.subtitle}
                    </div>
                  </div>
                </div>
                {selected && <Check className="h-3.5 w-3.5 text-[#2563EB]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
