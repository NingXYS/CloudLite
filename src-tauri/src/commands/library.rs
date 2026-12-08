use tauri::State;

use crate::commands::auth::{current_uid, AppState};
use crate::error::AppError;
use crate::models::{
    AlbumDetail, ArtistAlbumsPage, ArtistDetail, CommentsPage, DailyRecommendResult, LyricData,
    PlaylistDetail, PlaylistSummary, SearchAlbumsResult, SearchArtistsResult,
    SearchPlaylistsResult, SearchResult, SongComment, Track,
};
use crate::protocol::endpoints::current_recommend_day_key;
use crate::storage::cache::{
    invalidate_liked_ids_cache, invalidate_playlist_caches, invalidate_playlist_detail_cache,
    invalidate_playlists_cache, load_daily_recommend_cache, load_daily_recommend_cache_stale,
    load_liked_ids_cache, load_lyric_cache, load_playlist_detail_cache,
    load_playlist_detail_cache_stale, load_playlist_preview_cache, load_playlists_cache,
    load_playlists_cache_stale, save_daily_recommend_cache, save_liked_ids_cache, save_lyric_cache,
    save_playlist_detail_cache, save_playlist_preview_cache, save_playlists_cache,
};

#[tauri::command]
pub async fn library_get_playlists(
    state: State<'_, AppState>,
    force_refresh: bool,
) -> Result<Vec<PlaylistSummary>, AppError> {
    let uid = current_uid(&state).await?;

    if !force_refresh {
        if let Some(cached) = load_playlists_cache(uid) {
            return Ok(cached);
        }
    }

    match state.protocol.get_user_playlists(uid).await {
        Ok(playlists) => {
            save_playlists_cache(uid, &playlists);
            Ok(playlists)
        }
        Err(err) => {
            if !force_refresh {
                if let Some(stale) = load_playlists_cache_stale(uid) {
                    tracing::warn!("获取歌单列表失败，回退至本地缓存: {err}");
                    return Ok(stale);
                }
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn library_get_playlist_tracks(
    state: State<'_, AppState>,
    playlist_id: u64,
    force_refresh: bool,
) -> Result<PlaylistDetail, AppError> {
    if !force_refresh {
        if let Some(cached) = load_playlist_detail_cache(playlist_id) {
            return Ok(cached);
        }
    }

    match state.protocol.get_playlist_detail(playlist_id).await {
        Ok(detail) => {
            save_playlist_detail_cache(&detail);
            Ok(detail)
        }
        Err(err) => {
            if !force_refresh {
                if let Some(stale) = load_playlist_detail_cache_stale(playlist_id) {
                    tracing::warn!("获取歌单详情失败，回退至本地缓存: {err}");
                    return Ok(stale);
                }
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn library_get_playlist_preview(
    state: State<'_, AppState>,
    playlist_id: u64,
    limit: Option<usize>,
) -> Result<Vec<Track>, AppError> {
    let take = limit.unwrap_or(3).clamp(1, 10);
    if let Some(detail) = load_playlist_detail_cache(playlist_id) {
        return Ok(detail.tracks.into_iter().take(take).collect());
    }
    if let Some(cached) = load_playlist_preview_cache(playlist_id) {
        return Ok(cached.into_iter().take(take).collect());
    }

    match state.protocol.get_playlist_preview(playlist_id, take).await {
        Ok(tracks) => {
            save_playlist_preview_cache(playlist_id, &tracks);
            Ok(tracks)
        }
        Err(err) => {
            if let Some(stale) = load_playlist_detail_cache_stale(playlist_id) {
                return Ok(stale.tracks.into_iter().take(take).collect());
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn search_tracks(
    state: State<'_, AppState>,
    keyword: String,
    limit: Option<u32>,
    offset: Option<u32>,
) -> Result<SearchResult, AppError> {
    let kw = keyword.trim();
    if kw.is_empty() {
        return Ok(SearchResult {
            tracks: vec![],
            total: 0,
        });
    }
    state
        .protocol
        .search_tracks(kw, limit.unwrap_or(50), offset.unwrap_or(0))
        .await
}

#[tauri::command]
pub async fn search_artists(
    state: State<'_, AppState>,
    keyword: String,
    limit: Option<u32>,
    offset: Option<u32>,
) -> Result<SearchArtistsResult, AppError> {
    let kw = keyword.trim();
    if kw.is_empty() {
        return Ok(SearchArtistsResult {
            artists: vec![],
            total: 0,
        });
    }
    state
        .protocol
        .search_artists(kw, limit.unwrap_or(30), offset.unwrap_or(0))
        .await
}

#[tauri::command]
pub async fn search_albums(
    state: State<'_, AppState>,
    keyword: String,
    limit: Option<u32>,
    offset: Option<u32>,
) -> Result<SearchAlbumsResult, AppError> {
    let kw = keyword.trim();
    if kw.is_empty() {
        return Ok(SearchAlbumsResult {
            albums: vec![],
            total: 0,
        });
    }
    state
        .protocol
        .search_albums(kw, limit.unwrap_or(30), offset.unwrap_or(0))
        .await
}

#[tauri::command]
pub async fn search_playlists(
    state: State<'_, AppState>,
    keyword: String,
    limit: Option<u32>,
    offset: Option<u32>,
) -> Result<SearchPlaylistsResult, AppError> {
    let kw = keyword.trim();
    if kw.is_empty() {
        return Ok(SearchPlaylistsResult {
            playlists: vec![],
            total: 0,
        });
    }
    state
        .protocol
        .search_playlists(kw, limit.unwrap_or(30), offset.unwrap_or(0))
        .await
}

#[tauri::command]
pub async fn library_get_artist_detail(
    state: State<'_, AppState>,
    artist_id: u64,
) -> Result<ArtistDetail, AppError> {
    state.protocol.get_artist_detail(artist_id).await
}

#[tauri::command]
pub async fn library_get_artist_albums(
    state: State<'_, AppState>,
    artist_id: u64,
    limit: Option<u32>,
    offset: Option<u32>,
) -> Result<ArtistAlbumsPage, AppError> {
    state
        .protocol
        .get_artist_albums(artist_id, limit.unwrap_or(30), offset.unwrap_or(0))
        .await
}

#[tauri::command]
pub async fn library_get_album_detail(
    state: State<'_, AppState>,
    album_id: u64,
) -> Result<AlbumDetail, AppError> {
    state.protocol.get_album_detail(album_id).await
}

#[tauri::command]
pub async fn library_subscribe_playlist(
    state: State<'_, AppState>,
    playlist_id: u64,
    subscribe: bool,
) -> Result<bool, AppError> {
    state
        .protocol
        .subscribe_playlist(playlist_id, subscribe)
        .await?;
    invalidate_playlist_detail_cache(playlist_id);
    if let Ok(uid) = current_uid(&state).await {
        invalidate_playlists_cache(uid);
    }
    Ok(subscribe)
}

#[tauri::command]
pub async fn library_get_daily_recommend(
    state: State<'_, AppState>,
    force_refresh: bool,
) -> Result<DailyRecommendResult, AppError> {
    let uid = current_uid(&state).await?;

    let day_key = current_recommend_day_key();
    if !force_refresh {
        if let Some(cached) = load_daily_recommend_cache(uid, &day_key) {
            return Ok(cached);
        }
    }

    match state.protocol.get_daily_recommend().await {
        Ok(result) => {
            save_daily_recommend_cache(uid, &result);
            Ok(result)
        }
        Err(err) => {
            if !force_refresh {
                if let Some(stale) = load_daily_recommend_cache_stale(uid) {
                    tracing::warn!("获取每日推荐失败，回退至本地缓存: {err}");
                    return Ok(stale);
                }
            }
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn library_get_song_lyric(
    state: State<'_, AppState>,
    song_id: u64,
) -> Result<LyricData, AppError> {
    if let Some(cached) = load_lyric_cache(song_id) {
        return Ok(cached);
    }

    let lyric = state.protocol.get_song_lyric(song_id).await?;
    save_lyric_cache(&lyric);
    Ok(lyric)
}

#[tauri::command]
pub async fn library_get_liked_ids(state: State<'_, AppState>) -> Result<Vec<u64>, AppError> {
    let uid = current_uid(&state).await?;
    if let Some(cached) = load_liked_ids_cache(uid) {
        *state.liked_ids.write().await = cached.iter().copied().collect();
        state.refresh_tray().await;
        return Ok(cached);
    }
    let ids = state.protocol.get_liked_song_ids(uid).await?;
    save_liked_ids_cache(uid, &ids);
    *state.liked_ids.write().await = ids.iter().copied().collect();
    state.refresh_tray().await;
    Ok(ids)
}

#[tauri::command]
pub async fn library_toggle_like(
    state: State<'_, AppState>,
    song_id: u64,
    like: bool,
) -> Result<bool, AppError> {
    state.protocol.set_song_like(song_id, like).await?;
    invalidate_playlist_caches();
    if let Ok(uid) = current_uid(&state).await {
        invalidate_liked_ids_cache(uid);
    }
    {
        let mut guard = state.liked_ids.write().await;
        if like {
            guard.insert(song_id);
        } else {
            guard.remove(&song_id);
        }
    }
    state.refresh_tray().await;
    Ok(like)
}

#[tauri::command]
pub async fn library_playlist_add_tracks(
    state: State<'_, AppState>,
    playlist_id: u64,
    track_ids: Vec<u64>,
) -> Result<(), AppError> {
    state
        .protocol
        .manipulate_playlist_tracks(playlist_id, &track_ids, true)
        .await?;
    invalidate_playlist_detail_cache(playlist_id);
    if let Ok(uid) = current_uid(&state).await {
        invalidate_playlists_cache(uid);
        invalidate_liked_ids_cache(uid);
    }
    Ok(())
}

#[tauri::command]
pub async fn library_playlist_remove_tracks(
    state: State<'_, AppState>,
    playlist_id: u64,
    track_ids: Vec<u64>,
    is_liked: Option<bool>,
) -> Result<(), AppError> {
    state
        .protocol
        .manipulate_playlist_tracks(playlist_id, &track_ids, false)
        .await?;
    invalidate_playlist_detail_cache(playlist_id);
    if let Ok(uid) = current_uid(&state).await {
        invalidate_playlists_cache(uid);
        if is_liked == Some(true) {
            invalidate_liked_ids_cache(uid);
            {
                let mut guard = state.liked_ids.write().await;
                for id in &track_ids {
                    guard.remove(id);
                }
            }
            state.refresh_tray().await;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn library_playlist_reorder_tracks(
    state: State<'_, AppState>,
    playlist_id: u64,
    track_ids: Vec<u64>,
) -> Result<(), AppError> {
    state
        .protocol
        .update_playlist_track_order(playlist_id, &track_ids)
        .await?;
    invalidate_playlist_detail_cache(playlist_id);
    Ok(())
}

#[tauri::command]
pub async fn library_create_playlist(
    state: State<'_, AppState>,
    name: String,
    privacy: bool,
) -> Result<PlaylistSummary, AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::Protocol("歌单名称不能为空".to_string()));
    }
    let summary = state.protocol.create_playlist(trimmed, privacy).await?;
    if let Ok(uid) = current_uid(&state).await {
        invalidate_playlists_cache(uid);
    }
    Ok(summary)
}

#[tauri::command]
pub async fn library_rename_playlist(
    state: State<'_, AppState>,
    playlist_id: u64,
    name: String,
) -> Result<(), AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::Protocol("歌单名称不能为空".to_string()));
    }
    state.protocol.rename_playlist(playlist_id, trimmed).await?;
    invalidate_playlist_detail_cache(playlist_id);
    if let Ok(uid) = current_uid(&state).await {
        invalidate_playlists_cache(uid);
    }
    Ok(())
}

#[tauri::command]
pub async fn library_delete_playlist(
    state: State<'_, AppState>,
    playlist_id: u64,
) -> Result<(), AppError> {
    state.protocol.delete_playlist(playlist_id).await?;
    invalidate_playlist_detail_cache(playlist_id);
    if let Ok(uid) = current_uid(&state).await {
        invalidate_playlists_cache(uid);
    }
    Ok(())
}

#[tauri::command]
pub async fn library_get_song_comments(
    state: State<'_, AppState>,
    song_id: u64,
    limit: Option<u32>,
    offset: Option<u32>,
    before_time: Option<i64>,
) -> Result<CommentsPage, AppError> {
    state
        .protocol
        .get_song_comments(
            song_id,
            limit.unwrap_or(20),
            offset.unwrap_or(0),
            before_time.unwrap_or(0),
        )
        .await
}

#[tauri::command]
pub async fn library_post_song_comment(
    state: State<'_, AppState>,
    song_id: u64,
    content: String,
) -> Result<Option<SongComment>, AppError> {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return Err(AppError::Protocol("评论内容不能为空".to_string()));
    }
    state.protocol.post_song_comment(song_id, trimmed).await
}

#[tauri::command]
pub async fn library_reply_song_comment(
    state: State<'_, AppState>,
    song_id: u64,
    comment_id: u64,
    content: String,
) -> Result<Option<SongComment>, AppError> {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return Err(AppError::Protocol("回复内容不能为空".to_string()));
    }
    state
        .protocol
        .reply_song_comment(song_id, comment_id, trimmed)
        .await
}

#[tauri::command]
pub async fn library_delete_song_comment(
    state: State<'_, AppState>,
    song_id: u64,
    comment_id: u64,
) -> Result<(), AppError> {
    state
        .protocol
        .delete_song_comment(song_id, comment_id)
        .await
}

#[tauri::command]
pub async fn library_like_song_comment(
    state: State<'_, AppState>,
    song_id: u64,
    comment_id: u64,
    like: bool,
) -> Result<bool, AppError> {
    state
        .protocol
        .like_song_comment(song_id, comment_id, like)
        .await?;
    Ok(like)
}

static THUMB_CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();

fn encode_base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(((bytes.len() + 2) / 3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((triple >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(triple & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[tauri::command]
pub async fn library_fetch_cover_thumb_data_url(url: String) -> Result<String, AppError> {
    let parsed = reqwest::Url::parse(&url)
        .map_err(|_| AppError::InvalidInput("无效的封面 URL".to_string()))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(AppError::InvalidInput("不支持的 URL 协议".to_string()));
    }
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    if !host.ends_with(".music.126.net") && !host.ends_with(".126.net") {
        return Err(AppError::InvalidInput("不允许的封面域名".to_string()));
    }

    let client = THUMB_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(6))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    });

    let resp = client
        .get(parsed)
        .send()
        .await
        .map_err(|e| AppError::Protocol(format!("拉取封面缩略图失败: {e}")))?;

    if !resp.status().is_success() {
        return Err(AppError::Protocol(format!(
            "封面缩略图响应异常: {}",
            resp.status()
        )));
    }

    let mime = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(';').next().unwrap_or("").trim().to_ascii_lowercase())
        .filter(|m| matches!(m.as_str(), "image/jpeg" | "image/png" | "image/webp" | "image/gif"))
        .unwrap_or_else(|| "image/jpeg".to_string());

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| AppError::Protocol(format!("读取封面缩略图失败: {e}")))?;

    if bytes.len() > 128 * 1024 {
        return Err(AppError::InvalidInput("封面缩略图体积过大".to_string()));
    }

    Ok(format!("data:{mime};base64,{}", encode_base64(&bytes)))
}
