use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserProfile {
    pub uid: u64,
    pub nickname: String,
    pub avatar_url: String,
    pub vip_type: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthState {
    pub authenticated: bool,
    pub user: Option<UserProfile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QrCreateResult {
    pub unikey: String,
    pub qr_url: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QrPollStatus {
    Expired,
    Waiting,
    Scanned,
    Authorized,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QrPollResult {
    pub status: QrPollStatus,
    pub nickname: Option<String>,
    pub avatar_url: Option<String>,
    pub user: Option<UserProfile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlaylistSummary {
    pub id: u64,
    pub name: String,
    pub cover_url: String,
    pub track_count: u64,
    pub is_liked: bool,
    pub subscribed: bool,
    pub creator_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Track {
    pub id: u64,
    pub name: String,
    pub artists: Vec<String>,
    pub album: String,
    pub cover_url: String,
    pub duration_ms: u64,
    pub fee: i64,
    pub available: bool,
    pub max_quality: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlaylistDetail {
    pub summary: PlaylistSummary,
    pub tracks: Vec<Track>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResult {
    pub tracks: Vec<Track>,
    pub total: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QualityLevel {
    Standard,
    Exhigh,
    Lossless,
    Hires,
}

impl Default for QualityLevel {
    fn default() -> Self {
        Self::Lossless
    }
}

impl QualityLevel {
    pub fn as_str(&self) -> &'static str {
        match self {
            QualityLevel::Standard => "standard",
            QualityLevel::Exhigh => "exhigh",
            QualityLevel::Lossless => "lossless",
            QualityLevel::Hires => "hires",
        }
    }

    pub fn from_api_str(s: &str) -> Self {
        match s.to_lowercase().as_str() {
            "standard" => QualityLevel::Standard,
            "exhigh" => QualityLevel::Exhigh,
            "lossless" => QualityLevel::Lossless,
            "hires" => QualityLevel::Hires,
            _ => QualityLevel::Standard,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamInfo {
    pub song_id: u64,
    pub url: String,
    pub level: QualityLevel,
    pub format: String,
    pub bitrate_kbps: u32,
    pub size_bytes: u64,
    pub duration_ms: u64,
    pub is_trial: bool,
    pub trial_start_ms: Option<u64>,
    pub trial_end_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActualQualityInfo {
    pub level: QualityLevel,
    pub format: String,
    pub bitrate_kbps: u32,
    pub sample_rate_hz: Option<u32>,
    pub is_trial: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlayMode {
    Sequence,
    RepeatOne,
    Shuffle,
}

impl Default for PlayMode {
    fn default() -> Self {
        Self::Sequence
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlaybackStatus {
    Idle,
    Loading,
    Playing,
    Paused,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlayerSnapshot {
    pub status: PlaybackStatus,
    pub current_track: Option<Track>,
    pub current_index: Option<usize>,
    pub queue: Vec<Track>,
    pub preferred_quality: QualityLevel,
    pub actual_quality: Option<ActualQualityInfo>,
    pub play_mode: PlayMode,
    pub volume: u8,
    pub position_secs: f64,
    pub duration_secs: f64,
    pub buffering: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProgressPayload {
    pub position_secs: f64,
    pub duration_secs: f64,
    pub buffering: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoticePayload {
    pub kind: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LikeChangedPayload {
    pub song_id: u64,
    pub liked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecommendedTrack {
    pub track: Track,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DailyRecommendResult {
    pub day_key: String,
    pub tracks: Vec<RecommendedTrack>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricLine {
    pub time_secs: f64,
    pub text: String,
    pub translation: Option<String>,
    pub romaji: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricData {
    pub song_id: u64,
    pub lines: Vec<LyricLine>,
    pub has_translation: bool,
    pub has_romaji: bool,
    pub instrumental: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentUser {
    pub uid: u64,
    pub nickname: String,
    pub avatar_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepliedComment {
    pub comment_id: u64,
    pub content: String,
    pub user: CommentUser,
    pub deleted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SongComment {
    pub comment_id: u64,
    pub content: String,
    pub time_ms: i64,
    pub time_str: String,
    pub liked_count: u64,
    pub liked: bool,
    pub ip_location: Option<String>,
    pub user: CommentUser,
    pub be_replied: Option<RepliedComment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommentsPage {
    pub song_id: u64,
    pub total: u64,
    pub has_more: bool,
    pub hot_comments: Vec<SongComment>,
    pub comments: Vec<SongComment>,
}
