import { create } from "zustand";
import { api } from "../api/tauri";
import type {
  AlbumDetail,
  AlbumSummary,
  ArtistDetail,
  ArtistSummary,
  DailyRecommendResult,
  PlaylistDetail,
  PlaylistSummary,
  RecentPlayItem,
  SearchPlaylistItem,
  SearchTab,
  Track,
} from "../types";
import { formatError } from "../utils/error";
import { prefetchCovers } from "../utils/imageCache";
import { usePlayerStore } from "./usePlayerStore";

export type ActiveView =
  | "discover"
  | "daily"
  | "recent"
  | "search"
  | "playlist"
  | "artist"
  | "album";

export interface NavEntry {
  view: ActiveView;
  id?: number;
}

const HISTORY_KEY = "cloudlite_search_history";
const SEARCH_PAGE_SIZE = 50;
const GRID_PAGE_SIZE = 30;
const NAV_STACK_LIMIT = 50;
const MAX_PLAYLIST_PREVIEWS = 60;
const MAX_WARMED_PLAYLIST_IDS = 200;
let playlistRequestSeq = 0;
let searchRequestSeq = 0;
let artistRequestSeq = 0;
let artistAlbumsRequestSeq = 0;
let albumRequestSeq = 0;
const warmedPlaylistCoverIds = new Set<number>();

function setCappedPreview(
  prev: Record<number, Track[]>,
  entries: Array<[number, Track[]]>
): Record<number, Track[]> {
  const next: Record<number, Track[]> = { ...prev };
  for (const [id, tracks] of entries) {
    next[id] = tracks;
  }
  const keys = Object.keys(next);
  if (keys.length > MAX_PLAYLIST_PREVIEWS) {
    const excess = keys.length - MAX_PLAYLIST_PREVIEWS;
    for (let i = 0; i < excess; i++) {
      delete next[Number(keys[i])];
    }
  }
  return next;
}

function sameNavEntry(a: NavEntry, b: NavEntry): boolean {
  return a.view === b.view && a.id === b.id;
}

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
  navStack: NavEntry[];
  navIndex: number;

  playlists: PlaylistSummary[];
  selectedPlaylistId: number | null;
  currentDetail: PlaylistDetail | null;
  loadingPlaylists: boolean;
  loadingTracks: boolean;

  dailyRecommend: DailyRecommendResult | null;
  loadingDaily: boolean;

  recentPlays: RecentPlayItem[];
  recentPlaysLoaded: boolean;
  loadingRecent: boolean;

  searchKeyword: string;
  searchTab: SearchTab;
  searchResults: Track[];
  searchTotal: number;
  searchHasMore: boolean;
  searchSongsLoaded: boolean;

  searchArtists: ArtistSummary[];
  searchArtistsTotal: number;
  searchArtistsHasMore: boolean;
  searchArtistsLoaded: boolean;

  searchAlbums: AlbumSummary[];
  searchAlbumsTotal: number;
  searchAlbumsHasMore: boolean;
  searchAlbumsLoaded: boolean;

  searchPlaylists: SearchPlaylistItem[];
  searchPlaylistsTotal: number;
  searchPlaylistsHasMore: boolean;
  searchPlaylistsLoaded: boolean;

  loadingSearch: boolean;
  loadingMoreSearch: boolean;
  searchHistory: string[];
  searchInputFocusTick: number;

  selectedArtistId: number | null;
  currentArtistDetail: ArtistDetail | null;
  artistAlbums: AlbumSummary[];
  artistAlbumsHasMore: boolean;
  artistAlbumsLoaded: boolean;
  loadingArtist: boolean;
  loadingArtistAlbums: boolean;

  selectedAlbumId: number | null;
  currentAlbumDetail: AlbumDetail | null;
  loadingAlbum: boolean;

  playlistPreviews: Record<number, Track[]>;
  loadingPreviewIds: Record<number, boolean>;

  likedIds: Set<number>;
  error: string | null;

  collectModalTracks: Track[] | null;
  commentDrawerTrack: Track | null;

  loadPlaylists: (forceRefresh?: boolean) => Promise<void>;
  selectPlaylist: (id: number, forceRefresh?: boolean, pushHistory?: boolean) => Promise<void>;
  subscribePlaylist: (playlistId: number, subscribe: boolean) => Promise<void>;
  openArtist: (artistId: number, pushHistory?: boolean) => Promise<void>;
  loadArtistAlbums: (artistId: number, append?: boolean) => Promise<void>;
  openAlbum: (albumId: number, pushHistory?: boolean) => Promise<void>;
  fetchPlaylistPreview: (playlistId: number) => Promise<void>;
  prefetchPlaylistPreviews: (playlistIds: number[]) => Promise<void>;
  warmPlaylistCovers: (playlistId: number) => void;
  goBack: () => Promise<void>;
  goForward: () => Promise<void>;
  recoverAfterReconnect: () => Promise<void>;
  openDiscoverView: (pushHistory?: boolean) => void;
  openDailyView: (pushHistory?: boolean) => Promise<void>;
  loadDailyRecommend: (forceRefresh?: boolean) => Promise<void>;
  openRecentView: (pushHistory?: boolean) => Promise<void>;
  loadRecentPlays: (syncCloud?: boolean) => Promise<void>;
  removeRecentPlay: (songId: number) => Promise<void>;
  clearRecentPlays: () => Promise<void>;
  applyRecentPlaysUpdate: (items: RecentPlayItem[]) => void;
  openSearchView: (focusInput?: boolean, pushHistory?: boolean) => void;
  triggerSearchFocus: () => void;
  setSearchTab: (tab: SearchTab) => Promise<void>;
  search: (keyword: string, tab?: SearchTab) => Promise<void>;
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
  navStack: [{ view: "discover" }],
  navIndex: 0,

  playlists: [],
  selectedPlaylistId: null,
  currentDetail: null,
  loadingPlaylists: false,
  loadingTracks: false,

  dailyRecommend: null,
  loadingDaily: false,

  recentPlays: [],
  recentPlaysLoaded: false,
  loadingRecent: false,

  searchKeyword: "",
  searchTab: "song",
  searchResults: [],
  searchTotal: 0,
  searchHasMore: false,
  searchSongsLoaded: false,

  searchArtists: [],
  searchArtistsTotal: 0,
  searchArtistsHasMore: false,
  searchArtistsLoaded: false,

  searchAlbums: [],
  searchAlbumsTotal: 0,
  searchAlbumsHasMore: false,
  searchAlbumsLoaded: false,

  searchPlaylists: [],
  searchPlaylistsTotal: 0,
  searchPlaylistsHasMore: false,
  searchPlaylistsLoaded: false,

  loadingSearch: false,
  loadingMoreSearch: false,
  searchHistory: readSearchHistory(),
  searchInputFocusTick: 0,

  selectedArtistId: null,
  currentArtistDetail: null,
  artistAlbums: [],
  artistAlbumsHasMore: false,
  artistAlbumsLoaded: false,
  loadingArtist: false,
  loadingArtistAlbums: false,

  selectedAlbumId: null,
  currentAlbumDetail: null,
  loadingAlbum: false,

  playlistPreviews: {},
  loadingPreviewIds: {},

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

  selectPlaylist: async (id: number, forceRefresh = false, pushHistory = true) => {
    const seq = ++playlistRequestSeq;
    set((s) => {
      const nextNav = pushHistory ? pushNavState(s.navStack, s.navIndex, { view: "playlist", id }) : null;
      const samePlaylist = s.currentDetail?.summary.id === id;
      const summaryFromList = s.playlists.find((p) => p.id === id);
      return {
        activeView: "playlist",
        selectedPlaylistId: id,
        loadingTracks: true,
        error: null,
        currentDetail: samePlaylist
          ? s.currentDetail
          : summaryFromList
            ? { summary: summaryFromList, tracks: [], updated_at: 0 }
            : null,
        ...(nextNav ?? {}),
      };
    });
    try {
      const detail = await api.getPlaylistTracks(id, forceRefresh);
      if (seq !== playlistRequestSeq) return;
      prefetchCovers(
        detail.tracks.slice(0, 12).map((t) => t.cover_url),
        80
      );
      set((s) => ({
        currentDetail: detail,
        loadingTracks: false,
        playlistPreviews: setCappedPreview(s.playlistPreviews, [
          [id, detail.tracks.slice(0, 10)],
        ]),
      }));
    } catch (e) {
      if (seq !== playlistRequestSeq) return;
      set((s) => ({
        loadingTracks: false,
        error: formatError(e),
        currentDetail: s.currentDetail?.summary.id === id ? s.currentDetail : null,
      }));
    }
  },

  subscribePlaylist: async (playlistId: number, subscribe: boolean) => {
    await api.subscribePlaylist(playlistId, subscribe);
    set((s) => ({
      currentDetail:
        s.currentDetail && s.currentDetail.summary.id === playlistId
          ? {
              ...s.currentDetail,
              summary: { ...s.currentDetail.summary, subscribed: subscribe },
            }
          : s.currentDetail,
    }));
    await get().loadPlaylists(true);
    usePlayerStore
      .getState()
      .pushNotice("playlist_subscribe", subscribe ? "已收藏歌单" : "已取消收藏歌单");
  },

  openArtist: async (artistId: number, pushHistory = true) => {
    if (!artistId || artistId <= 0) return;
    const seq = ++artistRequestSeq;
    artistAlbumsRequestSeq++;
    set((s) => {
      const nextNav = pushHistory ? pushNavState(s.navStack, s.navIndex, { view: "artist", id: artistId }) : null;
      const sameArtist = s.currentArtistDetail?.artist.id === artistId;
      return {
        activeView: "artist",
        selectedArtistId: artistId,
        loadingArtist: true,
        loadingArtistAlbums: false,
        error: null,
        currentArtistDetail: sameArtist ? s.currentArtistDetail : null,
        artistAlbums: sameArtist ? s.artistAlbums : [],
        artistAlbumsHasMore: sameArtist ? s.artistAlbumsHasMore : false,
        artistAlbumsLoaded: sameArtist ? s.artistAlbumsLoaded : false,
        ...(nextNav ?? {}),
      };
    });
    try {
      const detail = await api.getArtistDetail(artistId);
      if (seq !== artistRequestSeq) return;
      prefetchCovers(
        detail.hot_tracks.slice(0, 12).map((t) => t.cover_url),
        80
      );
      set({ currentArtistDetail: detail, loadingArtist: false });
    } catch (e) {
      if (seq !== artistRequestSeq) return;
      set({ loadingArtist: false, error: formatError(e) });
    }
  },

  loadArtistAlbums: async (artistId: number, append = false) => {
    const { loadingArtistAlbums, artistAlbums, artistAlbumsHasMore } = get();
    if (loadingArtistAlbums) return;
    if (append && !artistAlbumsHasMore) return;
    const seq = ++artistAlbumsRequestSeq;
    const offset = append ? artistAlbums.length : 0;
    set({ loadingArtistAlbums: true });
    try {
      const page = await api.getArtistAlbums(artistId, GRID_PAGE_SIZE, offset);
      if (seq !== artistAlbumsRequestSeq || get().selectedArtistId !== artistId) return;
      set({
        artistAlbums: append ? [...artistAlbums, ...page.albums] : page.albums,
        artistAlbumsHasMore: page.has_more,
        artistAlbumsLoaded: true,
        loadingArtistAlbums: false,
      });
    } catch (e) {
      if (seq !== artistAlbumsRequestSeq) return;
      set({ loadingArtistAlbums: false, artistAlbumsLoaded: true });
      usePlayerStore.getState().pushNotice("artist_albums_err", `加载专辑失败：${formatError(e)}`);
    }
  },

  openAlbum: async (albumId: number, pushHistory = true) => {
    if (!albumId || albumId <= 0) return;
    const seq = ++albumRequestSeq;
    set((s) => {
      const nextNav = pushHistory ? pushNavState(s.navStack, s.navIndex, { view: "album", id: albumId }) : null;
      const sameAlbum = s.currentAlbumDetail?.album.id === albumId;
      return {
        activeView: "album",
        selectedAlbumId: albumId,
        loadingAlbum: true,
        error: null,
        currentAlbumDetail: sameAlbum ? s.currentAlbumDetail : null,
        ...(nextNav ?? {}),
      };
    });
    try {
      const detail = await api.getAlbumDetail(albumId);
      if (seq !== albumRequestSeq) return;
      prefetchCovers(
        detail.tracks.slice(0, 12).map((t) => t.cover_url),
        80
      );
      set({ currentAlbumDetail: detail, loadingAlbum: false });
    } catch (e) {
      if (seq !== albumRequestSeq) return;
      set({ loadingAlbum: false, error: formatError(e) });
    }
  },

  fetchPlaylistPreview: async (playlistId: number) => {
    const { playlistPreviews, loadingPreviewIds } = get();
    if (playlistPreviews[playlistId] !== undefined || loadingPreviewIds[playlistId]) {
      return;
    }
    set((s) => ({
      loadingPreviewIds: { ...s.loadingPreviewIds, [playlistId]: true },
    }));
    try {
      const tracks = await api.getPlaylistPreview(playlistId, 10);
      set((s) => ({
        playlistPreviews: setCappedPreview(s.playlistPreviews, [[playlistId, tracks]]),
      }));
    } catch {
      // ignore non-fatal preview fetch failure
    } finally {
      set((s) => {
        const next = { ...s.loadingPreviewIds };
        delete next[playlistId];
        return { loadingPreviewIds: next };
      });
    }
  },

  prefetchPlaylistPreviews: async (playlistIds: number[]) => {
    const { playlistPreviews, loadingPreviewIds } = get();
    const unique = Array.from(new Set(playlistIds)).filter(
      (id) => playlistPreviews[id] === undefined && !loadingPreviewIds[id]
    );
    if (unique.length === 0) return;

    set((s) => {
      const nextLoading = { ...s.loadingPreviewIds };
      for (const id of unique) nextLoading[id] = true;
      return { loadingPreviewIds: nextLoading };
    });

    const fetched: Array<[number, Track[]]> = [];
    let cursor = 0;
    const worker = async () => {
      while (cursor < unique.length) {
        const id = unique[cursor++];
        try {
          const tracks = await api.getPlaylistPreview(id, 10);
          fetched.push([id, tracks]);
        } catch {
          // ignore non-fatal preview fetch failure
        }
      }
    };
    await Promise.all([worker(), worker()]);

    set((s) => {
      const nextLoading = { ...s.loadingPreviewIds };
      for (const id of unique) delete nextLoading[id];
      return {
        loadingPreviewIds: nextLoading,
        playlistPreviews:
          fetched.length > 0 ? setCappedPreview(s.playlistPreviews, fetched) : s.playlistPreviews,
      };
    });
  },

  warmPlaylistCovers: (playlistId: number) => {
    if (warmedPlaylistCoverIds.has(playlistId)) return;
    if (warmedPlaylistCoverIds.size >= MAX_WARMED_PLAYLIST_IDS) {
      const first = warmedPlaylistCoverIds.values().next().value;
      if (first !== undefined) warmedPlaylistCoverIds.delete(first);
    }
    warmedPlaylistCoverIds.add(playlistId);
    const existing = get().playlistPreviews[playlistId];
    if (existing && existing.length > 0) {
      prefetchCovers(
        existing.slice(0, 10).map((t) => t.cover_url),
        80
      );
      return;
    }
    void get()
      .fetchPlaylistPreview(playlistId)
      .then(() => {
        const loaded = get().playlistPreviews[playlistId];
        if (loaded && loaded.length > 0) {
          prefetchCovers(
            loaded.slice(0, 10).map((t) => t.cover_url),
            80
          );
        }
      });
  },

  goBack: async () => {
    const { navStack, navIndex } = get();
    if (navIndex <= 0) return;
    const targetIdx = navIndex - 1;
    const entry = navStack[targetIdx];
    set({ navIndex: targetIdx });
    await navigateToEntry(entry, get);
  },

  goForward: async () => {
    const { navStack, navIndex } = get();
    if (navIndex >= navStack.length - 1) return;
    const targetIdx = navIndex + 1;
    const entry = navStack[targetIdx];
    set({ navIndex: targetIdx });
    await navigateToEntry(entry, get);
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
    } else if (activeView === "recent" && (error || !get().recentPlaysLoaded)) {
      await get().loadRecentPlays(true);
    }
  },

  openDiscoverView: (pushHistory = true) => {
    set((s) => {
      const nextNav = pushHistory ? pushNavState(s.navStack, s.navIndex, { view: "discover" }) : null;
      return { activeView: "discover", error: null, ...(nextNav ?? {}) };
    });
  },

  openDailyView: async (pushHistory = true) => {
    set((s) => {
      const nextNav = pushHistory ? pushNavState(s.navStack, s.navIndex, { view: "daily" }) : null;
      return { activeView: "daily", error: null, ...(nextNav ?? {}) };
    });
    if (!get().dailyRecommend) {
      await get().loadDailyRecommend(false);
    }
  },

  loadDailyRecommend: async (forceRefresh = false) => {
    set({ loadingDaily: true, error: null });
    try {
      const res = await api.getDailyRecommend(forceRefresh);
      prefetchCovers(
        res.tracks.slice(0, 12).map((t) => t.track.cover_url),
        80
      );
      set({ dailyRecommend: res, loadingDaily: false });
    } catch (e) {
      set({ loadingDaily: false, error: formatError(e) });
    }
  },

  openRecentView: async (pushHistory = true) => {
    set((s) => {
      const nextNav = pushHistory ? pushNavState(s.navStack, s.navIndex, { view: "recent" }) : null;
      return { activeView: "recent", error: null, ...(nextNav ?? {}) };
    });
    await get().loadRecentPlays(true);
  },

  loadRecentPlays: async (syncCloud = false) => {
    set({ loadingRecent: true, error: null });
    try {
      const items = await api.getRecentPlays(syncCloud);
      prefetchCovers(
        items.slice(0, 16).map((item) => item.track.cover_url),
        80
      );
      set({ recentPlays: items, recentPlaysLoaded: true, loadingRecent: false });
    } catch (e) {
      set({ loadingRecent: false, error: formatError(e) });
    }
  },

  removeRecentPlay: async (songId: number) => {
    const prev = get().recentPlays;
    set({ recentPlays: prev.filter((item) => item.track.id !== songId) });
    try {
      const updated = await api.removeRecentPlay(songId);
      set({ recentPlays: updated, recentPlaysLoaded: true });
    } catch (e) {
      set({ recentPlays: prev, error: formatError(e) });
    }
  },

  clearRecentPlays: async () => {
    const prev = get().recentPlays;
    set({ recentPlays: [], recentPlaysLoaded: true });
    try {
      await api.clearRecentPlays();
    } catch (e) {
      set({ recentPlays: prev, error: formatError(e) });
    }
  },

  applyRecentPlaysUpdate: (items: RecentPlayItem[]) => {
    set({ recentPlays: items, recentPlaysLoaded: true });
  },

  openSearchView: (focusInput = true, pushHistory = true) => {
    set((s) => {
      const nextNav = pushHistory ? pushNavState(s.navStack, s.navIndex, { view: "search" }) : null;
      return {
        activeView: "search",
        searchInputFocusTick: focusInput ? s.searchInputFocusTick + 1 : s.searchInputFocusTick,
        ...(nextNav ?? {}),
      };
    });
  },

  triggerSearchFocus: () => {
    set((s) => {
      const nextNav = pushNavState(s.navStack, s.navIndex, { view: "search" });
      return {
        activeView: "search",
        searchInputFocusTick: s.searchInputFocusTick + 1,
        ...nextNav,
      };
    });
  },

  setSearchTab: async (tab: SearchTab) => {
    set({ searchTab: tab, loadingMoreSearch: false, error: null });
    const s = get();
    if (!s.searchKeyword) return;
    const loaded =
      tab === "song"
        ? s.searchSongsLoaded
        : tab === "artist"
        ? s.searchArtistsLoaded
        : tab === "album"
        ? s.searchAlbumsLoaded
        : s.searchPlaylistsLoaded;
    if (!loaded) {
      await fetchSearchTab(s.searchKeyword, tab, false, set, get);
    }
  },

  search: async (keyword: string, tab?: SearchTab) => {
    const trimmed = keyword.trim();
    const activeTab = tab ?? get().searchTab;
    if (!trimmed) {
      searchRequestSeq++;
      set({
        searchKeyword: "",
        searchTab: activeTab,
        loadingSearch: false,
        loadingMoreSearch: false,
        searchResults: [],
        searchTotal: 0,
        searchHasMore: false,
        searchSongsLoaded: false,
        searchArtists: [],
        searchArtistsTotal: 0,
        searchArtistsHasMore: false,
        searchArtistsLoaded: false,
        searchAlbums: [],
        searchAlbumsTotal: 0,
        searchAlbumsHasMore: false,
        searchAlbumsLoaded: false,
        searchPlaylists: [],
        searchPlaylistsTotal: 0,
        searchPlaylistsHasMore: false,
        searchPlaylistsLoaded: false,
      });
      return;
    }

    const nextHistory = [
      trimmed,
      ...get().searchHistory.filter((item) => item !== trimmed),
    ].slice(0, 12);
    writeSearchHistory(nextHistory);

    const keywordChanged = trimmed !== get().searchKeyword;
    set((s) => {
      const nextNav = pushNavState(s.navStack, s.navIndex, { view: "search" });
      return {
        activeView: "search",
        searchKeyword: trimmed,
        searchTab: activeTab,
        searchHistory: nextHistory,
        loadingMoreSearch: false,
        error: null,
        ...nextNav,
        ...(keywordChanged
          ? {
              searchResults: [],
              searchTotal: 0,
              searchHasMore: false,
              searchSongsLoaded: false,
              searchArtists: [],
              searchArtistsTotal: 0,
              searchArtistsHasMore: false,
              searchArtistsLoaded: false,
              searchAlbums: [],
              searchAlbumsTotal: 0,
              searchAlbumsHasMore: false,
              searchAlbumsLoaded: false,
              searchPlaylists: [],
              searchPlaylistsTotal: 0,
              searchPlaylistsHasMore: false,
              searchPlaylistsLoaded: false,
            }
          : {}),
      };
    });

    await fetchSearchTab(trimmed, activeTab, false, set, get);
  },

  loadMoreSearch: async () => {
    const s = get();
    if (!s.searchKeyword || s.loadingMoreSearch) return;
    const hasMore =
      s.searchTab === "song"
        ? s.searchHasMore
        : s.searchTab === "artist"
        ? s.searchArtistsHasMore
        : s.searchTab === "album"
        ? s.searchAlbumsHasMore
        : s.searchPlaylistsHasMore;
    if (!hasMore) return;
    await fetchSearchTab(s.searchKeyword, s.searchTab, true, set, get);
  },

  clearSearch: () => {
    searchRequestSeq++;
    set({
      searchKeyword: "",
      loadingSearch: false,
      loadingMoreSearch: false,
      searchResults: [],
      searchTotal: 0,
      searchHasMore: false,
      searchSongsLoaded: false,
      searchArtists: [],
      searchArtistsTotal: 0,
      searchArtistsHasMore: false,
      searchArtistsLoaded: false,
      searchAlbums: [],
      searchAlbumsTotal: 0,
      searchAlbumsHasMore: false,
      searchAlbumsLoaded: false,
      searchPlaylists: [],
      searchPlaylistsTotal: 0,
      searchPlaylistsHasMore: false,
      searchPlaylistsLoaded: false,
    });
  },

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
      const likedPl = get().playlists.find((p) => p.is_liked);
      if (likedPl && get().playlistPreviews[likedPl.id] !== undefined) {
        set((s) => {
          const nextPreviews = { ...s.playlistPreviews };
          delete nextPreviews[likedPl.id];
          return { playlistPreviews: nextPreviews };
        });
      }
      usePlayerStore
        .getState()
        .pushNotice(
          "like_updated",
          nextLiked ? "已添加到「我喜欢的音乐」" : "已从「我喜欢的音乐」移除"
        );
    } catch (e) {
      set((s) => {
        const rollback = new Set(s.likedIds);
        if (isLiked) rollback.add(songId);
        else rollback.delete(songId);
        return { likedIds: rollback };
      });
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
    set((s) => {
      const nextPreviews = { ...s.playlistPreviews };
      delete nextPreviews[playlistId];
      return {
        playlists: s.playlists.map((p) =>
          p.id === playlistId ? { ...p, track_count: p.track_count + ids.length } : p
        ),
        playlistPreviews: nextPreviews,
      };
    });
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
        playlistPreviews:
          nextDetail && s.playlistPreviews[playlistId] !== undefined
            ? { ...s.playlistPreviews, [playlistId]: nextDetail.tracks.slice(0, 3) }
            : s.playlistPreviews,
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
      playlistPreviews:
        s.playlistPreviews[playlistId] !== undefined
          ? { ...s.playlistPreviews, [playlistId]: orderedTracks.slice(0, 3) }
          : s.playlistPreviews,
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

  reset: () => {
    warmedPlaylistCoverIds.clear();
    set({
      activeView: "discover",
      navStack: [{ view: "discover" }],
      navIndex: 0,
      playlists: [],
      selectedPlaylistId: null,
      currentDetail: null,
      dailyRecommend: null,
      recentPlays: [],
      recentPlaysLoaded: false,
      loadingRecent: false,
      searchKeyword: "",
      searchTab: "song",
      searchResults: [],
      searchTotal: 0,
      searchHasMore: false,
      searchSongsLoaded: false,
      searchArtists: [],
      searchArtistsTotal: 0,
      searchArtistsHasMore: false,
      searchArtistsLoaded: false,
      searchAlbums: [],
      searchAlbumsTotal: 0,
      searchAlbumsHasMore: false,
      searchAlbumsLoaded: false,
      searchPlaylists: [],
      searchPlaylistsTotal: 0,
      searchPlaylistsHasMore: false,
      searchPlaylistsLoaded: false,
      selectedArtistId: null,
      currentArtistDetail: null,
      artistAlbums: [],
      artistAlbumsHasMore: false,
      artistAlbumsLoaded: false,
      loadingArtist: false,
      loadingArtistAlbums: false,
      loadingSearch: false,
      loadingMoreSearch: false,
      selectedAlbumId: null,
      currentAlbumDetail: null,
      playlistPreviews: {},
      loadingPreviewIds: {},
      likedIds: new Set<number>(),
      collectModalTracks: null,
      commentDrawerTrack: null,
      error: null,
    });
  },
}));

function pushNavState(
  stack: NavEntry[],
  index: number,
  entry: NavEntry
): { navStack: NavEntry[]; navIndex: number } {
  const current = stack[index];
  if (current && sameNavEntry(current, entry)) {
    return { navStack: stack, navIndex: index };
  }
  const sliced = stack.slice(0, index + 1);
  sliced.push(entry);
  if (sliced.length > NAV_STACK_LIMIT) {
    sliced.shift();
  }
  return { navStack: sliced, navIndex: sliced.length - 1 };
}

async function navigateToEntry(entry: NavEntry, get: () => LibraryStore) {
  switch (entry.view) {
    case "discover":
      get().openDiscoverView(false);
      break;
    case "daily":
      await get().openDailyView(false);
      break;
    case "recent":
      await get().openRecentView(false);
      break;
    case "search":
      get().openSearchView(false, false);
      break;
    case "playlist":
      if (entry.id) await get().selectPlaylist(entry.id, false, false);
      break;
    case "artist":
      if (entry.id) await get().openArtist(entry.id, false);
      break;
    case "album":
      if (entry.id) await get().openAlbum(entry.id, false);
      break;
  }
}

async function fetchSearchTab(
  keyword: string,
  tab: SearchTab,
  append: boolean,
  set: (partial: Partial<LibraryStore> | ((s: LibraryStore) => Partial<LibraryStore>)) => void,
  get: () => LibraryStore
) {
  const seq = ++searchRequestSeq;
  if (append) {
    set({ loadingMoreSearch: true });
  } else {
    set({ loadingSearch: true, error: null });
  }

  try {
    if (tab === "song") {
      const offset = append ? get().searchResults.length : 0;
      const res = await api.searchTracks(keyword, SEARCH_PAGE_SIZE, offset);
      if (seq !== searchRequestSeq) return;
      const merged = append ? [...get().searchResults, ...res.tracks] : res.tracks;
      const total = res.total || (append ? get().searchTotal : 0);
      set({
        searchResults: merged,
        searchTotal: total,
        searchHasMore: res.tracks.length > 0 && merged.length < total,
        searchSongsLoaded: true,
        loadingSearch: false,
        loadingMoreSearch: false,
      });
    } else if (tab === "artist") {
      const offset = append ? get().searchArtists.length : 0;
      const res = await api.searchArtists(keyword, GRID_PAGE_SIZE, offset);
      if (seq !== searchRequestSeq) return;
      const merged = append ? [...get().searchArtists, ...res.artists] : res.artists;
      const total = res.total || (append ? get().searchArtistsTotal : 0);
      set({
        searchArtists: merged,
        searchArtistsTotal: total,
        searchArtistsHasMore: res.artists.length > 0 && merged.length < total,
        searchArtistsLoaded: true,
        loadingSearch: false,
        loadingMoreSearch: false,
      });
    } else if (tab === "album") {
      const offset = append ? get().searchAlbums.length : 0;
      const res = await api.searchAlbums(keyword, GRID_PAGE_SIZE, offset);
      if (seq !== searchRequestSeq) return;
      const merged = append ? [...get().searchAlbums, ...res.albums] : res.albums;
      const total = res.total || (append ? get().searchAlbumsTotal : 0);
      set({
        searchAlbums: merged,
        searchAlbumsTotal: total,
        searchAlbumsHasMore: res.albums.length > 0 && merged.length < total,
        searchAlbumsLoaded: true,
        loadingSearch: false,
        loadingMoreSearch: false,
      });
    } else {
      const offset = append ? get().searchPlaylists.length : 0;
      const res = await api.searchPlaylists(keyword, GRID_PAGE_SIZE, offset);
      if (seq !== searchRequestSeq) return;
      const merged = append ? [...get().searchPlaylists, ...res.playlists] : res.playlists;
      const total = res.total || (append ? get().searchPlaylistsTotal : 0);
      set({
        searchPlaylists: merged,
        searchPlaylistsTotal: total,
        searchPlaylistsHasMore: res.playlists.length > 0 && merged.length < total,
        searchPlaylistsLoaded: true,
        loadingSearch: false,
        loadingMoreSearch: false,
      });
    }
  } catch (e) {
    if (seq !== searchRequestSeq) return;
    set({
      loadingSearch: false,
      loadingMoreSearch: false,
      error: formatError(e),
    });
  }
}
