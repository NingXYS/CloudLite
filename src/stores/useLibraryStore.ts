import { create } from "zustand";
import { api } from "../api/tauri";
import type {
  DailyRecommendResult,
  PlaylistDetail,
  PlaylistSummary,
  Track,
} from "../types";
import { formatError } from "../utils/error";
import { usePlayerStore } from "./usePlayerStore";

export type ActiveView = "discover" | "daily" | "search" | "playlist";

const HISTORY_KEY = "cloudlite_search_history";
const SEARCH_PAGE_SIZE = 50;
let playlistRequestSeq = 0;

function readSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeSearchHistory(list: string[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

interface LibraryStore {
  activeView: ActiveView;
  playlists: PlaylistSummary[];
  selectedPlaylistId: number | null;
  currentDetail: PlaylistDetail | null;
  loadingPlaylists: boolean;
  loadingTracks: boolean;

  dailyRecommend: DailyRecommendResult | null;
  loadingDaily: boolean;

  searchKeyword: string;
  searchResults: Track[];
  searchTotal: number;
  searchHasMore: boolean;
  loadingSearch: boolean;
  loadingMoreSearch: boolean;
  searchHistory: string[];
  searchInputFocusTick: number;

  likedIds: Set<number>;
  error: string | null;

  collectModalTracks: Track[] | null;
  commentDrawerTrack: Track | null;

  loadPlaylists: (forceRefresh?: boolean) => Promise<void>;
  selectPlaylist: (id: number, forceRefresh?: boolean) => Promise<void>;
  recoverAfterReconnect: () => Promise<void>;
  openDiscoverView: () => void;
  openDailyView: () => Promise<void>;
  loadDailyRecommend: (forceRefresh?: boolean) => Promise<void>;
  openSearchView: (focusInput?: boolean) => void;
  triggerSearchFocus: () => void;
  search: (keyword: string) => Promise<void>;
  loadMoreSearch: () => Promise<void>;
  clearSearch: () => void;
  removeSearchHistory: (kw: string) => void;
  clearSearchHistory: () => void;
  loadLikedIds: () => Promise<void>;
  toggleLike: (songId: number) => Promise<void>;
  applyExternalLikeChange: (songId: number, liked: boolean) => void;

  openCollectModal: (tracks: Track[]) => void;
  closeCollectModal: () => void;
  openCommentDrawer: (track: Track) => void;
  closeCommentDrawer: () => void;

  addTracksToPlaylist: (playlistId: number, tracks: Track[]) => Promise<void>;
  removeTracksFromPlaylist: (playlistId: number, trackIds: number[]) => Promise<void>;
  reorderPlaylistTracks: (playlistId: number, orderedTracks: Track[]) => Promise<void>;
  createPlaylist: (name: string, privacy: boolean) => Promise<PlaylistSummary>;
  renamePlaylist: (playlistId: number, name: string) => Promise<void>;
  deletePlaylist: (playlistId: number) => Promise<void>;

  reset: () => void;
}

export const useLibraryStore = create<LibraryStore>((set, get) => ({
  activeView: "discover",
  playlists: [],
  selectedPlaylistId: null,
  currentDetail: null,
  loadingPlaylists: false,
  loadingTracks: false,

  dailyRecommend: null,
  loadingDaily: false,

  searchKeyword: "",
  searchResults: [],
  searchTotal: 0,
  searchHasMore: false,
  loadingSearch: false,
  loadingMoreSearch: false,
  searchHistory: readSearchHistory(),
  searchInputFocusTick: 0,

  likedIds: new Set<number>(),
  error: null,

  collectModalTracks: null,
  commentDrawerTrack: null,

  loadPlaylists: async (forceRefresh = false) => {
    set({ loadingPlaylists: true, error: null });
    try {
      const playlists = await api.getPlaylists(forceRefresh);
      set({ playlists, loadingPlaylists: false });
      const { selectedPlaylistId, activeView } = get();
      if (!selectedPlaylistId && playlists.length > 0 && activeView === "playlist") {
        await get().selectPlaylist(playlists[0].id, forceRefresh);
      }
    } catch (e) {
      set({ loadingPlaylists: false, error: formatError(e) });
    }
  },

  selectPlaylist: async (id: number, forceRefresh = false) => {
    const seq = ++playlistRequestSeq;
    set({
      activeView: "playlist",
      selectedPlaylistId: id,
      loadingTracks: true,
      error: null,
    });
    try {
      const detail = await api.getPlaylistTracks(id, forceRefresh);
      if (seq !== playlistRequestSeq) return;
      set({ currentDetail: detail, loadingTracks: false });
    } catch (e) {
      if (seq !== playlistRequestSeq) return;
      set((s) => ({
        loadingTracks: false,
        error: formatError(e),
        currentDetail: s.currentDetail?.summary.id === id ? s.currentDetail : null,
      }));
    }
  },

  recoverAfterReconnect: async () => {
    const { playlists, error, activeView, selectedPlaylistId, currentDetail, dailyRecommend } =
      get();
    if (playlists.length === 0 || error) {
      await get().loadPlaylists(false);
    }
    if (activeView === "playlist" && selectedPlaylistId !== null) {
      if (error || currentDetail?.summary.id !== selectedPlaylistId) {
        await get().selectPlaylist(selectedPlaylistId, false);
      }
    } else if (activeView === "daily" && (error || !dailyRecommend)) {
      await get().loadDailyRecommend(false);
    }
  },

  openDiscoverView: () => {
    set({ activeView: "discover", error: null });
  },

  openDailyView: async () => {
    set({ activeView: "daily", error: null });
    if (!get().dailyRecommend) {
      await get().loadDailyRecommend(false);
    }
  },

  loadDailyRecommend: async (forceRefresh = false) => {
    set({ loadingDaily: true, error: null });
    try {
      const res = await api.getDailyRecommend(forceRefresh);
      set({ dailyRecommend: res, loadingDaily: false });
    } catch (e) {
      set({ loadingDaily: false, error: formatError(e) });
    }
  },

  openSearchView: (focusInput = true) => {
    set((s) => ({
      activeView: "search",
      searchInputFocusTick: focusInput ? s.searchInputFocusTick + 1 : s.searchInputFocusTick,
    }));
  },

  triggerSearchFocus: () => {
    set((s) => ({
      activeView: "search",
      searchInputFocusTick: s.searchInputFocusTick + 1,
    }));
  },

  search: async (keyword: string) => {
    const trimmed = keyword.trim();
    if (!trimmed) {
      set({
        searchKeyword: "",
        searchResults: [],
        searchTotal: 0,
        searchHasMore: false,
      });
      return;
    }

    const nextHistory = [
      trimmed,
      ...get().searchHistory.filter((item) => item !== trimmed),
    ].slice(0, 12);
    writeSearchHistory(nextHistory);

    set({
      activeView: "search",
      searchKeyword: trimmed,
      searchHistory: nextHistory,
      loadingSearch: true,
      error: null,
    });

    try {
      const res = await api.searchTracks(trimmed, SEARCH_PAGE_SIZE, 0);
      set({
        searchResults: res.tracks,
        searchTotal: res.total,
        searchHasMore: res.tracks.length < res.total && res.tracks.length > 0,
        loadingSearch: false,
      });
    } catch (e) {
      set({ loadingSearch: false, error: formatError(e) });
    }
  },

  loadMoreSearch: async () => {
    const { searchKeyword, searchResults, searchTotal, loadingMoreSearch, searchHasMore } =
      get();
    if (!searchKeyword || loadingMoreSearch || !searchHasMore) return;

    set({ loadingMoreSearch: true });
    try {
      const res = await api.searchTracks(
        searchKeyword,
        SEARCH_PAGE_SIZE,
        searchResults.length
      );
      const merged = [...searchResults, ...res.tracks];
      set({
        searchResults: merged,
        searchTotal: res.total || searchTotal,
        searchHasMore: res.tracks.length > 0 && merged.length < (res.total || searchTotal),
        loadingMoreSearch: false,
      });
    } catch (e) {
      set({ loadingMoreSearch: false, error: formatError(e) });
    }
  },

  clearSearch: () =>
    set({
      searchKeyword: "",
      searchResults: [],
      searchTotal: 0,
      searchHasMore: false,
    }),

  removeSearchHistory: (kw: string) => {
    const next = get().searchHistory.filter((item) => item !== kw);
    writeSearchHistory(next);
    set({ searchHistory: next });
  },

  clearSearchHistory: () => {
    writeSearchHistory([]);
    set({ searchHistory: [] });
  },

  loadLikedIds: async () => {
    try {
      const ids = await api.getLikedIds();
      set({ likedIds: new Set(ids) });
    } catch {
      // ignore non-fatal liked list error
    }
  },

  toggleLike: async (songId: number) => {
    const prev = get().likedIds;
    const isLiked = prev.has(songId);
    const nextLiked = !isLiked;

    const optimistic = new Set(prev);
    if (nextLiked) {
      optimistic.add(songId);
    } else {
      optimistic.delete(songId);
    }
    set({ likedIds: optimistic });

    try {
      await api.toggleLike(songId, nextLiked);
      usePlayerStore
        .getState()
        .pushNotice(
          "like_updated",
          nextLiked ? "已添加到「我喜欢的音乐」" : "已从「我喜欢的音乐」移除"
        );
    } catch (e) {
      set({ likedIds: prev });
      usePlayerStore
        .getState()
        .pushNotice("like_error", `收藏操作失败：${formatError(e)}`);
    }
  },

  applyExternalLikeChange: (songId, liked) => {
    set((s) => {
      const next = new Set(s.likedIds);
      if (liked) next.add(songId);
      else next.delete(songId);
      return { likedIds: next };
    });
  },

  openCollectModal: (tracks) => set({ collectModalTracks: tracks }),
  closeCollectModal: () => set({ collectModalTracks: null }),
  openCommentDrawer: (track) => {
    usePlayerStore.getState().setQueueOpen(false);
    set({ commentDrawerTrack: track });
  },
  closeCommentDrawer: () => set({ commentDrawerTrack: null }),

  addTracksToPlaylist: async (playlistId, tracks) => {
    const ids = tracks.map((t) => t.id);
    if (ids.length === 0) return;
    await api.addTracksToPlaylist(playlistId, ids);

    const target = get().playlists.find((p) => p.id === playlistId);
    set((s) => ({
      playlists: s.playlists.map((p) =>
        p.id === playlistId ? { ...p, track_count: p.track_count + ids.length } : p
      ),
    }));
    if (get().selectedPlaylistId === playlistId) {
      await get().selectPlaylist(playlistId, true);
    }
    usePlayerStore
      .getState()
      .pushNotice(
        "playlist_add",
        `已收藏到「${target?.name ?? "歌单"}」`
      );
  },

  removeTracksFromPlaylist: async (playlistId, trackIds) => {
    if (trackIds.length === 0) return;
    const target = get().playlists.find((p) => p.id === playlistId);
    const isLikedPlaylist = Boolean(target?.is_liked);
    await api.removeTracksFromPlaylist(playlistId, trackIds, isLikedPlaylist);

    const removeSet = new Set(trackIds);
    set((s) => {
      const nextLiked = isLikedPlaylist ? new Set(s.likedIds) : s.likedIds;
      if (isLikedPlaylist) {
        for (const id of trackIds) nextLiked.delete(id);
      }
      const nextDetail =
        s.currentDetail && s.currentDetail.summary.id === playlistId
          ? {
              ...s.currentDetail,
              tracks: s.currentDetail.tracks.filter((t) => !removeSet.has(t.id)),
              summary: {
                ...s.currentDetail.summary,
                track_count: Math.max(0, s.currentDetail.summary.track_count - trackIds.length),
              },
            }
          : s.currentDetail;
      return {
        likedIds: nextLiked,
        currentDetail: nextDetail,
        playlists: s.playlists.map((p) =>
          p.id === playlistId
            ? { ...p, track_count: Math.max(0, p.track_count - trackIds.length) }
            : p
        ),
      };
    });
    usePlayerStore
      .getState()
      .pushNotice("playlist_remove", `已移除 ${trackIds.length} 首歌曲`);
  },

  reorderPlaylistTracks: async (playlistId, orderedTracks) => {
    const ids = orderedTracks.map((t) => t.id);
    await api.reorderPlaylistTracks(playlistId, ids);
    set((s) => ({
      currentDetail:
        s.currentDetail && s.currentDetail.summary.id === playlistId
          ? { ...s.currentDetail, tracks: orderedTracks }
          : s.currentDetail,
    }));
    usePlayerStore.getState().pushNotice("playlist_reorder", "歌单排序已保存");
  },

  createPlaylist: async (name, privacy) => {
    const created = await api.createPlaylist(name, privacy);
    set((s) => {
      const liked = s.playlists.filter((p) => p.is_liked);
      const rest = s.playlists.filter((p) => !p.is_liked);
      return { playlists: [...liked, created, ...rest] };
    });
    usePlayerStore
      .getState()
      .pushNotice("playlist_create", `已创建歌单「${created.name}」`);
    return created;
  },

  renamePlaylist: async (playlistId, name) => {
    const trimmed = name.trim();
    await api.renamePlaylist(playlistId, trimmed);
    set((s) => ({
      playlists: s.playlists.map((p) =>
        p.id === playlistId ? { ...p, name: trimmed } : p
      ),
      currentDetail:
        s.currentDetail && s.currentDetail.summary.id === playlistId
          ? {
              ...s.currentDetail,
              summary: { ...s.currentDetail.summary, name: trimmed },
            }
          : s.currentDetail,
    }));
    usePlayerStore.getState().pushNotice("playlist_rename", `已重命名为「${trimmed}」`);
  },

  deletePlaylist: async (playlistId) => {
    const target = get().playlists.find((p) => p.id === playlistId);
    await api.deletePlaylist(playlistId);
    set((s) => {
      const isViewing = s.selectedPlaylistId === playlistId;
      return {
        playlists: s.playlists.filter((p) => p.id !== playlistId),
        selectedPlaylistId: isViewing ? null : s.selectedPlaylistId,
        currentDetail: isViewing ? null : s.currentDetail,
        activeView: isViewing ? "discover" : s.activeView,
      };
    });
    usePlayerStore
      .getState()
      .pushNotice("playlist_delete", `已删除歌单「${target?.name ?? ""}」`);
  },

  reset: () =>
    set({
      activeView: "discover",
      playlists: [],
      selectedPlaylistId: null,
      currentDetail: null,
      dailyRecommend: null,
      searchKeyword: "",
      searchResults: [],
      searchTotal: 0,
      searchHasMore: false,
      likedIds: new Set<number>(),
      collectModalTracks: null,
      commentDrawerTrack: null,
      error: null,
    }),
}));
