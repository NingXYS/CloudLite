import { useEffect, useRef, useState } from "react";
import {
  Disc3,
  Edit3,
  Heart,
  ListMusic,
  MoreHorizontal,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useLibraryStore } from "../stores/useLibraryStore";
import type { PlaylistSummary } from "../types";
import { CoverImage } from "./CoverImage";
import { PlaylistEditorModal, type PlaylistEditorMode } from "./PlaylistEditorModal";

export function Sidebar() {
  const activeView = useLibraryStore((s) => s.activeView);
  const playlists = useLibraryStore((s) => s.playlists);
  const selectedId = useLibraryStore((s) => s.selectedPlaylistId);
  const selectPlaylist = useLibraryStore((s) => s.selectPlaylist);
  const openDiscoverView = useLibraryStore((s) => s.openDiscoverView);
  const openDailyView = useLibraryStore((s) => s.openDailyView);
  const openSearchView = useLibraryStore((s) => s.openSearchView);
  const warmPlaylistCovers = useLibraryStore((s) => s.warmPlaylistCovers);

  const [editorMode, setEditorMode] = useState<PlaylistEditorMode>(null);
  const [menuTarget, setMenuTarget] = useState<{
    playlist: PlaylistSummary;
    x: number;
    y: number;
  } | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const navKey =
      activeView === "playlist" && selectedId != null
        ? `playlist-${selectedId}`
        : activeView === "discover" || activeView === "daily" || activeView === "search"
        ? activeView
        : null;
    if (!navKey) return;
    const target = container.querySelector<HTMLElement>(`[data-nav-key="${navKey}"]`);
    target?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeView, selectedId]);

  useEffect(() => {
    if (!menuTarget) return;
    const close = () => setMenuTarget(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menuTarget]);

  const todayDate = new Date().getDate();

  const liked = playlists.filter((p) => p.is_liked);
  const created = playlists.filter((p) => !p.is_liked && !p.subscribed);
  const subscribed = playlists.filter((p) => !p.is_liked && p.subscribed);

  const renderItem = (pl: PlaylistSummary, editable = false) => {
    const active = activeView === "playlist" && selectedId === pl.id;
    return (
      <div
        key={pl.id}
        onContextMenu={(e) => {
          if (!editable) return;
          e.preventDefault();
          setMenuTarget({ playlist: pl, x: e.clientX, y: e.clientY });
        }}
        className={`group relative w-full rounded-xl transition-all ${
          active
            ? "bg-white font-semibold text-[#18181B] shadow-[0_2px_10px_rgba(15,23,42,0.06)] ring-1 ring-black/[0.04]"
            : "text-zinc-700 hover:bg-[#ECEEF2]/80"
        }`}
      >
        <button
          data-nav-key={`playlist-${pl.id}`}
          onClick={() => void selectPlaylist(pl.id)}
          onMouseEnter={() => {
            if (hoverTimerRef.current !== null) clearTimeout(hoverTimerRef.current);
            hoverTimerRef.current = setTimeout(() => {
              hoverTimerRef.current = null;
              warmPlaylistCovers(pl.id);
            }, 100);
          }}
          onMouseLeave={() => {
            if (hoverTimerRef.current !== null) {
              clearTimeout(hoverTimerRef.current);
              hoverTimerRef.current = null;
            }
          }}
          className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] active:scale-[0.98] ${
            editable ? "pr-8" : ""
          }`}
        >
          <CoverImage
            src={pl.cover_url}
            size={48}
            alt={pl.name}
            className="h-6 w-6 shrink-0 rounded-md object-cover"
            placeholderClassName="h-6 w-6 shrink-0 rounded-md"
            fallbackIcon={
              pl.is_liked ? (
                <Heart className="h-3.5 w-3.5 text-[#F43F5E]" />
              ) : (
                <ListMusic className="h-3.5 w-3.5 text-[#10B981]" />
              )
            }
          />
          <span className="truncate">{pl.name}</span>
        </button>

        {editable && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              setMenuTarget({
                playlist: pl,
                x: rect.right + 4,
                y: rect.top,
              });
            }}
            title="管理歌单"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-zinc-400 opacity-0 transition hover:bg-zinc-200/70 hover:text-[#18181B] group-hover:opacity-100"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-[#E6E8EC] bg-[#F8F9FB] px-1.5 py-4">
      <div className="mb-4 flex items-center gap-2.5 px-4">
        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#E02D3E] text-white shadow-xs">
          <Disc3 className="h-3.5 w-3.5" />
        </span>
        <span className="text-[15px] font-bold tracking-tight text-[#18181B]">
          CloudLite
        </span>
      </div>

      <div
        ref={scrollContainerRef}
        className="flex-1 space-y-5 overflow-y-auto px-1.5 pt-0.5 pb-28 scroll-pb-28 scroll-pt-2"
      >
        <div>
          <div className="mb-1.5 px-2.5 text-[11px] font-medium text-zinc-400">
            发现
          </div>
          <div className="space-y-1">
            <button
              data-nav-key="discover"
              onClick={() => openDiscoverView()}
              className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition-all active:scale-[0.98] ${
                activeView === "discover"
                  ? "bg-white font-semibold text-[#18181B] shadow-[0_2px_10px_rgba(15,23,42,0.06)] ring-1 ring-black/[0.04]"
                  : "text-zinc-700 hover:bg-[#ECEEF2]/80"
              }`}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#FF9A3C] to-[#FF6A1A] text-white shadow-2xs">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              <span className="truncate">推荐</span>
            </button>

            <button
              data-nav-key="daily"
              onClick={() => void openDailyView()}
              className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition-all active:scale-[0.98] ${
                activeView === "daily"
                  ? "bg-white font-semibold text-[#18181B] shadow-[0_2px_10px_rgba(15,23,42,0.06)] ring-1 ring-black/[0.04]"
                  : "text-zinc-700 hover:bg-[#ECEEF2]/80"
              }`}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#FF5C72] to-[#E11D48] text-[10px] font-bold leading-none text-white shadow-2xs">
                {todayDate}
              </span>
              <span className="truncate">每日推荐</span>
            </button>

            <button
              data-nav-key="search"
              onClick={() => openSearchView(true)}
              className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-[13px] transition-all active:scale-[0.98] ${
                activeView === "search"
                  ? "bg-white font-semibold text-[#18181B] shadow-[0_2px_10px_rgba(15,23,42,0.06)] ring-1 ring-black/[0.04]"
                  : "text-zinc-700 hover:bg-[#ECEEF2]/80"
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#38BDF8] to-[#2563EB] text-white shadow-2xs">
                  <Search className="h-3.5 w-3.5" />
                </span>
                <span>搜索音乐</span>
              </span>
            </button>
          </div>
        </div>

        {liked.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 px-2.5 text-[11px] font-medium text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-[#F43F5E]" />
              我的音乐
            </div>
            <div className="space-y-0.5">{liked.map((p) => renderItem(p, false))}</div>
          </div>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between px-2.5 text-[11px] font-medium text-zinc-400">
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
              创建的歌单
            </span>
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setEditorMode({ type: "create" })}
              title="新建歌单"
              className="rounded-md p-0.5 text-zinc-400 transition hover:bg-zinc-200/70 hover:text-[#18181B]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          {created.length > 0 && (
            <div className="space-y-0.5">{created.map((p) => renderItem(p, true))}</div>
          )}
        </div>

        {subscribed.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 px-2.5 text-[11px] font-medium text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB]" />
              收藏的歌单
            </div>
            <div className="space-y-0.5">{subscribed.map((p) => renderItem(p, false))}</div>
          </div>
        )}
      </div>

      {menuTarget && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            left: Math.min(menuTarget.x, window.innerWidth - 160),
            top: Math.min(menuTarget.y, window.innerHeight - 110),
          }}
          className="liquid-glass-popover animate-popover-in fixed z-55 w-36 rounded-2xl p-1.5 text-xs text-[#18181B]"
        >
          <button
            type="button"
            onClick={() => {
              setEditorMode({ type: "rename", playlist: menuTarget.playlist });
              setMenuTarget(null);
            }}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-black/[0.05]"
          >
            <Edit3 className="h-3.5 w-3.5 text-zinc-500" />
            重命名
          </button>
          <button
            type="button"
            onClick={() => {
              setEditorMode({ type: "delete", playlist: menuTarget.playlist });
              setMenuTarget(null);
            }}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[#E02D3E] hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            删除歌单
          </button>
        </div>
      )}

      <PlaylistEditorModal
        mode={editorMode}
        onClose={() => setEditorMode(null)}
      />
    </aside>
  );
}
