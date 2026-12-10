import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  LogOut,
  Moon,
  RefreshCw,
  Search,
  Sun,
  X,
} from "lucide-react";
import { useAuthStore } from "../stores/useAuthStore";
import { useLibraryStore } from "../stores/useLibraryStore";
import { useNetworkStore } from "../stores/useNetworkStore";
import { useThemeStore } from "../stores/useThemeStore";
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
  const loadRecentPlays = useLibraryStore((s) => s.loadRecentPlays);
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
  const loadingRecent = useLibraryStore((s) => s.loadingRecent);
  const loadingArtist = useLibraryStore((s) => s.loadingArtist);
  const loadingAlbum = useLibraryStore((s) => s.loadingAlbum);

  const themeMode = useThemeStore((s) => s.mode);
  const toggleThemeMode = useThemeStore((s) => s.toggleMode);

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
    } else if (activeView === "recent") {
      await loadRecentPlays(true);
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

  const isRefreshing =
    loadingPlaylists || loadingDaily || loadingRecent || loadingArtist || loadingAlbum;
  const canGoBack = navIndex > 0;
  const canGoForward = navIndex < navStack.length - 1;

  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-3 px-0.5">
      {/* 左：悬浮前进后退胶囊 */}
      <div className="liquid-glass-pill flex h-10 shrink-0 items-center gap-0.5 rounded-full px-1">
        <button
          type="button"
          disabled={!canGoBack}
          onClick={() => void goBack()}
          title="后退 (Alt+←)"
          className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--cl-muted)] transition hover:bg-black/[0.05] hover:text-[var(--cl-ink)] active:scale-95 disabled:opacity-30 dark:hover:bg-white/10"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={!canGoForward}
          onClick={() => void goForward()}
          title="前进 (Alt+→)"
          className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--cl-muted)] transition hover:bg-black/[0.05] hover:text-[var(--cl-ink)] active:scale-95 disabled:opacity-30 dark:hover:bg-white/10"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* 中：通透液态玻璃搜索胶囊（内嵌网易云红玻璃搜索按钮） */}
      <form
        onSubmit={handleSubmit}
        className="glass-input flex h-10 w-full max-w-[420px] items-center rounded-full pl-3.5 pr-1 transition"
      >
        <Search className="h-4 w-4 shrink-0 text-[var(--cl-silver)]" />
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="搜索歌曲、歌手、专辑或歌单..."
          className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-xs text-[var(--cl-ink)] placeholder-[var(--cl-silver)] outline-none"
        />
        {input && (
          <button
            type="button"
            onClick={() => {
              setInput("");
              clearSearch();
            }}
            className="mr-1 rounded-full p-1 text-[var(--cl-silver)] transition hover:bg-black/[0.06] hover:text-[var(--cl-ink)] dark:hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="submit"
          className="glass-cta h-8 shrink-0 rounded-full px-4 text-xs font-medium"
        >
          搜索
        </button>
      </form>

      {/* 右：独立悬浮工具胶囊（刷新 / 日夜液态玻璃切换 / 用户胶囊 / 退出） */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={isRefreshing}
          title={
            activeView === "daily"
              ? "刷新每日推荐"
              : activeView === "recent"
                ? "同步最近播放"
                : "刷新歌单"
          }
          className="liquid-glass-pill flex h-10 w-10 items-center justify-center rounded-full text-[var(--cl-muted)] transition hover:text-[var(--cl-ink)] active:scale-95 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
        </button>

        <button
          type="button"
          onClick={toggleThemeMode}
          title={themeMode === "light" ? "切换深色液态玻璃" : "切换浅色光感玻璃"}
          aria-label="切换明暗液态玻璃主题"
          className="liquid-glass-pill flex h-10 w-10 items-center justify-center rounded-full text-[var(--cl-muted)] transition hover:text-[var(--cl-primary)] active:scale-95"
        >
          {themeMode === "light" ? (
            <Moon className="h-4 w-4" />
          ) : (
            <Sun className="h-4 w-4 text-amber-300" />
          )}
        </button>

        {user && (
          <div className="liquid-glass-pill flex h-10 items-center gap-2 rounded-full py-1 pl-1.5 pr-3">
            {user.avatar_url && (
              <CoverImage
                src={user.avatar_url}
                size={64}
                alt={user.nickname}
                className="h-7 w-7 rounded-full object-cover ring-1 ring-white/70 dark:ring-white/20"
              />
            )}
            <span className="max-w-[110px] truncate text-xs font-medium text-[var(--cl-ink)]">
              {user.nickname}
            </span>
            {user.vip_type > 0 && (
              <span className="rounded-full border border-[var(--cl-primary-border)] bg-[var(--cl-primary-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--cl-primary)]">
                VIP
              </span>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => void logout()}
          title="退出登录"
          className="liquid-glass-pill flex h-10 w-10 items-center justify-center rounded-full text-[var(--cl-muted)] transition hover:text-[var(--cl-primary)] active:scale-95"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
