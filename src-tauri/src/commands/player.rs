use tauri::State;

use crate::commands::auth::AppState;
use crate::error::AppError;
use crate::models::{PlayMode, PlayerSnapshot, QualityLevel, Track, TrackWaveform};

#[tauri::command]
pub async fn player_get_state(state: State<'_, AppState>) -> Result<PlayerSnapshot, AppError> {
    Ok(state.player.get_state().await)
}

#[tauri::command]
pub async fn player_play_playlist(
    state: State<'_, AppState>,
    tracks: Vec<Track>,
    start_index: usize,
) -> Result<(), AppError> {
    state.player.play_playlist(tracks, start_index).await
}

#[tauri::command]
pub async fn player_play_track(
    state: State<'_, AppState>,
    track: Track,
) -> Result<(), AppError> {
    state.player.play_track(track).await
}

#[tauri::command]
pub async fn player_enqueue_next(
    state: State<'_, AppState>,
    track: Track,
) -> Result<(), AppError> {
    state.player.enqueue_next(track).await
}

#[tauri::command]
pub async fn player_enqueue_tail(
    state: State<'_, AppState>,
    track: Track,
) -> Result<(), AppError> {
    state.player.enqueue_tail(track).await
}

#[tauri::command]
pub async fn player_remove_queue_item(
    state: State<'_, AppState>,
    index: usize,
) -> Result<(), AppError> {
    state.player.remove_queue_item(index).await
}

#[tauri::command]
pub async fn player_clear_queue(state: State<'_, AppState>) -> Result<(), AppError> {
    state.player.clear_queue().await
}

#[tauri::command]
pub async fn player_toggle_pause(state: State<'_, AppState>) -> Result<(), AppError> {
    state.player.toggle_pause().await
}

#[tauri::command]
pub async fn player_next(state: State<'_, AppState>) -> Result<(), AppError> {
    state.player.next().await
}

#[tauri::command]
pub async fn player_prev(state: State<'_, AppState>) -> Result<(), AppError> {
    state.player.prev().await
}

#[tauri::command]
pub async fn player_seek(
    state: State<'_, AppState>,
    position_secs: f64,
) -> Result<(), AppError> {
    state.player.seek(position_secs).await
}

#[tauri::command]
pub async fn player_set_volume(
    state: State<'_, AppState>,
    volume: u8,
) -> Result<(), AppError> {
    state.player.set_volume(volume).await
}

#[tauri::command]
pub async fn player_set_play_mode(
    state: State<'_, AppState>,
    mode: PlayMode,
) -> Result<(), AppError> {
    state.player.set_play_mode(mode).await
}

#[tauri::command]
pub async fn player_set_quality(
    state: State<'_, AppState>,
    level: QualityLevel,
) -> Result<(), AppError> {
    state.player.set_quality(level).await
}

#[tauri::command]
pub async fn player_set_spectrum_enabled(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<(), AppError> {
    state.player.set_spectrum_enabled(enabled).await
}

#[tauri::command]
pub async fn player_get_waveform(
    state: State<'_, AppState>,
) -> Result<Option<TrackWaveform>, AppError> {
    Ok(state.player.get_current_waveform().await)
}
