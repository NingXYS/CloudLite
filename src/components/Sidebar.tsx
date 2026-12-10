import { useEffect, useRef, useState } from "react";
import {
  Clock,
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
  const openRecentView = useLibraryStore((s) => s.openRecentView);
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
        : activeView === "discover" ||
            activeView === "daily" ||
            activeView === "recent" ||
            activeView === "search"
          ? activeView
          : null;
    if (!navKey) return;
    const target = container.querySelector<HTMLElement>(`[data-nav-key="${navKey}"]`);
    target?.scrollIntoView({ block: "nearest", behavior: "auto" });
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
        className={`group relative flex w-full items-center rounded-[14px] transition-colors duration-150 ${
          active
            ? "glass-nav-active font-semibold"
            : "border border-transparent text-[var(--cl-ink)]/80 hover:bg-white/55 hover:text-[var(--cl-ink)] dark:hover:bg-white/[0.07]"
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
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[14px] px-2.5 py-2 text-left text-[13px]"
        >
          <CoverImage
            src={pl.cover_url}
            size={48}
            alt={pl.name}
            className="h-6 w-6 shrink-0 rounded-lg object-cover ring-1 ring-black/[0.06] transition-none dark:ring-white/10"
            placeholderClassName="h-6 w-6 shrink-0 rounded-lg"
            fallbackIcon={
              pl.is_liked ? (
                <Heart className="h-3.5 w-3.5 text-[var(--cl-primary)]" />
              ) : (
                <ListMusic className="h-3.5 w-3.5 text-emerald-500" />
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
            className="invisible mr-1 shrink-0 rounded-lg p-1 text-[var(--cl-silver)] hover:bg-black/[0.06] hover:text-[var(--cl-ink)] focus-visible:visible group-hover:visible dark:hover:bg-white/10"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <aside className="glass-island isolate flex w-60 shrink-0 flex-col overflow-hidden rounded-[24px] px-2.5 py-4 [transform:translateZ(0)] [backface-visibility:hidden]">
      {/* 品牌液态红玻璃徽章 */}
      <div className="mb-4 flex items-center gap-2.5 px-2.5">
        <span className="glass-cta flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px]">
          <Disc3 className="h-4 w-4" />
        </span>
        <div className="min-w-0 leading-tight">
          <div className="text-[15px] font-bold tracking-tight text-[var(--cl-ink)]">
            CloudLite
          </div>
          <div className="text-[10px] font-medium text-[var(--cl-silver)]">
            Hi-Res 无损音质
          </div>
        </div>
      </div>

      <div
        ref={scrollContainerRef}
        className="flex-1 space-y-5 overflow-y-auto px-0.5 pt-0.5 pb-6 scroll-pb-6 scroll-pt-2 [transform:translateZ(0)] [contain:paint]"
      >
        <div>
          <div className="mb-1.5 px-2.5 text-[11px] font-medium text-[var(--cl-silver)]">
            发现
          </div>
          <div className="space-y-1">
            <button
              data-nav-key="discover"
              onClick={() => openDiscoverView()}
              className={`flex w-full items-center gap-2.5 rounded-[14px] px-2.5 py-2 text-left text-[13px] transition-colors duration-150 ${
                activeView === "discover"
                  ? "glass-nav-active font-semibold"
                  : "border border-transparent text-[var(--cl-ink)]/80 hover:bg-white/55 hover:text-[var(--cl-ink)] dark:hover:bg-white/[0.07]"
              }`}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#FF6B6B] to-[#E02D3E] text-white shadow-2xs">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
              <span className="truncate">推荐</span>
            </button>

            <button
              data-nav-key="daily"
              onClick={() => void openDailyView()}
              className={`flex w-full items-center gap-2.5 rounded-[14px] px-2.5 py-2 text-left text-[13px] transition-colors duration-150 ${
                activeView === "daily"
                  ? "glass-nav-active font-semibold"
                  : "border border-transparent text-[var(--cl-ink)]/80 hover:bg-white/55 hover:text-[var(--cl-ink)] dark:hover:bg-white/[0.07]"
              }`}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#FF5C72] to-[#C81E30] text-[10px] font-bold leading-none text-white shadow-2xs">
                {todayDate}
              </span>
              <span className="truncate">每日推荐</span>
            </button>

            <button
              data-nav-key="search"
              onClick={() => openSearchView(true)}
              className={`flex w-full items-center justify-between rounded-[14px] px-2.5 py-2 text-left text-[13px] transition-colors duration-150 ${
                activeView === "search"
                  ? "glass-nav-active font-semibold"
                  : "border border-transparent text-[var(--cl-ink)]/80 hover:bg-white/55 hover:text-[var(--cl-ink)] dark:hover:bg-white/[0.07]"
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#FB7185] to-[#E11D48] text-white shadow-2xs">
                  <Search className="h-3.5 w-3.5" />
                </span>
                <span>搜索音乐</span>
              </span>
            </button>
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center gap-1.5 px-2.5 text-[11px] font-medium text-[var(--cl-silver)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--cl-primary)]" />
            我的音乐
          </div>
          <div className="space-y-0.5">
            {liked.map((p) => renderItem(p, false))}
            <button
              data-nav-key="recent"
              onClick={() => void openRecentView()}
              className={`flex w-full items-center gap-2.5 rounded-[14px] px-2.5 py-2 text-left text-[13px] transition-colors duration-150 ${
                activeView === "recent"
                  ? "glass-nav-active font-semibold"
                  : "border border-transparent text-[var(--cl-ink)]/80 hover:bg-white/55 hover:text-[var(--cl-ink)] dark:hover:bg-white/[0.07]"
              }`}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#6366F1] to-[#3B82F6] text-white shadow-2xs">
                <Clock className="h-3.5 w-3.5" />
              </span>
              <span className="truncate">最近播放</span>
            </button>
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between px-2.5 text-[11px] font-medium text-[var(--cl-silver)]">
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              创建的歌单
            </span>
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setEditorMode({ type: "create" })}
              title="新建歌单"
              className="rounded-lg p-1 text-[var(--cl-silver)] transition hover:bg-black/[0.05] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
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
            <div className="mb-1.5 flex items-center gap-1.5 px-2.5 text-[11px] font-medium text-[var(--cl-silver)]">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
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
          className="liquid-glass-popover animate-popover-in fixed z-55 w-36 rounded-2xl p-1.5 text-xs text-[var(--cl-ink)]"
        >
          <button
            type="button"
            onClick={() => {
              setEditorMode({ type: "rename", playlist: menuTarget.playlist });
              setMenuTarget(null);
            }}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left transition hover:bg-black/[0.05] dark:hover:bg-white/10"
          >
            <Edit3 className="h-3.5 w-3.5 text-[var(--cl-muted)]" />
            重命名
          </button>
          <button
            type="button"
            onClick={() => {
              setEditorMode({ type: "delete", playlist: menuTarget.playlist });
              setMenuTarget(null);
            }}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[var(--cl-primary)] transition hover:bg-[var(--cl-primary-soft)]"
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
