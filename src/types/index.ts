export type QualityLevel =
  | "standard"
  | "higher"
  | "exhigh"
  | "lossless"
  | "hires"
  | "jyeffect"
  | "sky"
  | "jymaster";
export type PlayMode = "sequence" | "repeat_one" | "shuffle";
export type PlaybackStatus = "idle" | "loading" | "playing" | "paused" | "error";

export interface UserProfile {
  uid: number;
  nickname: string;
  avatar_url: string;
  vip_type: number;
}

export interface AuthState {
  authenticated: boolean;
  user: UserProfile | null;
}

export interface QrCreateResult {
  unikey: string;
  qr_url: string;
}

export type QrPollStatus = "expired" | "waiting" | "scanned" | "authorized";

export interface QrPollResult {
  status: QrPollStatus;
  nickname: string | null;
  avatar_url: string | null;
  user: UserProfile | null;
}

export interface PlaylistSummary {
  id: number;
  name: string;
  cover_url: string;
  track_count: number;
  is_liked: boolean;
  subscribed: boolean;
  creator_name: string;
  creator_id?: number | null;
}

export interface Track {
  id: number;
  name: string;
  artists: string[];
  artist_ids?: number[];
  album: string;
  album_id?: number | null;
  cover_url: string;
  duration_ms: number;
  fee: number;
  available: boolean;
  max_quality: string | null;
}

export interface PlaylistDetail {
  summary: PlaylistSummary;
  tracks: Track[];
  updated_at: number;
}

export interface SearchResult {
  tracks: Track[];
  total: number;
}

export type SearchTab = "song" | "artist" | "album" | "playlist";

export interface ArtistSummary {
  id: number;
  name: string;
  alias: string[];
  avatar_url: string;
  album_count: number;
  music_count: number;
}

export interface AlbumSummary {
  id: number;
  name: string;
  cover_url: string;
  artist_name: string;
  artist_id: number | null;
  publish_time: number;
  track_count: number;
  sub_type: string | null;
}

export interface SearchPlaylistItem {
  id: number;
  name: string;
  cover_url: string;
  track_count: number;
  play_count: number;
  creator_name: string;
  description: string | null;
}

export interface SearchArtistsResult {
  artists: ArtistSummary[];
  total: number;
}

export interface SearchAlbumsResult {
  albums: AlbumSummary[];
  total: number;
}

export interface SearchPlaylistsResult {
  playlists: SearchPlaylistItem[];
  total: number;
}

export interface ArtistDetail {
  artist: ArtistSummary;
  brief_desc: string;
  hot_tracks: Track[];
}

export interface ArtistAlbumsPage {
  albums: AlbumSummary[];
  has_more: boolean;
}

export interface AlbumDetail {
  album: AlbumSummary;
  company: string | null;
  description: string;
  tracks: Track[];
}

export interface ActualQualityInfo {
  level: QualityLevel;
  format: string;
  bitrate_kbps: number;
  sample_rate_hz: number | null;
  is_trial: boolean;
}

export interface PlayerSnapshot {
  status: PlaybackStatus;
  current_track: Track | null;
  current_index: number | null;
  queue: Track[];
  preferred_quality: QualityLevel;
  actual_quality: ActualQualityInfo | null;
  play_mode: PlayMode;
  volume: number;
  position_secs: number;
  duration_secs: number;
  buffering: boolean;
}

export interface ProgressPayload {
  position_secs: number;
  duration_secs: number;
  buffering: boolean;
}

export interface PlayerStateEvent extends Omit<PlayerSnapshot, "queue"> {
  queue?: Track[];
}

export interface NoticePayload {
  kind: string;
  message: string;
}

export interface LikeChangedPayload {
  song_id: number;
  liked: boolean;
}

export interface ChorusSegment {
  start_secs: number;
  end_secs: number;
}

export interface TrackWaveform {
  song_id: number;
  peaks: number[];
  chorus: ChorusSegment[];
}

export interface RecommendedTrack {
  track: Track;
  reason: string | null;
}

export interface DailyRecommendResult {
  day_key: string;
  tracks: RecommendedTrack[];
  updated_at: number;
}

export interface RecentPlayItem {
  track: Track;
  played_at_ms: number;
}

export interface LyricWord {
  start_secs: number;
  duration_secs: number;
  text: string;
}

export interface LyricLine {
  time_secs: number;
  end_secs?: number | null;
  text: string;
  translation: string | null;
  romaji: string | null;
  words?: LyricWord[];
}

export interface LyricData {
  song_id: number;
  lines: LyricLine[];
  has_translation: boolean;
  has_romaji: boolean;
  has_word_timing?: boolean;
  instrumental: boolean;
}

export interface CommentUser {
  uid: number;
  nickname: string;
  avatar_url: string;
}

export interface RepliedComment {
  comment_id: number;
  content: string;
  user: CommentUser;
  deleted: boolean;
}

export interface SongComment {
  comment_id: number;
  content: string;
  time_ms: number;
  time_str: string;
  liked_count: number;
  liked: boolean;
  ip_location: string | null;
  user: CommentUser;
  be_replied: RepliedComment | null;
}

export interface CommentsPage {
  song_id: number;
  total: number;
  has_more: boolean;
  hot_comments: SongComment[];
  comments: SongComment[];
}
