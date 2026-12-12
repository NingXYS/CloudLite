import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2, X } from "lucide-react";
import { api } from "../api/tauri";
import { usePlayerStore } from "../stores/usePlayerStore";

const QUEUE_ROW_HEIGHT = 52;
const QUEUE_OVERSCAN = 6;

export function QueueDrawer() {
  const queueOpen = usePlayerStore((s) => s.queueOpen);
  const setQueueOpen = usePlayerStore((s) => s.setQueueOpen);
  const queue = usePlayerStore((s) => s.snapshot.queue);
  const currentIndex = usePlayerStore((s) => s.snapshot.current_index);

  const scrollRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(500);

  useEffect(() => {
    if (!queueOpen) return;
    const el = scrollRef.current;
    if (!el) return;
    setViewportHeight(el.clientHeight);
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportHeight(entry.contentRect.height);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [queueOpen]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const handleScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      if (scrollRef.current) {
        setScrollTop(scrollRef.current.scrollTop);
      }
    });
  }, []);

  if (!queueOpen) return null;

  const startIdx = Math.max(0, Math.floor(scrollTop / QUEUE_ROW_HEIGHT) - QUEUE_OVERSCAN);
  const endIdx = Math.min(
    queue.length,
    Math.ceil((scrollTop + viewportHeight) / QUEUE_ROW_HEIGHT) + QUEUE_OVERSCAN
  );
  const visibleItems = queue.slice(startIdx, endIdx);

  return (
    <aside className="glass-island flex w-80 shrink-0 flex-col overflow-hidden rounded-[24px]">
      <div className="flex h-12 items-center justify-between border-b border-[var(--cl-hairline)] px-4">
        <span className="text-xs font-semibold text-[var(--cl-ink)]">
          播放队列 ({queue.length})
        </span>
        <div className="flex items-center gap-1">
          {queue.length > 0 && (
            <button
              onClick={() => void api.clearQueue()}
              title="清空队列"
              className="rounded-lg p-1 text-[var(--cl-silver)] transition hover:bg-[var(--cl-primary-soft)] hover:text-[var(--cl-primary)]"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            onClick={() => setQueueOpen(false)}
            className="rounded-lg p-1 text-[var(--cl-silver)] transition hover:bg-black/[0.05] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-2 pb-4 scroll-pb-4 scroll-pt-2"
      >
        {queue.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--cl-silver)]">
            队列为空
          </div>
        ) : (
          <div style={{ height: queue.length * QUEUE_ROW_HEIGHT, position: "relative" }}>
            <div style={{ transform: `translateY(${startIdx * QUEUE_ROW_HEIGHT}px)` }}>
              {visibleItems.map((track, offset) => {
                const idx = startIdx + offset;
                const active = idx === currentIndex;
                return (
                  <div
                    key={`${track.id}-${idx}`}
                    style={{ height: QUEUE_ROW_HEIGHT }}
                    onDoubleClick={() => void api.playPlaylist(queue, idx)}
                    className={`group flex select-none items-center justify-between rounded-[14px] px-2.5 transition-colors ${
                      active
                        ? "glass-nav-active"
                        : "border border-transparent hover:bg-[var(--cl-row-hover)]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div
                        className={`truncate text-xs font-medium ${
                          active
                            ? "font-semibold text-[var(--cl-primary)]"
                            : "text-[var(--cl-ink)]"
                        }`}
                      >
                        {track.name}
                      </div>
                      <div className="truncate text-[11px] text-[var(--cl-muted)]">
                        {track.artists.join(" / ")}
                      </div>
                    </div>
                    <button
                      onClick={() => void api.removeQueueItem(idx)}
                      className="ml-2 hidden rounded p-1 text-[var(--cl-silver)] hover:text-[var(--cl-primary)] group-hover:block"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
