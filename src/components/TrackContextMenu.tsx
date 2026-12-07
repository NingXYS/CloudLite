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
}

interface TrackContextMenuProps {
  menu: TrackContextMenuState | null;
  onClose: () => void;
}

export function TrackContextMenu({ menu, onClose }: TrackContextMenuProps) {
  const likedIds = useLibraryStore((s) => s.likedIds);
  const toggleLike = useLibraryStore((s) => s.toggleLike);
  const openCollectModal = useLibraryStore((s) => s.openCollectModal);
  const openCommentDrawer = useLibraryStore((s) => s.openCommentDrawer);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const handlePointer = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const handleScroll = () => onClose();

    window.addEventListener("mousedown", handlePointer);
    window.addEventListener("keydown", handleKey);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("mousedown", handlePointer);
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const isLiked = likedIds.has(menu.track.id);
  const left = Math.min(menu.x, window.innerWidth - 210);
  const top = Math.min(menu.y, window.innerHeight - 280);

  return (
    <div
      ref={menuRef}
      style={{ left, top }}
      className="liquid-glass-popover animate-popover-in fixed z-55 w-48 rounded-2xl p-1.5 text-xs text-[#18181B]"
    >
      <button
        type="button"
        onClick={() => {
          menu.onPlay();
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-black/[0.05]"
      >
        <Play className="h-3.5 w-3.5 text-zinc-500" />
        播放
      </button>
      <button
        type="button"
        onClick={() => {
          void api.enqueueNext(menu.track);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-black/[0.05]"
      >
        <Plus className="h-3.5 w-3.5 text-zinc-500" />
        下一首播放
      </button>
      <button
        type="button"
        onClick={() => {
          void api.enqueueTail(menu.track);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-black/[0.05]"
      >
        <ListPlus className="h-3.5 w-3.5 text-zinc-500" />
        加入播放队列
      </button>

      <div className="my-1 border-t border-zinc-200/70" />

      <button
        type="button"
        onClick={() => {
          void toggleLike(menu.track.id);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-black/[0.05]"
      >
        <Heart
          className={`h-3.5 w-3.5 ${
            isLiked ? "fill-[#E02D3E] text-[#E02D3E]" : "text-zinc-500"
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
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-black/[0.05]"
      >
        <FolderPlus className="h-3.5 w-3.5 text-zinc-500" />
        收藏到歌单
      </button>
      <button
        type="button"
        onClick={() => {
          openCommentDrawer(menu.track);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left hover:bg-black/[0.05]"
      >
        <MessageSquare className="h-3.5 w-3.5 text-zinc-500" />
        查看评论
      </button>

      {menu.onRemoveFromPlaylist && (
        <>
          <div className="my-1 border-t border-zinc-200/70" />
          <button
            type="button"
            onClick={() => {
              menu.onRemoveFromPlaylist?.();
              onClose();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[#E02D3E] hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            从歌单移除
          </button>
        </>
      )}
    </div>
  );
}
