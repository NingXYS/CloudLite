pub mod commands;
pub mod error;
pub mod models;
pub mod platform;
pub mod player;
pub mod protocol;
pub mod storage;

use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tauri::{Emitter, Manager, RunEvent, WindowEvent};
use tokio::sync::RwLock;
use tracing::warn;
use tracing_subscriber::EnvFilter;

use crate::commands::auth::{
    app_quit, auth_logout, auth_qr_create, auth_qr_poll, auth_restore, AppState,
};
use crate::commands::library::{
    library_create_playlist, library_delete_playlist, library_delete_song_comment,
    library_fetch_cover_thumb_data_url, library_get_album_detail, library_get_artist_albums,
    library_get_artist_detail, library_get_cover_proxy_base,
    library_get_daily_recommend, library_get_liked_ids, library_get_playlist_preview,
    library_get_playlist_tracks, library_get_playlists, library_get_song_comments, library_get_song_lyric,
    library_like_song_comment, library_playlist_add_tracks, library_playlist_remove_tracks,
    library_playlist_reorder_tracks, library_post_song_comment, library_rename_playlist,
    library_reply_song_comment, library_subscribe_playlist, library_toggle_like, search_albums,
    search_artists, search_playlists, search_tracks,
};
use crate::commands::player::{
    player_clear_queue, player_enqueue_next, player_enqueue_tail, player_get_state, player_next,
    player_play_playlist, player_play_track, player_prev, player_remove_queue_item, player_seek,
    player_set_play_mode, player_set_quality, player_set_spectrum_enabled, player_set_volume,
    player_toggle_pause,
};
use crate::platform::tray::init_tray;
use crate::player::controller::{PlayerBroadcastEvent, PlayerController};
use crate::protocol::endpoints::NeteaseProtocol;
use crate::protocol::NcmProtocol;
use crate::storage::cache::{load_lyric_cache, save_lyric_cache};
use crate::storage::settings::load_settings;

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let settings = load_settings();
    let protocol: Arc<dyn NcmProtocol> =
        Arc::new(NeteaseProtocol::new().expect("初始化网易云协议客户端失败"));
    let player = PlayerController::new(Arc::clone(&protocol));

    let app = tauri::Builder::default()
        .manage(AppState {
            protocol,
            player: Arc::clone(&player),
            current_user: Arc::new(RwLock::new(None)),
            liked_ids: Arc::new(RwLock::new(HashSet::new())),
            close_to_tray: Arc::new(AtomicBool::new(settings.close_to_tray)),
            is_quitting: Arc::new(AtomicBool::new(false)),
            tray: Arc::new(Mutex::new(None)),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let state = app.state::<AppState>();

            let _ = crate::storage::cover_cache::start_local_cover_server();

            match init_tray(&handle, &state) {
                Ok(ctrl) => {
                    if let Ok(mut guard) = state.tray.lock() {
                        *guard = Some(ctrl);
                    }
                }
                Err(e) => {
                    warn!("初始化系统托盘失败（将以无托盘模式运行）: {e}");
                }
            }

            let mut rx = state.player.subscribe();
            let liked_ids = Arc::clone(&state.liked_ids);
            let tray_slot = Arc::clone(&state.tray);
            let protocol_for_lyric = Arc::clone(&state.protocol);
            let player_for_lyric = Arc::clone(&state.player);

            tauri::async_runtime::spawn(async move {
                let mut last_fetched_song_id: Option<u64> = None;

                while let Ok(evt) = rx.recv().await {
                    match evt {
                        PlayerBroadcastEvent::StateChanged(snap) => {
                            let liked = liked_ids.read().await.clone();
                            if let Ok(guard) = tray_slot.lock() {
                                if let Some(ctrl) = guard.as_ref() {
                                    ctrl.refresh(&snap, &liked);
                                }
                            }

                            match snap.current_track.as_ref() {
                                Some(track) => {
                                    let song_id = track.id;
                                    if last_fetched_song_id != Some(song_id) {
                                        last_fetched_song_id = Some(song_id);
                                        if let Some(cached) = load_lyric_cache(song_id) {
                                            if let Ok(guard) = tray_slot.lock() {
                                                if let Some(ctrl) = guard.as_ref() {
                                                    ctrl.set_lyric(Some(cached));
                                                }
                                            }
                                        } else {
                                            let proto = Arc::clone(&protocol_for_lyric);
                                            let p_ctrl = Arc::clone(&player_for_lyric);
                                            let tray_ref = Arc::clone(&tray_slot);
                                            tauri::async_runtime::spawn(async move {
                                                if let Ok(lyric) = proto.get_song_lyric(song_id).await {
                                                    save_lyric_cache(&lyric);
                                                    let cur_id = p_ctrl.current_track_id().await;
                                                    if cur_id == Some(song_id) {
                                                        if let Ok(guard) = tray_ref.lock() {
                                                            if let Some(ctrl) = guard.as_ref() {
                                                                ctrl.set_lyric(Some(lyric));
                                                            }
                                                        }
                                                    }
                                                }
                                            });
                                        }
                                    }
                                }
                                None => {
                                    last_fetched_song_id = None;
                                }
                            }

                            let _ = handle.emit("player:state-changed", snap);
                        }
                        PlayerBroadcastEvent::Progress(prog) => {
                            if let Ok(guard) = tray_slot.lock() {
                                if let Some(ctrl) = guard.as_ref() {
                                    ctrl.update_progress(prog.position_secs);
                                }
                            }
                            let _ = handle.emit("player:progress", prog);
                        }
                        PlayerBroadcastEvent::Notice(notice) => {
                            let _ = handle.emit("player:notice", notice);
                        }
                        PlayerBroadcastEvent::Spectrum(bars) => {
                            let _ = handle.emit("player:spectrum", bars);
                        }
                    }
                }
            });

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                if !state.is_quitting.load(Ordering::SeqCst)
                    && state.close_to_tray.load(Ordering::SeqCst)
                {
                    api.prevent_close();
                    let _ = window.hide();
                    if let Ok(guard) = state.tray.lock() {
                        if let Some(ctrl) = guard.as_ref() {
                            ctrl.set_window_visible(false);
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_quit,
            auth_restore,
            auth_qr_create,
            auth_qr_poll,
            auth_logout,
            library_get_playlists,
            library_get_playlist_tracks,
            library_get_playlist_preview,
            library_get_daily_recommend,
            library_get_song_lyric,
            library_get_liked_ids,
            library_toggle_like,
            library_playlist_add_tracks,
            library_playlist_remove_tracks,
            library_playlist_reorder_tracks,
            library_create_playlist,
            library_rename_playlist,
            library_delete_playlist,
            library_get_song_comments,
            library_post_song_comment,
            library_reply_song_comment,
            library_delete_song_comment,
            library_like_song_comment,
            library_get_cover_proxy_base,
            library_fetch_cover_thumb_data_url,
            library_get_album_detail,
            library_get_artist_albums,
            library_get_artist_detail,
            library_subscribe_playlist,
            search_albums,
            search_artists,
            search_playlists,
            search_tracks,
            player_get_state,
            player_play_playlist,
            player_play_track,
            player_enqueue_next,
            player_enqueue_tail,
            player_remove_queue_item,
            player_clear_queue,
            player_toggle_pause,
            player_next,
            player_prev,
            player_seek,
            player_set_volume,
            player_set_play_mode,
            player_set_quality,
            player_set_spectrum_enabled,
        ])
        .build(tauri::generate_context!())
        .expect("构建 Tauri 应用失败");

    app.run(move |_app_handle, event| {
        if matches!(event, RunEvent::Exit) {
            let p = Arc::clone(&player);
            tauri::async_runtime::block_on(async move {
                p.shutdown().await;
            });
        }
    });
}
