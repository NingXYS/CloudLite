pub mod client;
pub mod crypto;
pub mod endpoints;
pub mod lyric;
pub mod net;

use std::collections::HashMap;

use async_trait::async_trait;

use crate::error::AppError;
use crate::models::{
    AlbumDetail, ArtistAlbumsPage, ArtistDetail, ChorusSegment, CommentsPage, DailyRecommendResult,
    LyricData, PlaylistDetail, PlaylistSummary, QrCreateResult, QrPollResult, QualityLevel,
    RecentPlayItem, SearchAlbumsResult, SearchArtistsResult, SearchPlaylistsResult, SearchResult,
    SongComment, StreamInfo, Track, UserProfile,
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
    async fn get_playlist_preview(
        &self,
        playlist_id: u64,
        limit: usize,
    ) -> Result<Vec<Track>, AppError>;
    async fn search_tracks(
        &self,
        keyword: &str,
        limit: u32,
        offset: u32,
    ) -> Result<SearchResult, AppError>;
    async fn search_artists(
        &self,
        keyword: &str,
        limit: u32,
        offset: u32,
    ) -> Result<SearchArtistsResult, AppError>;
    async fn search_albums(
        &self,
        keyword: &str,
        limit: u32,
        offset: u32,
    ) -> Result<SearchAlbumsResult, AppError>;
    async fn search_playlists(
        &self,
        keyword: &str,
        limit: u32,
        offset: u32,
    ) -> Result<SearchPlaylistsResult, AppError>;
    async fn get_artist_detail(&self, artist_id: u64) -> Result<ArtistDetail, AppError>;
    async fn get_artist_albums(
        &self,
        artist_id: u64,
        limit: u32,
        offset: u32,
    ) -> Result<ArtistAlbumsPage, AppError>;
    async fn get_album_detail(&self, album_id: u64) -> Result<AlbumDetail, AppError>;
    async fn subscribe_playlist(&self, playlist_id: u64, subscribe: bool) -> Result<(), AppError>;
    async fn get_song_url(
        &self,
        song_id: u64,
        level: QualityLevel,
    ) -> Result<Option<StreamInfo>, AppError>;

    async fn get_daily_recommend(&self) -> Result<DailyRecommendResult, AppError>;
    async fn get_recent_songs(&self, limit: u32) -> Result<Vec<RecentPlayItem>, AppError>;
    async fn report_song_start(&self, song_id: u64, source_id: u64) -> Result<(), AppError>;
    async fn report_song_play(
        &self,
        song_id: u64,
        source_id: u64,
        played_secs: u64,
        completed: bool,
    ) -> Result<(), AppError>;
    async fn get_song_lyric(&self, song_id: u64) -> Result<LyricData, AppError>;
    async fn get_song_chorus(&self, song_id: u64) -> Result<Vec<ChorusSegment>, AppError>;
    async fn get_liked_song_ids(&self, uid: u64) -> Result<Vec<u64>, AppError>;
    async fn set_song_like(&self, song_id: u64, like: bool) -> Result<(), AppError>;

    async fn manipulate_playlist_tracks(
        &self,
        playlist_id: u64,
        track_ids: &[u64],
        add: bool,
    ) -> Result<(), AppError>;
    async fn update_playlist_track_order(
        &self,
        playlist_id: u64,
        track_ids: &[u64],
    ) -> Result<(), AppError>;
    async fn create_playlist(&self, name: &str, privacy: bool) -> Result<PlaylistSummary, AppError>;
    async fn rename_playlist(&self, playlist_id: u64, name: &str) -> Result<(), AppError>;
    async fn delete_playlist(&self, playlist_id: u64) -> Result<(), AppError>;

    async fn get_song_comments(
        &self,
        song_id: u64,
        limit: u32,
        offset: u32,
        before_time: i64,
    ) -> Result<CommentsPage, AppError>;
    async fn post_song_comment(
        &self,
        song_id: u64,
        content: &str,
    ) -> Result<Option<SongComment>, AppError>;
    async fn reply_song_comment(
        &self,
        song_id: u64,
        comment_id: u64,
        content: &str,
    ) -> Result<Option<SongComment>, AppError>;
    async fn delete_song_comment(&self, song_id: u64, comment_id: u64) -> Result<(), AppError>;
    async fn like_song_comment(
        &self,
        song_id: u64,
        comment_id: u64,
        like: bool,
    ) -> Result<(), AppError>;
}
