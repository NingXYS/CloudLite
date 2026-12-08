import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, LogOut, RefreshCw, Search, X } from "lucide-react";
import { useAuthStore } from "../stores/useAuthStore";
import { useLibraryStore } from "../stores/useLibraryStore";
import { useNetworkStore } from "../stores/useNetworkStore";
import { CoverImage } from "./CoverImage";

export function TopBar() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const activeView = useLibraryStore((s) => s.activeView);
  const search = useLibraryStore((s) => s.search);
  const clearSearch = useLibraryStore((s) => s.clearSearch);
  const searchKeyword = useLibraryStore((s) => s.searchKeyword);
  const searchInputFocusTick = useLibraryStore((s) => s.searchInputFocusTick);
  const loadPlaylists = useLibraryStore((s) => s.loadPlaylists);
  const loadDailyRecommend = useLibraryStore((s) => s.loadDailyRecommend);
  const selectedPlaylistId = useLibraryStore((s) => s.selectedPlaylistId);
  const selectPlaylist = useLibraryStore((s) => s.selectPlaylist);
  const selectedArtistId = useLibraryStore((s) => s.selectedArtistId);
  const openArtist = useLibraryStore((s) => s.openArtist);
  const selectedAlbumId = useLibraryStore((s) => s.selectedAlbumId);
  const openAlbum = useLibraryStore((s) => s.openAlbum);
  const navStack = useLibraryStore((s) => s.navStack);
  const navIndex = useLibraryStore((s) => s.navIndex);
  const goBack = useLibraryStore((s) => s.goBack);
  const goForward = useLibraryStore((s) => s.goForward);
  const loadingPlaylists = useLibraryStore((s) => s.loadingPlaylists);
  const loadingDaily = useLibraryStore((s) => s.loadingDaily);
  const loadingArtist = useLibraryStore((s) => s.loadingArtist);
  const loadingAlbum = useLibraryStore((s) => s.loadingAlbum);

  const [input, setInput] = useState(searchKeyword);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setInput(searchKeyword);
  }, [searchKeyword]);

  useEffect(() => {
    if (searchInputFocusTick > 0) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [searchInputFocusTick]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void search(input);
  };

  const handleRefresh = async () => {
    useNetworkStore.getState().bumpReconnectTick();
    if (activeView === "daily" || activeView === "discover") {
      await loadDailyRecommend(true);
    } else if (activeView === "artist" && selectedArtistId) {
      await openArtist(selectedArtistId, false);
    } else if (activeView === "album" && selectedAlbumId) {
      await openAlbum(selectedAlbumId, false);
    } else {
      await loadPlaylists(true);
      if (selectedPlaylistId && activeView === "playlist") {
        await selectPlaylist(selectedPlaylistId, true, false);
      }
    }
  };

  const isRefreshing = loadingPlaylists || loadingDaily || loadingArtist || loadingAlbum;
  const canGoBack = navIndex > 0;
  const canGoForward = navIndex < navStack.length - 1;

  return (
    <header className="flex h-16 shrink-0 items-center justify-between px-6">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canGoBack}
            onClick={() => void goBack()}
            title="后退 (Alt+←)"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E6E8EC] bg-white text-zinc-600 shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition hover:text-[#18181B] active:scale-95 disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!canGoForward}
            onClick={() => void goForward()}
            title="前进 (Alt+→)"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E6E8EC] bg-white text-zinc-600 shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition hover:text-[#18181B] active:scale-95 disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <div className="relative flex w-80 items-center">
            <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-zinc-400" />
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="搜索歌曲、歌手、专辑或歌单..."
              className="h-9 w-full rounded-full border border-[#E6E8EC] bg-white pl-10 pr-8 text-xs text-[#18181B] placeholder-zinc-400 shadow-[0_2px_10px_rgba(15,23,42,0.03)] outline-none transition focus:border-[#2563EB]/50 focus:ring-2 focus:ring-[#2563EB]/10"
            />
            {input && (
              <button
                type="button"
                onClick={() => {
                  setInput("");
                  clearSearch();
                }}
                className="absolute right-2.5 rounded-full p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="h-9 rounded-full bg-[#2563EB] px-4 text-xs font-medium text-white shadow-xs transition hover:bg-[#1D4ED8] active:scale-[0.97]"
          >
            搜索
          </button>
        </form>
      </div>

      <div className="flex items-center gap-2.5">
        <button
          onClick={() => void handleRefresh()}
          disabled={isRefreshing}
          title={activeView === "daily" ? "刷新每日推荐" : "刷新歌单"}
          className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E6E8EC] bg-white text-zinc-500 shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition hover:text-[#18181B] active:scale-95 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
        </button>

        {user && (
          <div className="flex items-center gap-2 rounded-full border border-[#E6E8EC] bg-white py-1 pl-1.5 pr-3 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
            {user.avatar_url && (
              <CoverImage
                src={user.avatar_url}
                size={64}
                alt={user.nickname}
                className="h-6 w-6 rounded-full object-cover"
              />
            )}
            <span className="max-w-[120px] truncate text-xs font-medium text-[#18181B]">
              {user.nickname}
            </span>
            {user.vip_type > 0 && (
              <span className="rounded-full border border-amber-200/80 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                VIP
              </span>
            )}
          </div>
        )}

        <button
          onClick={() => void logout()}
          title="退出登录"
          className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E6E8EC] bg-white text-zinc-500 shadow-[0_2px_10px_rgba(15,23,42,0.03)] transition hover:border-red-200 hover:bg-red-50 hover:text-[#E02D3E] active:scale-95"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
