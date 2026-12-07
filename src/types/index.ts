export type QualityLevel = "standard" | "exhigh" | "lossless" | "hires";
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
}

export interface Track {
  id: number;
  name: string;
  artists: string[];
  album: string;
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

export interface NoticePayload {
  kind: string;
  message: string;
}

export interface LikeChangedPayload {
  song_id: number;
  liked: boolean;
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

export interface LyricLine {
  time_secs: number;
  text: string;
  translation: string | null;
  romaji: string | null;
}

export interface LyricData {
  song_id: number;
  lines: LyricLine[];
  has_translation: boolean;
  has_romaji: boolean;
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
