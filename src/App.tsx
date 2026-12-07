import { useEffect } from "react";
import { api, events } from "./api/tauri";
import { AuthModal } from "./components/AuthModal";
import { CollectToPlaylistModal } from "./components/CollectToPlaylistModal";
import { CommentDrawer } from "./components/CommentDrawer";
import { DailyRecommendView } from "./components/DailyRecommendView";
import { DiscoverView } from "./components/DiscoverView";
import { NowPlayingView } from "./components/NowPlayingView";
import { PlayerBar } from "./components/PlayerBar";
import { QueueDrawer } from "./components/QueueDrawer";
import { SearchView } from "./components/SearchView";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { TrackList } from "./components/TrackList";
import { useAuthStore } from "./stores/useAuthStore";
import { useLibraryStore } from "./stores/useLibraryStore";
import { useNetworkStore } from "./stores/useNetworkStore";
import { usePlayerStore } from "./stores/usePlayerStore";

export function App() {
  const { initialized, authenticated, init: initAuth } = useAuthStore();
  const activeView = useLibraryStore((s) => s.activeView);
  const loadPlaylists = useLibraryStore((s) => s.loadPlaylists);
  const loadDailyRecommend = useLibraryStore((s) => s.loadDailyRecommend);
  const loadLikedIds = useLibraryStore((s) => s.loadLikedIds);
  const resetLibrary = useLibraryStore((s) => s.reset);
  const triggerSearchFocus = useLibraryStore((s) => s.triggerSearchFocus);
  const { init: initPlayer, notice } = usePlayerStore();
  const statusBanner = useNetworkStore((s) => s.statusBanner);
  const initNetworkListeners = useNetworkStore((s) => s.initNetworkListeners);

  useEffect(() => {
    void initAuth();
    void initPlayer();
    const unlistenNet = initNetworkListeners();
    const unlistenLikePromise = events.onLibraryLikeChanged(({ song_id, liked }) => {
      useLibraryStore.getState().applyExternalLikeChange(song_id, liked);
    });
    return () => {
      unlistenNet();
      void unlistenLikePromise.then((unlisten) => unlisten());
    };
  }, [initAuth, initPlayer, initNetworkListeners]);

  useEffect(() => {
    if (authenticated) {
      void loadPlaylists(false);
      void loadLikedIds();
      void loadDailyRecommend(false);
    } else {
      resetLibrary();
    }
  }, [authenticated, loadPlaylists, loadLikedIds, loadDailyRecommend, resetLibrary]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "q") {
        e.preventDefault();
        void api.appQuit();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        usePlayerStore.getState().setDetailOpen(false);
        triggerSearchFocus();
        return;
      }

      if (e.key === "Escape") {
        const ls = useLibraryStore.getState();
        if (ls.collectModalTracks) {
          ls.closeCollectModal();
          return;
        }
        const ps = usePlayerStore.getState();
        if (ps.detailOpen) {
          ps.setDetailOpen(false);
          return;
        }
        if (ls.commentDrawerTrack) {
          ls.closeCommentDrawer();
          return;
        }
        if (ps.queueOpen) {
          ps.setQueueOpen(false);
          return;
        }
      }

      if (inInput) return;

      if (e.code === "Space") {
        e.preventDefault();
        void api.togglePause();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "ArrowRight") {
        e.preventDefault();
        void api.next();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "ArrowLeft") {
        e.preventDefault();
        void api.prev();
      } else if (!e.ctrlKey && !e.metaKey && e.key === "ArrowRight") {
        e.preventDefault();
        const pos = usePlayerStore.getState().progress.position_secs;
        void api.seek(pos + 5);
      } else if (!e.ctrlKey && !e.metaKey && e.key === "ArrowLeft") {
        e.preventDefault();
        const pos = usePlayerStore.getState().progress.position_secs;
        void api.seek(Math.max(0, pos - 5));
      } else if (
        (e.ctrlKey || e.metaKey || usePlayerStore.getState().detailOpen) &&
        e.key === "ArrowUp"
      ) {
        e.preventDefault();
        const vol = usePlayerStore.getState().snapshot.volume;
        void api.setVolume(Math.min(100, vol + 5));
      } else if (
        (e.ctrlKey || e.metaKey || usePlayerStore.getState().detailOpen) &&
        e.key === "ArrowDown"
      ) {
        e.preventDefault();
        const vol = usePlayerStore.getState().snapshot.volume;
        void api.setVolume(Math.max(0, vol - 5));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [triggerSearchFocus]);

  if (!initialized) {
    return (
      <div className="flex h-full items-center justify-center bg-[#F3F4F6] text-xs text-zinc-400">
        正在初始化 CloudLite...
      </div>
    );
  }

  if (!authenticated) {
    return <AuthModal />;
  }

  return (
    <div className="relative flex h-full flex-col bg-[#F3F4F6] text-[#18181B]">
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          {activeView === "discover" ? (
            <DiscoverView />
          ) : activeView === "daily" ? (
            <DailyRecommendView />
          ) : activeView === "search" ? (
            <SearchView />
          ) : (
            <TrackList />
          )}
        </div>
        <QueueDrawer />
        <CommentDrawer />
      </div>
      <PlayerBar />
      <NowPlayingView />
      <CollectToPlaylistModal />

      {statusBanner && (
        <div
          className={`pointer-events-none fixed top-3 left-1/2 z-[60] -translate-x-1/2 rounded-full border px-3.5 py-1 text-[11px] font-medium shadow-md backdrop-blur-md ${
            statusBanner === "offline"
              ? "border-amber-200 bg-amber-50/95 text-amber-800"
              : "border-emerald-200 bg-emerald-50/95 text-emerald-700"
          }`}
        >
          {statusBanner === "offline"
            ? "网络已断开，当前展示本地缓存"
            : "网络已恢复，正在同步内容"}
        </div>
      )}

      {notice && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-[60] -translate-x-1/2 rounded-full border border-zinc-200 bg-white/95 px-4 py-2 text-xs font-medium text-zinc-700 shadow-lg backdrop-blur-md">
          {notice.message}
        </div>
      )}
    </div>
  );
}

export default App;
