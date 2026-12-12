use tauri::{AppHandle, Emitter, State};

use crate::commands::auth::{current_uid, AppState};
use crate::error::AppError;
use crate::models::{
    AlbumDetail, ArtistAlbumsPage, ArtistDetail, CommentsPage, DailyRecommendResult, LyricData,
    PlaylistDetail, PlaylistSummary, RecentPlayItem, SearchAlbumsResult, SearchArtistsResult,
    SearchPlaylistsResult, SearchResult, SongComment, Track,
};
use crate::protocol::endpoints::current_recommend_day_key;
use crate::storage::recent::{
    clear_recent_plays, load_recent_plays, merge_cloud_recent_plays, remove_recent_play,
};
use crate::storage::cache::{
    invalidate_liked_ids_cache, invalidate_playlist_caches, invalidate_playlist_detail_cache,
    invalidate_playlists_cache, load_daily_recommend_cache, load_daily_recommend_cache_stale,
    load_liked_ids_cache, load_lyric_cache, load_playlist_detail_cache,
    load_playlist_detail_cache_stale, load_playlist_preview_cache,
    load_playlist_preview_cache_stale, load_playlists_cache,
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
        if let Ok(Some(cached)) =
            tokio::task::spawn_blocking(move || load_playlists_cache(uid)).await
        {
            return Ok(cached);
        }
    }

    match state.protocol.get_user_playlists(uid).await {
        Ok(playlists) => {
            let to_save = playlists.clone();
            tokio::task::spawn_blocking(move || save_playlists_cache(uid, &to_save));
            Ok(playlists)
        }
        Err(err) => {
            if !force_refresh {
                if let Ok(Some(stale)) =
                    tokio::task::spawn_blocking(move || load_playlists_cache_stale(uid)).await
                {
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
        if let Ok(Some(cached)) =
            tokio::task::spawn_blocking(move || load_playlist_detail_cache(playlist_id)).await
        {
            return Ok(cached);
        }
    }

    match state.protocol.get_playlist_detail(playlist_id).await {
        Ok(detail) => {
            let to_save = detail.clone();
            tokio::task::spawn_blocking(move || save_playlist_detail_cache(&to_save));
            Ok(detail)
        }
        Err(err) => {
            if !force_refresh {
                if let Ok(Some(stale)) =
                    tokio::task::spawn_blocking(move || load_playlist_detail_cache_stale(playlist_id))
                        .await
                {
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
    if let Ok(Some(tracks)) = tokio::task::spawn_blocking(move || {
        if let Some(detail) = load_playlist_detail_cache(playlist_id) {
            return Some(detail.tracks.into_iter().take(take).collect());
        }
        load_playlist_preview_cache(playlist_id)
            .map(|cached| cached.into_iter().take(take).collect())
    })
    .await
    {
        return Ok(tracks);
    }

    match state.protocol.get_playlist_preview(playlist_id, take).await {
        Ok(tracks) => {
            let to_save = tracks.clone();
            tokio::task::spawn_blocking(move || save_playlist_preview_cache(playlist_id, &to_save));
            Ok(tracks)
        }
        Err(err) => {
            if let Ok(Some(stale)) = tokio::task::spawn_blocking(move || {
                if let Some(stale) = load_playlist_detail_cache_stale(playlist_id) {
                    return Some(stale.tracks.into_iter().take(take).collect());
                }
                load_playlist_preview_cache_stale(playlist_id)
                    .map(|p| p.into_iter().take(take).collect())
            })
            .await
            {
                return Ok(stale);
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
        let dk = day_key.clone();
        if let Ok(Some(cached)) =
            tokio::task::spawn_blocking(move || load_daily_recommend_cache(uid, &dk)).await
        {
            return Ok(cached);
        }
    }

    match state.protocol.get_daily_recommend().await {
        Ok(result) => {
            let to_save = result.clone();
            tokio::task::spawn_blocking(move || save_daily_recommend_cache(uid, &to_save));
            Ok(result)
        }
        Err(err) => {
            if !force_refresh {
                if let Ok(Some(stale)) =
                    tokio::task::spawn_blocking(move || load_daily_recommend_cache_stale(uid)).await
                {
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
    if let Ok(Some(cached)) =
        tokio::task::spawn_blocking(move || load_lyric_cache(song_id)).await
    {
        return Ok(cached);
    }

    let lyric = state.protocol.get_song_lyric(song_id).await?;
    let to_save = lyric.clone();
    tokio::task::spawn_blocking(move || save_lyric_cache(&to_save));
    Ok(lyric)
}

#[tauri::command]
pub async fn library_get_liked_ids(state: State<'_, AppState>) -> Result<Vec<u64>, AppError> {
    let uid = current_uid(&state).await?;
    if let Ok(Some(cached)) =
        tokio::task::spawn_blocking(move || load_liked_ids_cache(uid)).await
    {
        *state.liked_ids.write().await = cached.iter().copied().collect();
        state.refresh_tray().await;
        return Ok(cached);
    }
    let ids = state.protocol.get_liked_song_ids(uid).await?;
    let to_save = ids.clone();
    tokio::task::spawn_blocking(move || save_liked_ids_cache(uid, &to_save));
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

#[tauri::command]
pub fn library_get_cover_proxy_base() -> Option<String> {
    crate::storage::cover_cache::cover_proxy_base_url()
}

#[tauri::command]
pub async fn library_fetch_cover_thumb_data_url(url: String) -> Result<String, AppError> {
    let cover = crate::storage::cover_cache::fetch_or_load(&url).await?;
    use base64::Engine as _;
    Ok(format!(
        "data:{};base64,{}",
        cover.mime,
        base64::engine::general_purpose::STANDARD.encode(&cover.bytes)
    ))
}

#[tauri::command]
pub async fn library_get_recent_plays(
    state: State<'_, AppState>,
    sync_cloud: bool,
) -> Result<Vec<RecentPlayItem>, AppError> {
    let uid = current_uid(&state).await?;
    let local = tokio::task::spawn_blocking(move || load_recent_plays(uid))
        .await
        .unwrap_or_default();

    if !sync_cloud && !local.is_empty() {
        return Ok(local);
    }

    match state.protocol.get_recent_songs(300).await {
        Ok(cloud) => {
            let merged =
                tokio::task::spawn_blocking(move || merge_cloud_recent_plays(uid, cloud))
                    .await
                    .unwrap_or(local);
            Ok(merged)
        }
        Err(err) => {
            tracing::warn!("同步云端最近播放失败，返回本地记录: {err}");
            Ok(local)
        }
    }
}

#[tauri::command]
pub async fn library_remove_recent_play(
    app: AppHandle,
    state: State<'_, AppState>,
    song_id: u64,
) -> Result<Vec<RecentPlayItem>, AppError> {
    let uid = current_uid(&state).await?;
    let updated = tokio::task::spawn_blocking(move || remove_recent_play(uid, song_id))
        .await
        .map_err(|e| AppError::Storage(format!("移除最近播放记录失败: {e}")))?;
    let _ = app.emit("library:recent-changed", &updated);
    Ok(updated)
}

#[tauri::command]
pub async fn library_clear_recent_plays(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), AppError> {
    let uid = current_uid(&state).await?;
    tokio::task::spawn_blocking(move || clear_recent_plays(uid))
        .await
        .map_err(|e| AppError::Storage(format!("清空最近播放记录失败: {e}")))?;
    let empty: Vec<RecentPlayItem> = Vec::new();
    let _ = app.emit("library:recent-changed", &empty);
    Ok(())
}
