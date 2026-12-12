import { lazy, Suspense, useEffect } from "react";
import { api, events } from "./api/tauri";
import { AmbientShellBackdrop } from "./components/AmbientShellBackdrop";
import { DiscoverView } from "./components/DiscoverView";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { PlayerBar } from "./components/PlayerBar";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { useAuthStore } from "./stores/useAuthStore";
import { useLibraryStore } from "./stores/useLibraryStore";
import { useNetworkStore } from "./stores/useNetworkStore";
import { usePlayerStore } from "./stores/usePlayerStore";
import "./stores/useThemeStore";

const AuthModal = lazy(() =>
  import("./components/AuthModal").then((m) => ({ default: m.AuthModal }))
);
const TrackList = lazy(() =>
  import("./components/TrackList").then((m) => ({ default: m.TrackList }))
);
const DailyRecommendView = lazy(() =>
  import("./components/DailyRecommendView").then((m) => ({
    default: m.DailyRecommendView,
  }))
);
const RecentPlaysView = lazy(() =>
  import("./components/RecentPlaysView").then((m) => ({
    default: m.RecentPlaysView,
  }))
);
const SearchView = lazy(() =>
  import("./components/SearchView").then((m) => ({ default: m.SearchView }))
);
const ArtistDetailView = lazy(() =>
  import("./components/ArtistDetailView").then((m) => ({
    default: m.ArtistDetailView,
  }))
);
const AlbumDetailView = lazy(() =>
  import("./components/AlbumDetailView").then((m) => ({
    default: m.AlbumDetailView,
  }))
);
const QueueDrawer = lazy(() =>
  import("./components/QueueDrawer").then((m) => ({ default: m.QueueDrawer }))
);
const CommentDrawer = lazy(() =>
  import("./components/CommentDrawer").then((m) => ({
    default: m.CommentDrawer,
  }))
);
const NowPlayingView = lazy(() =>
  import("./components/NowPlayingView").then((m) => ({
    default: m.NowPlayingView,
  }))
);
const CollectToPlaylistModal = lazy(() =>
  import("./components/CollectToPlaylistModal").then((m) => ({
    default: m.CollectToPlaylistModal,
  }))
);

function ViewFallback() {
  return (
    <div className="flex flex-1 items-center justify-center text-xs text-[var(--cl-silver)]">
      加载中...
    </div>
  );
}

export function App() {
  const initialized = useAuthStore((s) => s.initialized);
  const authenticated = useAuthStore((s) => s.authenticated);
  const initAuth = useAuthStore((s) => s.init);

  const activeView = useLibraryStore((s) => s.activeView);
  const loadPlaylists = useLibraryStore((s) => s.loadPlaylists);
  const loadDailyRecommend = useLibraryStore((s) => s.loadDailyRecommend);
  const loadLikedIds = useLibraryStore((s) => s.loadLikedIds);
  const resetLibrary = useLibraryStore((s) => s.reset);
  const hasCommentDrawer = useLibraryStore((s) => s.commentDrawerTrack !== null);
  const hasCollectModal = useLibraryStore(
    (s) => Boolean(s.collectModalTracks && s.collectModalTracks.length > 0)
  );

  const initPlayer = usePlayerStore((s) => s.init);
  const notice = usePlayerStore((s) => s.notice);
  const queueOpen = usePlayerStore((s) => s.queueOpen);
  const hasCurrentTrack = usePlayerStore((s) => s.snapshot.current_track !== null);
  const detailOpen = usePlayerStore((s) => s.detailOpen);

  const statusBanner = useNetworkStore((s) => s.statusBanner);
  const initNetworkListeners = useNetworkStore((s) => s.initNetworkListeners);

  // 全局窗口可见性同步：隐藏/最小化至托盘时通过 CSS 变量暂停全部动画，降低后台 CPU/GPU 占用
  useEffect(() => {
    const syncVisibility = () => {
      document.documentElement.dataset.hidden = document.hidden ? "true" : "false";
    };
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);

  useEffect(() => {
    const disposeAuthPromise = initAuth();
    const disposePlayerPromise = initPlayer();
    const unlistenNet = initNetworkListeners();
    const unlistenLikePromise = events.onLibraryLikeChanged(({ song_id, liked }) => {
      useLibraryStore.getState().applyExternalLikeChange(song_id, liked);
    });
    const unlistenRecentPromise = events.onLibraryRecentChanged((items) => {
      useLibraryStore.getState().applyRecentPlaysUpdate(items);
    });
    return () => {
      void disposeAuthPromise.then((dispose) => dispose());
      void disposePlayerPromise.then((dispose) => dispose());
      unlistenNet();
      void unlistenLikePromise.then((unlisten) => unlisten());
      void unlistenRecentPromise.then((unlisten) => unlisten());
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

      if (inInput) return;

      if (document.querySelector('[data-modal-open="true"]')) {
        return;
      }

      if (e.key === "Tab") {
        e.preventDefault();
        return;
      }

      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        void useLibraryStore.getState().goBack();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        void useLibraryStore.getState().goForward();
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        void api.togglePause();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "ArrowRight") {
        e.preventDefault();
        void api.next();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "ArrowLeft") {
        e.preventDefault();
        void api.prev();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        const { position_secs, duration_secs } = usePlayerStore.getState().progress;
        const targetPos =
          duration_secs > 0
            ? Math.min(duration_secs, position_secs + 5)
            : position_secs + 5;
        void api.seek(targetPos);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === "ArrowLeft") {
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
  }, []);

  if (!initialized) {
    return (
      <div className="relative flex h-full items-center justify-center text-xs text-[var(--cl-muted)]">
        <AmbientShellBackdrop />
        <span className="liquid-glass-pill relative z-10 rounded-full px-4 py-2 font-medium">
          正在初始化 CloudLite...
        </span>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="relative h-full">
        <AmbientShellBackdrop />
        <div className="relative z-10 h-full">
          <Suspense fallback={<ViewFallback />}>
            <AuthModal />
          </Suspense>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full flex-col text-[var(--cl-ink)]">
      <AmbientShellBackdrop />

      <div className="relative z-10 flex min-h-0 flex-1 gap-3 p-3">
        <Sidebar />

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <TopBar />
          <div className="glass-island relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[24px]">
            <ErrorBoundary>
              <Suspense fallback={<ViewFallback />}>
                {activeView === "discover" ? (
                  <DiscoverView />
                ) : activeView === "daily" ? (
                  <DailyRecommendView />
                ) : activeView === "recent" ? (
                  <RecentPlaysView />
                ) : activeView === "search" ? (
                  <SearchView />
                ) : activeView === "artist" ? (
                  <ArtistDetailView />
                ) : activeView === "album" ? (
                  <AlbumDetailView />
                ) : (
                  <TrackList />
                )}
              </Suspense>
            </ErrorBoundary>
          </div>
          <PlayerBar />
        </div>

        {queueOpen && (
          <Suspense fallback={null}>
            <QueueDrawer />
          </Suspense>
        )}
        {hasCommentDrawer && (
          <Suspense fallback={null}>
            <CommentDrawer />
          </Suspense>
        )}
      </div>

      {(hasCurrentTrack || detailOpen) && (
        <ErrorBoundary>
          <Suspense fallback={null}>
            <NowPlayingView />
          </Suspense>
        </ErrorBoundary>
      )}
      {hasCollectModal && (
        <Suspense fallback={null}>
          <CollectToPlaylistModal />
        </Suspense>
      )}

      {statusBanner && (
        <div
          className={`pointer-events-none fixed top-4 left-1/2 z-[60] -translate-x-1/2 rounded-full border px-4 py-1.5 text-[11px] font-medium shadow-lg backdrop-blur-xl ${
            statusBanner === "offline"
              ? "border-amber-300/60 bg-amber-50/90 text-amber-800 dark:border-amber-400/30 dark:bg-amber-950/80 dark:text-amber-200"
              : "border-emerald-300/60 bg-emerald-50/90 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-950/80 dark:text-emerald-200"
          }`}
        >
          {statusBanner === "offline"
            ? "网络已断开，当前展示本地缓存"
            : "网络已恢复，正在同步内容"}
        </div>
      )}

      {notice && (
        <div className="liquid-glass-popover pointer-events-none fixed bottom-24 left-1/2 z-[60] -translate-x-1/2 rounded-full px-4 py-2 text-xs font-medium text-[var(--cl-ink)]">
          {notice.message}
        </div>
      )}
    </div>
  );
}

export default App;
