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
    #[serde(default)]
    pub creator_id: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Track {
    pub id: u64,
    pub name: String,
    pub artists: Vec<String>,
    #[serde(default)]
    pub artist_ids: Vec<u64>,
    pub album: String,
    #[serde(default)]
    pub album_id: Option<u64>,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArtistSummary {
    pub id: u64,
    pub name: String,
    pub alias: Vec<String>,
    pub avatar_url: String,
    pub album_count: u64,
    pub music_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlbumSummary {
    pub id: u64,
    pub name: String,
    pub cover_url: String,
    pub artist_name: String,
    pub artist_id: Option<u64>,
    pub publish_time: i64,
    pub track_count: u64,
    pub sub_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchPlaylistItem {
    pub id: u64,
    pub name: String,
    pub cover_url: String,
    pub track_count: u64,
    pub play_count: u64,
    pub creator_name: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchArtistsResult {
    pub artists: Vec<ArtistSummary>,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchAlbumsResult {
    pub albums: Vec<AlbumSummary>,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchPlaylistsResult {
    pub playlists: Vec<SearchPlaylistItem>,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArtistDetail {
    pub artist: ArtistSummary,
    pub brief_desc: String,
    pub hot_tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArtistAlbumsPage {
    pub albums: Vec<AlbumSummary>,
    pub has_more: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AlbumDetail {
    pub album: AlbumSummary,
    pub company: Option<String>,
    pub description: String,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QualityLevel {
    Standard,
    Higher,
    Exhigh,
    Lossless,
    Hires,
    Jyeffect,
    Sky,
    Jymaster,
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
            QualityLevel::Higher => "higher",
            QualityLevel::Exhigh => "exhigh",
            QualityLevel::Lossless => "lossless",
            QualityLevel::Hires => "hires",
            QualityLevel::Jyeffect => "jyeffect",
            QualityLevel::Sky => "sky",
            QualityLevel::Jymaster => "jymaster",
        }
    }

    pub fn from_api_str(s: &str) -> Self {
        match s.to_lowercase().as_str() {
            "standard" => QualityLevel::Standard,
            "higher" => QualityLevel::Higher,
            "exhigh" => QualityLevel::Exhigh,
            "lossless" => QualityLevel::Lossless,
            "hires" => QualityLevel::Hires,
            "jyeffect" => QualityLevel::Jyeffect,
            "sky" => QualityLevel::Sky,
            "jymaster" => QualityLevel::Jymaster,
            _ => QualityLevel::Standard,
        }
    }

    pub fn display_name(&self) -> &'static str {
        match self {
            QualityLevel::Standard => "标准",
            QualityLevel::Higher => "较高 192k",
            QualityLevel::Exhigh => "极高 320k",
            QualityLevel::Lossless => "无损 FLAC",
            QualityLevel::Hires => "Hi-Res",
            QualityLevel::Jyeffect => "高清环绕",
            QualityLevel::Sky => "沉浸环绕",
            QualityLevel::Jymaster => "超清母带",
        }
    }

    pub fn fallback_levels(&self) -> &'static [QualityLevel] {
        match self {
            QualityLevel::Jymaster | QualityLevel::Sky | QualityLevel::Jyeffect => &[
                QualityLevel::Hires,
                QualityLevel::Lossless,
                QualityLevel::Exhigh,
            ],
            QualityLevel::Hires => &[QualityLevel::Lossless, QualityLevel::Exhigh],
            _ => &[],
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub queue: Option<Vec<Track>>,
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
pub struct ChorusSegment {
    pub start_secs: f64,
    pub end_secs: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrackWaveform {
    pub song_id: u64,
    pub peaks: Vec<f32>,
    pub chorus: Vec<ChorusSegment>,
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
pub struct RecentPlayItem {
    pub track: Track,
    pub played_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricWord {
    pub start_secs: f64,
    pub duration_secs: f64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricLine {
    pub time_secs: f64,
    #[serde(default)]
    pub end_secs: Option<f64>,
    pub text: String,
    pub translation: Option<String>,
    pub romaji: Option<String>,
    #[serde(default)]
    pub words: Vec<LyricWord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LyricData {
    pub song_id: u64,
    pub lines: Vec<LyricLine>,
    pub has_translation: bool,
    pub has_romaji: bool,
    #[serde(default)]
    pub has_word_timing: bool,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_quality_level_roundtrip_and_serde() {
        let levels = [
            QualityLevel::Standard,
            QualityLevel::Higher,
            QualityLevel::Exhigh,
            QualityLevel::Lossless,
            QualityLevel::Hires,
            QualityLevel::Jyeffect,
            QualityLevel::Sky,
            QualityLevel::Jymaster,
        ];
        for level in levels {
            let s = level.as_str();
            assert_eq!(QualityLevel::from_api_str(s), level);
            assert_eq!(QualityLevel::from_api_str(&s.to_uppercase()), level);
            let json = serde_json::to_string(&level).unwrap();
            assert_eq!(json, format!("\"{s}\""));
            let parsed: QualityLevel = serde_json::from_str(&json).unwrap();
            assert_eq!(parsed, level);
        }
        assert_eq!(QualityLevel::from_api_str("unknown"), QualityLevel::Standard);
    }

    #[test]
    fn test_quality_level_fallbacks() {
        assert_eq!(
            QualityLevel::Jymaster.fallback_levels(),
            &[QualityLevel::Hires, QualityLevel::Lossless, QualityLevel::Exhigh]
        );
        assert_eq!(
            QualityLevel::Sky.fallback_levels(),
            &[QualityLevel::Hires, QualityLevel::Lossless, QualityLevel::Exhigh]
        );
        assert_eq!(
            QualityLevel::Jyeffect.fallback_levels(),
            &[QualityLevel::Hires, QualityLevel::Lossless, QualityLevel::Exhigh]
        );
        assert_eq!(
            QualityLevel::Hires.fallback_levels(),
            &[QualityLevel::Lossless, QualityLevel::Exhigh]
        );
        assert!(QualityLevel::Lossless.fallback_levels().is_empty());
        assert!(QualityLevel::Standard.fallback_levels().is_empty());
    }
}
