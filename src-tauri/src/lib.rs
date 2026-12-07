pub mod commands;
pub mod error;
pub mod models;
pub mod platform;
pub mod player;
pub mod protocol;
pub mod storage;

use std::sync::Arc;

use tauri::{Emitter, Manager, RunEvent};
use tokio::sync::RwLock;
use tracing_subscriber::EnvFilter;

use crate::commands::auth::{
    auth_logout, auth_qr_create, auth_qr_poll, auth_restore, AppState,
};
use crate::commands::library::{
    library_get_daily_recommend, library_get_liked_ids, library_get_playlist_tracks,
    library_get_playlists, library_get_song_lyric, library_toggle_like, search_tracks,
};
use crate::commands::player::{
    player_clear_queue, player_enqueue_next, player_enqueue_tail, player_get_state, player_next,
    player_play_playlist, player_play_track, player_prev, player_remove_queue_item, player_seek,
    player_set_play_mode, player_set_quality, player_set_volume, player_toggle_pause,
};
use crate::player::controller::{PlayerBroadcastEvent, PlayerController};
use crate::protocol::endpoints::NeteaseProtocol;
use crate::protocol::NcmProtocol;

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    crate::player::mpv_ipc::cleanup_orphan_mpv_sockets();

    let protocol: Arc<dyn NcmProtocol> =
        Arc::new(NeteaseProtocol::new().expect("初始化网易云协议客户端失败"));
    let player = PlayerController::new(Arc::clone(&protocol));

    let app = tauri::Builder::default()
        .manage(AppState {
            protocol,
            player: Arc::clone(&player),
            current_user: Arc::new(RwLock::new(None)),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let state = app.state::<AppState>();
            let mut rx = state.player.subscribe();

            tauri::async_runtime::spawn(async move {
                while let Ok(evt) = rx.recv().await {
                    match evt {
                        PlayerBroadcastEvent::StateChanged(snap) => {
                            let _ = handle.emit("player:state-changed", snap);
                        }
                        PlayerBroadcastEvent::Progress(prog) => {
                            let _ = handle.emit("player:progress", prog);
                        }
                        PlayerBroadcastEvent::Notice(notice) => {
                            let _ = handle.emit("player:notice", notice);
                        }
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            auth_restore,
            auth_qr_create,
            auth_qr_poll,
            auth_logout,
            library_get_playlists,
            library_get_playlist_tracks,
            library_get_daily_recommend,
            library_get_song_lyric,
            library_get_liked_ids,
            library_toggle_like,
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
