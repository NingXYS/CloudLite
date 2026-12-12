import { useEffect, useRef } from "react";
import {
  FolderPlus,
  Heart,
  ListPlus,
  MessageSquare,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { api } from "../api/tauri";
import { useLibraryStore } from "../stores/useLibraryStore";
import type { Track } from "../types";

export interface TrackContextMenuState {
  track: Track;
  x: number;
  y: number;
  onPlay: () => void;
  onRemoveFromPlaylist?: () => void;
  removeLabel?: string;
}

interface TrackContextMenuProps {
  menu: TrackContextMenuState | null;
  onClose: () => void;
}

export function TrackContextMenu({ menu, onClose }: TrackContextMenuProps) {
  const isLiked = useLibraryStore((s) => (menu ? s.likedIds.has(menu.track.id) : false));
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const openCollectModal = useLibraryStore((s) => s.openCollectModal);
  const openCommentDrawer = useLibraryStore((s) => s.openCommentDrawer);
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!menu) return;
    const handlePointer = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onCloseRef.current();
      }
    };
    const handleScroll = () => onCloseRef.current();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };

    window.addEventListener("mousedown", handlePointer);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("mousedown", handlePointer);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("keydown", handleKey);
    };
  }, [menu]);

  if (!menu) return null;

  const left = Math.max(8, Math.min(menu.x, window.innerWidth - 210));
  const top = Math.max(8, Math.min(menu.y, window.innerHeight - 280));

  return (
    <div
      ref={menuRef}
      style={{ left, top }}
      className="liquid-glass-popover animate-popover-in fixed z-55 w-48 rounded-2xl p-1.5 text-xs text-[var(--cl-ink)]"
    >
      <button
        type="button"
        onClick={() => {
          menu.onPlay();
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-black/[0.05] dark:hover:bg-white/10"
      >
        <Play className="h-3.5 w-3.5 text-[var(--cl-muted)]" />
        播放
      </button>
      <button
        type="button"
        onClick={() => {
          void api.enqueueNext(menu.track);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-black/[0.05] dark:hover:bg-white/10"
      >
        <Plus className="h-3.5 w-3.5 text-[var(--cl-muted)]" />
        下一首播放
      </button>
      <button
        type="button"
        onClick={() => {
          void api.enqueueTail(menu.track);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-black/[0.05] dark:hover:bg-white/10"
      >
        <ListPlus className="h-3.5 w-3.5 text-[var(--cl-muted)]" />
        加入播放队列
      </button>

      <div className="my-1 border-t border-[var(--cl-hairline)]" />

      <button
        type="button"
        onClick={() => {
          void toggleLike(menu.track.id);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-black/[0.05] dark:hover:bg-white/10"
      >
        <Heart
          className={`h-3.5 w-3.5 ${
            isLiked
              ? "fill-[var(--cl-primary)] text-[var(--cl-primary)]"
              : "text-[var(--cl-muted)]"
          }`}
        />
        {isLiked ? "取消喜欢" : "喜欢"}
      </button>
      <button
        type="button"
        onClick={() => {
          openCollectModal([menu.track]);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-black/[0.05] dark:hover:bg-white/10"
      >
        <FolderPlus className="h-3.5 w-3.5 text-[var(--cl-muted)]" />
        收藏到歌单
      </button>
      <button
        type="button"
        onClick={() => {
          openCommentDrawer(menu.track);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-black/[0.05] dark:hover:bg-white/10"
      >
        <MessageSquare className="h-3.5 w-3.5 text-[var(--cl-muted)]" />
        查看评论
      </button>

      {menu.onRemoveFromPlaylist && (
        <>
          <div className="my-1 border-t border-[var(--cl-hairline)]" />
          <button
            type="button"
            onClick={() => {
              menu.onRemoveFromPlaylist?.();
              onClose();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[var(--cl-primary)] transition hover:bg-[var(--cl-primary-soft)]"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {menu.removeLabel ?? "从歌单移除"}
          </button>
        </>
      )}
    </div>
  );
}
