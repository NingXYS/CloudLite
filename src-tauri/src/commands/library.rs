use tauri::State;

use crate::commands::auth::{current_uid, AppState};
use crate::error::AppError;
use crate::models::{DailyRecommendResult, LyricData, PlaylistDetail, PlaylistSummary, SearchResult};
use crate::protocol::endpoints::current_recommend_day_key;
use crate::storage::cache::{
    invalidate_liked_ids_cache, invalidate_playlist_caches, load_daily_recommend_cache,
    load_liked_ids_cache, load_lyric_cache, load_playlist_detail_cache, load_playlists_cache,
    save_daily_recommend_cache, save_liked_ids_cache, save_lyric_cache, save_playlist_detail_cache,
    save_playlists_cache,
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

    let playlists = state.protocol.get_user_playlists(uid).await?;
    save_playlists_cache(uid, &playlists);
    Ok(playlists)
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

    let detail = state.protocol.get_playlist_detail(playlist_id).await?;
    save_playlist_detail_cache(&detail);
    Ok(detail)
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

    let result = state.protocol.get_daily_recommend().await?;
    save_daily_recommend_cache(uid, &result);
    Ok(result)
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
        return Ok(cached);
    }
    let ids = state.protocol.get_liked_song_ids(uid).await?;
    save_liked_ids_cache(uid, &ids);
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
    Ok(like)
}
