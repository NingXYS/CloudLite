use tauri::State;

use crate::commands::auth::{current_uid, AppState};
use crate::error::AppError;
use crate::models::{
    CommentsPage, DailyRecommendResult, LyricData, PlaylistDetail, PlaylistSummary, SearchResult,
    SongComment,
};
use crate::protocol::endpoints::current_recommend_day_key;
use crate::storage::cache::{
    invalidate_liked_ids_cache, invalidate_playlist_caches, invalidate_playlist_detail_cache,
    invalidate_playlists_cache, load_daily_recommend_cache, load_daily_recommend_cache_stale,
    load_liked_ids_cache, load_lyric_cache, load_playlist_detail_cache,
    load_playlist_detail_cache_stale, load_playlists_cache, load_playlists_cache_stale,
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
