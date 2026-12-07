import { create } from "zustand";
import { api } from "../api/tauri";
import type {
  DailyRecommendResult,
  PlaylistDetail,
  PlaylistSummary,
  Track,
} from "../types";
import { usePlayerStore } from "./usePlayerStore";

export type ActiveView = "discover" | "daily" | "search" | "playlist";

const HISTORY_KEY = "cloudlite_search_history";
const SEARCH_PAGE_SIZE = 50;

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

  loadPlaylists: (forceRefresh?: boolean) => Promise<void>;
  selectPlaylist: (id: number, forceRefresh?: boolean) => Promise<void>;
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
      set({ loadingPlaylists: false, error: String(e) });
    }
  },

  selectPlaylist: async (id: number, forceRefresh = false) => {
    set({
      activeView: "playlist",
      selectedPlaylistId: id,
      loadingTracks: true,
      error: null,
    });
    try {
      const detail = await api.getPlaylistTracks(id, forceRefresh);
      set({ currentDetail: detail, loadingTracks: false });
    } catch (e) {
      set({ loadingTracks: false, error: String(e) });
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
      set({ loadingDaily: false, error: String(e) });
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
      set({ loadingSearch: false, error: String(e) });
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
      set({ loadingMoreSearch: false, error: String(e) });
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
        .pushNotice("like_error", `收藏操作失败：${String(e)}`);
    }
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
      error: null,
    }),
}));
