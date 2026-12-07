import { Disc3, Heart, ListMusic, Search, Sparkles } from "lucide-react";
import { useLibraryStore } from "../stores/useLibraryStore";
import type { PlaylistSummary } from "../types";
import { coverThumb } from "../utils/image";

export function Sidebar() {
  const activeView = useLibraryStore((s) => s.activeView);
  const playlists = useLibraryStore((s) => s.playlists);
  const selectedId = useLibraryStore((s) => s.selectedPlaylistId);
  const selectPlaylist = useLibraryStore((s) => s.selectPlaylist);
  const openDiscoverView = useLibraryStore((s) => s.openDiscoverView);
  const openDailyView = useLibraryStore((s) => s.openDailyView);
  const openSearchView = useLibraryStore((s) => s.openSearchView);

  const todayDate = new Date().getDate();

  const liked = playlists.filter((p) => p.is_liked);
  const created = playlists.filter((p) => !p.is_liked && !p.subscribed);
  const subscribed = playlists.filter((p) => !p.is_liked && p.subscribed);

  const renderItem = (pl: PlaylistSummary) => {
    const active = activeView === "playlist" && selectedId === pl.id;
    return (
      <button
        key={pl.id}
        onClick={() => void selectPlaylist(pl.id)}
        className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition-all active:scale-[0.98] ${
          active
            ? "bg-white font-semibold text-[#18181B] shadow-[0_2px_10px_rgba(15,23,42,0.06)] ring-1 ring-black/[0.04]"
            : "text-zinc-700 hover:bg-[#ECEEF2]/80"
        }`}
      >
        {pl.cover_url ? (
          <img
            src={coverThumb(pl.cover_url, 48)}
            alt={pl.name}
            loading="lazy"
            decoding="async"
            className="h-6 w-6 shrink-0 rounded-md bg-zinc-200/70 object-cover"
          />
        ) : pl.is_liked ? (
          <Heart className="h-4 w-4 shrink-0 text-[#F43F5E]" />
        ) : (
          <ListMusic className="h-4 w-4 shrink-0 text-[#10B981]" />
        )}
        <span className="truncate">{pl.name}</span>
      </button>
    );
  };

  return (
    <aside className="flex w-60 shrink-0 flex-col border-r border-[#E6E8EC] bg-[#F8F9FB] px-3 py-4">
      <div className="mb-4 flex items-center gap-2.5 px-2.5">
        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#E02D3E] text-white shadow-xs">
          <Disc3 className="h-3.5 w-3.5" />
        </span>
        <span className="text-[15px] font-bold tracking-tight text-[#18181B]">
          CloudLite
        </span>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto pr-1 pb-24">
        <div>
          <div className="mb-1.5 px-2.5 text-[11px] font-medium text-zinc-400">
            发现
          </div>
          <div className="space-y-1">
            <button
              onClick={openDiscoverView}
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
              <kbd className="rounded-md border border-[#E6E8EC] bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
                Ctrl+K
              </kbd>
            </button>
          </div>
        </div>

        {liked.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 px-2.5 text-[11px] font-medium text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-[#F43F5E]" />
              我的音乐
            </div>
            <div className="space-y-0.5">{liked.map(renderItem)}</div>
          </div>
        )}

        {created.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 px-2.5 text-[11px] font-medium text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
              创建的歌单
            </div>
            <div className="space-y-0.5">{created.map(renderItem)}</div>
          </div>
        )}

        {subscribed.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 px-2.5 text-[11px] font-medium text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB]" />
              收藏的歌单
            </div>
            <div className="space-y-0.5">{subscribed.map(renderItem)}</div>
          </div>
        )}
      </div>
    </aside>
  );
}
