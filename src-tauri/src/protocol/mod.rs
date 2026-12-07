pub mod client;
pub mod crypto;
pub mod endpoints;
pub mod lyric;

use std::collections::HashMap;

use async_trait::async_trait;

use crate::error::AppError;
use crate::models::{
    DailyRecommendResult, LyricData, PlaylistDetail, PlaylistSummary, QrCreateResult, QrPollResult,
    QualityLevel, SearchResult, StreamInfo, UserProfile,
};

#[async_trait]
pub trait NcmProtocol: Send + Sync {
    async fn set_cookies(&self, cookies: HashMap<String, String>);
    async fn clear_cookies(&self);
    async fn export_cookies(&self) -> HashMap<String, String>;
    async fn has_session(&self) -> bool;

    async fn create_qr_key(&self) -> Result<QrCreateResult, AppError>;
    async fn poll_qr_status(
        &self,
        unikey: &str,
    ) -> Result<(QrPollResult, Option<HashMap<String, String>>), AppError>;

    async fn get_account(&self) -> Result<Option<UserProfile>, AppError>;
    async fn get_user_playlists(&self, uid: u64) -> Result<Vec<PlaylistSummary>, AppError>;
    async fn get_playlist_detail(&self, playlist_id: u64) -> Result<PlaylistDetail, AppError>;
    async fn search_tracks(
        &self,
        keyword: &str,
        limit: u32,
        offset: u32,
    ) -> Result<SearchResult, AppError>;
    async fn get_song_url(
        &self,
        song_id: u64,
        level: QualityLevel,
    ) -> Result<Option<StreamInfo>, AppError>;

    async fn get_daily_recommend(&self) -> Result<DailyRecommendResult, AppError>;
    async fn get_song_lyric(&self, song_id: u64) -> Result<LyricData, AppError>;
    async fn get_liked_song_ids(&self, uid: u64) -> Result<Vec<u64>, AppError>;
    async fn set_song_like(&self, song_id: u64, like: bool) -> Result<(), AppError>;
}
