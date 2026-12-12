pub mod commands;
pub mod error;
pub mod models;
pub mod platform;
pub mod player;
pub mod protocol;
pub mod storage;

use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use tauri::{Emitter, Manager, RunEvent, WindowEvent};
use tokio::sync::{broadcast, mpsc, RwLock};
use tracing::{info, warn};
use tracing_subscriber::EnvFilter;

use crate::commands::auth::{
    app_quit, auth_logout, auth_qr_create, auth_qr_poll, auth_restore, AppState,
};
use crate::commands::library::{
    library_clear_recent_plays, library_create_playlist, library_delete_playlist,
    library_delete_song_comment, library_fetch_cover_thumb_data_url, library_get_album_detail,
    library_get_artist_albums, library_get_artist_detail, library_get_cover_proxy_base,
    library_get_daily_recommend, library_get_liked_ids, library_get_playlist_preview,
    library_get_playlist_tracks, library_get_playlists, library_get_recent_plays,
    library_get_song_comments, library_get_song_lyric, library_like_song_comment,
    library_playlist_add_tracks, library_playlist_remove_tracks, library_playlist_reorder_tracks,
    library_post_song_comment, library_remove_recent_play, library_rename_playlist,
    library_reply_song_comment, library_subscribe_playlist, library_toggle_like, search_albums,
    search_artists, search_playlists, search_tracks,
};
use crate::commands::player::{
    player_clear_queue, player_enqueue_next, player_enqueue_tail, player_get_state,
    player_get_waveform, player_next, player_play_playlist, player_play_track, player_prev,
    player_remove_queue_item, player_seek, player_set_play_mode, player_set_quality,
    player_set_spectrum_enabled, player_set_volume, player_toggle_pause,
};
use crate::models::{LyricData, PlaybackStatus, PlayerSnapshot};
use crate::platform::tray::init_tray;
use crate::player::controller::{PlayerBroadcastEvent, PlayerController};
use crate::protocol::endpoints::NeteaseProtocol;
use crate::protocol::NcmProtocol;
use crate::storage::cache::{load_lyric_cache, save_lyric_cache};
use crate::storage::recent::record_recent_play;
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
            auth_epoch: Arc::new(AtomicU64::new(0)),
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
            let current_user_for_recent = Arc::clone(&state.current_user);
            let tray_slot = Arc::clone(&state.tray);
            let protocol_for_lyric = Arc::clone(&state.protocol);
            let player_for_lyric = Arc::clone(&state.player);

            enum TrayCmd {
                Refresh(Box<PlayerSnapshot>, bool),
                Progress(f64),
                SetLyric(LyricData),
            }
            let (tray_tx, mut tray_rx) = mpsc::channel::<TrayCmd>(64);
            let tray_slot_worker = Arc::clone(&tray_slot);
            tauri::async_runtime::spawn(async move {
                while let Some(cmd) = tray_rx.recv().await {
                    let ctrl_opt = tray_slot_worker.lock().ok().and_then(|g| g.clone());
                    let Some(ctrl) = ctrl_opt else {
                        continue;
                    };
                    let _ = tokio::task::spawn_blocking(move || match cmd {
                        TrayCmd::Refresh(snap, is_liked) => ctrl.refresh(&snap, is_liked),
                        TrayCmd::Progress(pos) => ctrl.update_progress(pos),
                        TrayCmd::SetLyric(lyric) => ctrl.set_lyric(Some(lyric)),
                    })
                    .await;
                }
            });

            tauri::async_runtime::spawn(async move {
                struct CloudPlaySession {
                    song_id: u64,
                    source_id: u64,
                    duration_secs: u64,
                    last_position_secs: f64,
                    accumulated_secs: f64,
                    last_tick_at: Option<Instant>,
                    is_playing: bool,
                    play_reported: bool,
                }

                let spawn_report_play =
                    |proto: Arc<dyn NcmProtocol>,
                     song_id: u64,
                     source_id: u64,
                     played_secs: u64,
                     completed: bool| {
                        tauri::async_runtime::spawn(async move {
                            match proto
                                .report_song_play(song_id, source_id, played_secs, completed)
                                .await
                            {
                                Ok(()) => {
                                    info!(
                                        "已同步播放记录至云端: song_id={song_id}, time={played_secs}s, completed={completed}"
                                    );
                                }
                                Err(err) => {
                                    warn!("同步播放记录至云端失败 (song_id={song_id}): {err}");
                                }
                            }
                        });
                    };

                let mut last_fetched_song_id: Option<u64> = None;
                let mut last_recorded_song_id: Option<u64> = None;
                let mut active_session: Option<CloudPlaySession> = None;

                loop {
                    let evt = match rx.recv().await {
                        Ok(evt) => evt,
                        Err(broadcast::error::RecvError::Lagged(skipped)) => {
                            warn!("播放器事件广播通道滞后，已跳过 {skipped} 条事件");
                            continue;
                        }
                        Err(broadcast::error::RecvError::Closed) => break,
                    };
                    match evt {
                        PlayerBroadcastEvent::StateChanged(snap) => {
                            let snap = *snap;
                            // 优先立即广播给前端 UI，绝不让托盘 GTK/D-Bus 同步调用阻塞播放状态推送
                            let _ = handle.emit("player:state-changed", &snap);

                            let is_liked = match snap.current_track.as_ref() {
                                Some(t) => liked_ids.read().await.contains(&t.id),
                                None => false,
                            };
                            let _ = tray_tx.try_send(TrayCmd::Refresh(Box::new(snap.clone()), is_liked));

                            match snap.current_track.as_ref() {
                                Some(track) => {
                                    let song_id = track.id;
                                    let is_playing = snap.status == PlaybackStatus::Playing;
                                    if is_playing && last_recorded_song_id != Some(song_id) {
                                        let current_uid = current_user_for_recent
                                            .read()
                                            .await
                                            .as_ref()
                                            .map(|u| u.uid);

                                        // 切歌时将上一首尚未上报且有效播放 >= 5s 的曲目补报至云端
                                        if let Some(prev) = active_session.take() {
                                            if current_uid.is_some()
                                                && !prev.play_reported
                                                && prev.accumulated_secs >= 5.0
                                            {
                                                let played = prev
                                                    .accumulated_secs
                                                    .max(prev.last_position_secs)
                                                    .round() as u64;
                                                let completed = prev.duration_secs > 0
                                                    && prev.last_position_secs + 3.0
                                                        >= prev.duration_secs as f64;
                                                spawn_report_play(
                                                    Arc::clone(&protocol_for_lyric),
                                                    prev.song_id,
                                                    prev.source_id,
                                                    played.min(prev.duration_secs.max(1)),
                                                    completed,
                                                );
                                            }
                                        }

                                        last_recorded_song_id = Some(song_id);
                                        let source_id = track.album_id.unwrap_or(0);
                                        let duration_secs = (track.duration_ms / 1000).max(1);
                                        active_session = Some(CloudPlaySession {
                                            song_id,
                                            source_id,
                                            duration_secs,
                                            last_position_secs: snap.position_secs,
                                            accumulated_secs: 0.0,
                                            last_tick_at: Some(Instant::now()),
                                            is_playing: true,
                                            play_reported: false,
                                        });

                                        if let Some(uid) = current_uid {
                                            let track_clone = track.clone();
                                            let app_for_recent = handle.clone();
                                            tauri::async_runtime::spawn(async move {
                                                if let Ok(updated) = tokio::task::spawn_blocking(
                                                    move || record_recent_play(uid, track_clone),
                                                )
                                                .await
                                                {
                                                    let _ = app_for_recent
                                                        .emit("library:recent-changed", &updated);
                                                }
                                            });

                                            // 同步发送 startplay 至网易云，使手机端“最近播放”立即感知开播
                                            let proto_start = Arc::clone(&protocol_for_lyric);
                                            tauri::async_runtime::spawn(async move {
                                                match proto_start
                                                    .report_song_start(song_id, source_id)
                                                    .await
                                                {
                                                    Ok(()) => {
                                                        info!("已同步开始播放至云端: song_id={song_id}");
                                                    }
                                                    Err(err) => {
                                                        warn!(
                                                            "同步开始播放至云端失败 (song_id={song_id}): {err}"
                                                        );
                                                    }
                                                }
                                            });
                                        }
                                    } else if let Some(ref mut sess) = active_session {
                                        if sess.song_id == song_id {
                                            sess.is_playing = is_playing;
                                            sess.last_tick_at =
                                                if is_playing { Some(Instant::now()) } else { None };
                                        }
                                    }
                                    if last_fetched_song_id != Some(song_id) {
                                        last_fetched_song_id = Some(song_id);
                                        let proto = Arc::clone(&protocol_for_lyric);
                                        let p_ctrl = Arc::clone(&player_for_lyric);
                                        let tray_tx_lyric = tray_tx.clone();
                                        tauri::async_runtime::spawn(async move {
                                            let cached = tokio::task::spawn_blocking(move || {
                                                load_lyric_cache(song_id)
                                            })
                                            .await
                                            .ok()
                                            .flatten();
                                            let lyric_opt = if let Some(c) = cached {
                                                Some(c)
                                            } else if let Ok(lyric) =
                                                proto.get_song_lyric(song_id).await
                                            {
                                                let lyric_for_save = lyric.clone();
                                                let _ = tokio::task::spawn_blocking(move || {
                                                    save_lyric_cache(&lyric_for_save);
                                                })
                                                .await;
                                                Some(lyric)
                                            } else {
                                                None
                                            };
                                            if let Some(lyric) = lyric_opt {
                                                let cur_id = p_ctrl.current_track_id().await;
                                                if cur_id == Some(song_id) {
                                                    let _ = tray_tx_lyric
                                                        .try_send(TrayCmd::SetLyric(lyric));
                                                }
                                            }
                                        });
                                    }
                                }
                                None => {
                                    if let Some(prev) = active_session.take() {
                                        if !prev.play_reported
                                            && prev.accumulated_secs >= 5.0
                                            && current_user_for_recent.read().await.is_some()
                                        {
                                            let played = prev
                                                .accumulated_secs
                                                .max(prev.last_position_secs)
                                                .round() as u64;
                                            spawn_report_play(
                                                Arc::clone(&protocol_for_lyric),
                                                prev.song_id,
                                                prev.source_id,
                                                played.min(prev.duration_secs.max(1)),
                                                false,
                                            );
                                        }
                                    }
                                    last_fetched_song_id = None;
                                    last_recorded_song_id = None;
                                }
                            }
                        }
                        PlayerBroadcastEvent::Progress(prog) => {
                            let _ = handle.emit("player:progress", &prog);
                            let _ = tray_tx.try_send(TrayCmd::Progress(prog.position_secs));

                            if let Some(ref mut sess) = active_session {
                                if prog.duration_secs > 1.0 {
                                    sess.duration_secs = prog.duration_secs.round() as u64;
                                }
                                sess.last_position_secs = prog.position_secs;
                                if sess.is_playing && !prog.buffering {
                                    let now = Instant::now();
                                    if let Some(prev_t) = sess.last_tick_at {
                                        let dt = now.duration_since(prev_t).as_secs_f64();
                                        if dt > 0.0 && dt <= 2.0 {
                                            sess.accumulated_secs += dt;
                                        }
                                    }
                                    sess.last_tick_at = Some(now);
                                }

                                if sess.is_playing && !sess.play_reported {
                                    let threshold = if sess.duration_secs < 24 {
                                        sess.duration_secs.saturating_sub(2).max(3)
                                    } else {
                                        (sess.duration_secs / 2).clamp(12, 25)
                                    };
                                    let near_end = sess.duration_secs > 0
                                        && prog.position_secs + 2.0 >= sess.duration_secs as f64
                                        && sess.accumulated_secs >= 3.0;
                                    if sess.accumulated_secs >= threshold as f64 || near_end {
                                        sess.play_reported = true;
                                        if current_user_for_recent.read().await.is_some() {
                                            let report_secs = sess
                                                .duration_secs
                                                .max(sess.accumulated_secs.round() as u64)
                                                .max(1);
                                            spawn_report_play(
                                                Arc::clone(&protocol_for_lyric),
                                                sess.song_id,
                                                sess.source_id,
                                                report_secs,
                                                true,
                                            );
                                        }
                                    }
                                }
                            }
                        }
                        PlayerBroadcastEvent::Notice(notice) => {
                            let _ = handle.emit("player:notice", notice);
                        }
                        PlayerBroadcastEvent::Spectrum(bars) => {
                            let _ = handle.emit("player:spectrum", bars);
                        }
                        PlayerBroadcastEvent::Waveform(waveform) => {
                            let _ = handle.emit("player:waveform", waveform);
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
                    let ctrl_opt = state.tray.lock().ok().and_then(|g| g.clone());
                    if let Some(ctrl) = ctrl_opt {
                        ctrl.set_window_visible(false);
                    }
                    let p = Arc::clone(&state.player);
                    tauri::async_runtime::spawn(async move {
                        let _ = p.set_spectrum_enabled(false).await;
                    });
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
            library_get_recent_plays,
            library_remove_recent_play,
            library_clear_recent_plays,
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
            player_get_waveform,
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
