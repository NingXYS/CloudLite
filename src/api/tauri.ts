import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AlbumDetail,
  ArtistAlbumsPage,
  ArtistDetail,
  AuthState,
  CommentsPage,
  DailyRecommendResult,
  LikeChangedPayload,
  LyricData,
  NoticePayload,
  PlayMode,
  PlayerStateEvent,
  PlaylistDetail,
  PlaylistSummary,
  ProgressPayload,
  QrCreateResult,
  QrPollResult,
  QualityLevel,
  RecentPlayItem,
  SearchAlbumsResult,
  SearchArtistsResult,
  SearchPlaylistsResult,
  SearchResult,
  SongComment,
  Track,
  TrackWaveform,
} from "../types";

export const api = {
  appQuit: () => invoke<void>("app_quit"),
  authRestore: () => invoke<AuthState>("auth_restore"),
  authQrCreate: () => invoke<QrCreateResult>("auth_qr_create"),
  authQrPoll: (unikey: string) => invoke<QrPollResult>("auth_qr_poll", { unikey }),
  authLogout: () => invoke<void>("auth_logout"),

  getPlaylists: (forceRefresh = false) =>
    invoke<PlaylistSummary[]>("library_get_playlists", { forceRefresh }),
  getPlaylistTracks: (playlistId: number, forceRefresh = false) =>
    invoke<PlaylistDetail>("library_get_playlist_tracks", { playlistId, forceRefresh }),
  getPlaylistPreview: (playlistId: number, limit = 3) =>
    invoke<Track[]>("library_get_playlist_preview", { playlistId, limit }),
  getDailyRecommend: (forceRefresh = false) =>
    invoke<DailyRecommendResult>("library_get_daily_recommend", { forceRefresh }),
  getRecentPlays: (syncCloud = false) =>
    invoke<RecentPlayItem[]>("library_get_recent_plays", { syncCloud }),
  removeRecentPlay: (songId: number) =>
    invoke<RecentPlayItem[]>("library_remove_recent_play", { songId }),
  clearRecentPlays: () => invoke<void>("library_clear_recent_plays"),
  getSongLyric: (songId: number) =>
    invoke<LyricData>("library_get_song_lyric", { songId }),
  getLikedIds: () => invoke<number[]>("library_get_liked_ids"),
  toggleLike: (songId: number, like: boolean) =>
    invoke<boolean>("library_toggle_like", { songId, like }),
  addTracksToPlaylist: (playlistId: number, trackIds: number[]) =>
    invoke<void>("library_playlist_add_tracks", { playlistId, trackIds }),
  removeTracksFromPlaylist: (playlistId: number, trackIds: number[], isLiked?: boolean) =>
    invoke<void>("library_playlist_remove_tracks", { playlistId, trackIds, isLiked }),
  reorderPlaylistTracks: (playlistId: number, trackIds: number[]) =>
    invoke<void>("library_playlist_reorder_tracks", { playlistId, trackIds }),
  createPlaylist: (name: string, privacy: boolean) =>
    invoke<PlaylistSummary>("library_create_playlist", { name, privacy }),
  renamePlaylist: (playlistId: number, name: string) =>
    invoke<void>("library_rename_playlist", { playlistId, name }),
  deletePlaylist: (playlistId: number) =>
    invoke<void>("library_delete_playlist", { playlistId }),
  getSongComments: (songId: number, limit = 20, offset = 0, beforeTime = 0) =>
    invoke<CommentsPage>("library_get_song_comments", { songId, limit, offset, beforeTime }),
  postSongComment: (songId: number, content: string) =>
    invoke<SongComment | null>("library_post_song_comment", { songId, content }),
  replySongComment: (songId: number, commentId: number, content: string) =>
    invoke<SongComment | null>("library_reply_song_comment", { songId, commentId, content }),
  deleteSongComment: (songId: number, commentId: number) =>
    invoke<void>("library_delete_song_comment", { songId, commentId }),
  likeSongComment: (songId: number, commentId: number, like: boolean) =>
    invoke<boolean>("library_like_song_comment", { songId, commentId, like }),
  searchTracks: (keyword: string, limit = 50, offset = 0) =>
    invoke<SearchResult>("search_tracks", { keyword, limit, offset }),
  searchArtists: (keyword: string, limit = 30, offset = 0) =>
    invoke<SearchArtistsResult>("search_artists", { keyword, limit, offset }),
  searchAlbums: (keyword: string, limit = 30, offset = 0) =>
    invoke<SearchAlbumsResult>("search_albums", { keyword, limit, offset }),
  searchPlaylists: (keyword: string, limit = 30, offset = 0) =>
    invoke<SearchPlaylistsResult>("search_playlists", { keyword, limit, offset }),
  getArtistDetail: (artistId: number) =>
    invoke<ArtistDetail>("library_get_artist_detail", { artistId }),
  getArtistAlbums: (artistId: number, limit = 30, offset = 0) =>
    invoke<ArtistAlbumsPage>("library_get_artist_albums", { artistId, limit, offset }),
  getAlbumDetail: (albumId: number) =>
    invoke<AlbumDetail>("library_get_album_detail", { albumId }),
  subscribePlaylist: (playlistId: number, subscribe: boolean) =>
    invoke<boolean>("library_subscribe_playlist", { playlistId, subscribe }),
  getCoverProxyBase: () => invoke<string | null>("library_get_cover_proxy_base"),
  fetchCoverThumbDataUrl: (url: string) =>
    invoke<string>("library_fetch_cover_thumb_data_url", { url }),

  getPlayerState: () => invoke<PlayerStateEvent>("player_get_state"),
  playPlaylist: (tracks: Track[], startIndex: number) =>
    invoke<void>("player_play_playlist", { tracks, startIndex }),
  playTrack: (track: Track) => invoke<void>("player_play_track", { track }),
  enqueueNext: (track: Track) => invoke<void>("player_enqueue_next", { track }),
  enqueueTail: (track: Track) => invoke<void>("player_enqueue_tail", { track }),
  removeQueueItem: (index: number) => invoke<void>("player_remove_queue_item", { index }),
  clearQueue: () => invoke<void>("player_clear_queue"),
  togglePause: () => invoke<void>("player_toggle_pause"),
  next: () => invoke<void>("player_next"),
  prev: () => invoke<void>("player_prev"),
  seek: (positionSecs: number) => invoke<void>("player_seek", { positionSecs }),
  setVolume: (volume: number) => invoke<void>("player_set_volume", { volume }),
  setPlayMode: (mode: PlayMode) => invoke<void>("player_set_play_mode", { mode }),
  setQuality: (level: QualityLevel) => invoke<void>("player_set_quality", { level }),
  setSpectrumEnabled: (enabled: boolean) =>
    invoke<void>("player_set_spectrum_enabled", { enabled }),
  getPlayerWaveform: () => invoke<TrackWaveform | null>("player_get_waveform"),
};

export const events = {
  onPlayerStateChanged: (cb: (snap: PlayerStateEvent) => void): Promise<UnlistenFn> =>
    listen<PlayerStateEvent>("player:state-changed", (e) => cb(e.payload)),
  onPlayerProgress: (cb: (prog: ProgressPayload) => void): Promise<UnlistenFn> =>
    listen<ProgressPayload>("player:progress", (e) => cb(e.payload)),
  onPlayerNotice: (cb: (notice: NoticePayload) => void): Promise<UnlistenFn> =>
    listen<NoticePayload>("player:notice", (e) => cb(e.payload)),
  onPlayerSpectrum: (cb: (bars: number[]) => void): Promise<UnlistenFn> =>
    listen<number[]>("player:spectrum", (e) => cb(e.payload)),
  onPlayerWaveform: (cb: (waveform: TrackWaveform) => void): Promise<UnlistenFn> =>
    listen<TrackWaveform>("player:waveform", (e) => cb(e.payload)),
  onAuthStateChanged: (cb: (auth: AuthState) => void): Promise<UnlistenFn> =>
    listen<AuthState>("auth:state-changed", (e) => cb(e.payload)),
  onLibraryLikeChanged: (cb: (payload: LikeChangedPayload) => void): Promise<UnlistenFn> =>
    listen<LikeChangedPayload>("library:like-changed", (e) => cb(e.payload)),
  onLibraryRecentChanged: (cb: (items: RecentPlayItem[]) => void): Promise<UnlistenFn> =>
    listen<RecentPlayItem[]>("library:recent-changed", (e) => cb(e.payload)),
};
