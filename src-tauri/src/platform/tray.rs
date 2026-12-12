use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Emitter, Manager, Wry};
use tracing::warn;

use crate::commands::auth::AppState;
use crate::error::AppError;
use crate::models::{
    LikeChangedPayload, LyricData, NoticePayload, PlayMode, PlaybackStatus, PlayerSnapshot, Track,
};
use crate::storage::cache::{invalidate_liked_ids_cache, invalidate_playlist_caches};
use crate::storage::settings::{load_settings, update_settings, TrayDisplayMode};

#[derive(Clone)]
struct TrayTrackMeta {
    status: PlaybackStatus,
    track: Option<Track>,
}

#[derive(Default, PartialEq, Eq)]
struct TrayMenuCache {
    info_text: String,
    is_playing: bool,
    has_track: bool,
    is_liked: bool,
    play_mode: Option<PlayMode>,
    display_mode: Option<TrayDisplayMode>,
    window_visible: Option<bool>,
    tooltip: String,
}

#[derive(Clone)]
pub struct TrayController {
    tray: TrayIcon<Wry>,
    track_info: MenuItem<Wry>,
    play_pause: MenuItem<Wry>,
    prev: MenuItem<Wry>,
    next: MenuItem<Wry>,
    like: MenuItem<Wry>,
    play_mode: MenuItem<Wry>,
    display_mode_item: MenuItem<Wry>,
    #[allow(dead_code)]
    lyric_translation_item: CheckMenuItem<Wry>,
    #[allow(dead_code)]
    close_to_tray_item: CheckMenuItem<Wry>,
    toggle_window: MenuItem<Wry>,
    display_mode: Arc<Mutex<TrayDisplayMode>>,
    prefer_translation: Arc<AtomicBool>,
    window_visible: Arc<AtomicBool>,
    current_lyric: Arc<Mutex<Option<LyricData>>>,
    last_meta: Arc<Mutex<Option<TrayTrackMeta>>>,
    last_position_secs: Arc<Mutex<f64>>,
    last_bar_title: Arc<Mutex<String>>,
    last_menu_cache: Arc<Mutex<TrayMenuCache>>,
}

fn char_display_width(c: char) -> usize {
    if c.is_ascii() {
        1
    } else {
        2
    }
}

pub fn truncate_display_width(s: &str, max_width: usize) -> String {
    let mut width = 0;
    let mut out = String::new();
    let mut truncated = false;
    for ch in s.chars() {
        let w = char_display_width(ch);
        if width + w > max_width {
            truncated = true;
            break;
        }
        width += w;
        out.push(ch);
    }
    if truncated {
        out.push('…');
    }
    out
}

pub fn format_status_title(track: &Track, status: PlaybackStatus, max_width: usize) -> String {
    let prefix = if status == PlaybackStatus::Paused {
        "⏸ "
    } else {
        "♪ "
    };
    let body = if track.artists.is_empty() {
        track.name.clone()
    } else {
        format!("{} - {}", track.name, track.artists.join("/"))
    };
    let full = format!("{prefix}{body}");
    truncate_display_width(&full, max_width)
}

pub fn format_lyric_bar_text(line: &str, max_width: usize) -> String {
    let full = format!("♪ {line}");
    truncate_display_width(&full, max_width)
}

pub fn find_active_lyric_line(
    lyric: &LyricData,
    position_secs: f64,
    prefer_translation: bool,
) -> Option<&str> {
    if lyric.instrumental || lyric.lines.is_empty() || !position_secs.is_finite() {
        return None;
    }
    let threshold = position_secs + 0.15;
    let idx = lyric.lines.partition_point(|line| line.time_secs <= threshold);
    let line = idx.checked_sub(1).and_then(|i| lyric.lines.get(i))?;
    let text = if prefer_translation {
        line.translation
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| line.text.trim())
    } else {
        line.text.trim()
    };
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

fn play_mode_label(mode: PlayMode) -> &'static str {
    match mode {
        PlayMode::Sequence => "播放模式：顺序播放",
        PlayMode::RepeatOne => "播放模式：单曲循环",
        PlayMode::Shuffle => "播放模式：随机播放",
    }
}

fn display_mode_label(mode: TrayDisplayMode) -> &'static str {
    match mode {
        TrayDisplayMode::Lyric => "状态栏显示：实时歌词",
        TrayDisplayMode::Title => "状态栏显示：仅歌名",
        TrayDisplayMode::Hidden => "状态栏显示：隐藏",
    }
}

impl TrayController {
    pub fn refresh(&self, snap: &PlayerSnapshot, is_liked: bool) {
        if let Ok(mut guard) = self.last_meta.lock() {
            *guard = Some(TrayTrackMeta {
                status: snap.status,
                track: snap.current_track.clone(),
            });
        }
        if let Ok(mut guard) = self.last_position_secs.lock() {
            *guard = snap.position_secs;
        }
        let current_id = snap.current_track.as_ref().map(|t| t.id);
        if self.loaded_lyric_song_id() != current_id {
            if let Ok(mut guard) = self.current_lyric.lock() {
                *guard = None;
            }
        }

        let has_track = snap.current_track.is_some();
        let is_playing = snap.status == PlaybackStatus::Playing;
        let info_text = match &snap.current_track {
            Some(t) => format_status_title(t, snap.status, 64),
            None => "未在播放".to_string(),
        };
        // 先拷贝 display_mode 并立即释放锁，避免持锁跨 GTK 主线程同步调用引发死锁
        let mode_val = self
            .display_mode
            .lock()
            .map(|g| *g)
            .unwrap_or(TrayDisplayMode::Lyric);
        let visible = self.window_visible.load(Ordering::SeqCst);
        let tooltip = if has_track {
            format!("CloudLite · {info_text}")
        } else {
            "CloudLite".to_string()
        };

        // 仅对实际发生变化的托盘菜单项发起 GTK 主线程更新，避免音量/采样率等事件反复做 12 次同步主线程往返
        let (
            upd_info,
            upd_play_pause,
            upd_has_track,
            upd_like,
            upd_play_mode,
            upd_display_mode,
            upd_visible,
            upd_tooltip,
        ) = if let Ok(mut cache) = self.last_menu_cache.lock() {
            let upd_info = cache.info_text != info_text;
            let upd_play_pause = cache.is_playing != is_playing || cache.play_mode.is_none();
            let upd_has_track = cache.has_track != has_track || cache.play_mode.is_none();
            let upd_like = cache.is_liked != is_liked || cache.play_mode.is_none();
            let upd_play_mode = cache.play_mode != Some(snap.play_mode);
            let upd_display_mode = cache.display_mode != Some(mode_val);
            let upd_visible = cache.window_visible != Some(visible);
            let upd_tooltip = cache.tooltip != tooltip;
            cache.info_text = info_text.clone();
            cache.is_playing = is_playing;
            cache.has_track = has_track;
            cache.is_liked = is_liked;
            cache.play_mode = Some(snap.play_mode);
            cache.display_mode = Some(mode_val);
            cache.window_visible = Some(visible);
            cache.tooltip = tooltip.clone();
            (
                upd_info,
                upd_play_pause,
                upd_has_track,
                upd_like,
                upd_play_mode,
                upd_display_mode,
                upd_visible,
                upd_tooltip,
            )
        } else {
            (true, true, true, true, true, true, true, true)
        };

        if upd_info {
            let _ = self.track_info.set_text(&info_text);
        }
        if upd_play_pause {
            let _ = self
                .play_pause
                .set_text(if is_playing { "暂停" } else { "播放" });
        }
        if upd_has_track {
            let _ = self.play_pause.set_enabled(has_track);
            let _ = self.prev.set_enabled(has_track);
            let _ = self.next.set_enabled(has_track);
            let _ = self.like.set_enabled(has_track);
        }
        if upd_like {
            let _ = self.like.set_text(if is_liked {
                "♥ 取消喜欢"
            } else {
                "♡ 喜欢当前歌曲"
            });
        }
        if upd_play_mode {
            let _ = self.play_mode.set_text(play_mode_label(snap.play_mode));
        }
        if upd_display_mode {
            let _ = self.display_mode_item.set_text(display_mode_label(mode_val));
        }
        if upd_visible {
            let _ = self
                .toggle_window
                .set_text(if visible { "隐藏主窗口" } else { "显示主窗口" });
        }
        if upd_tooltip {
            let _ = self.tray.set_tooltip(Some(tooltip));
        }

        self.update_status_bar_title();
    }

    pub fn loaded_lyric_song_id(&self) -> Option<u64> {
        self.current_lyric
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|l| l.song_id))
    }

    pub fn set_lyric(&self, lyric: Option<LyricData>) {
        if let Ok(mut guard) = self.current_lyric.lock() {
            *guard = lyric;
        }
        self.update_status_bar_title();
    }

    pub fn update_progress(&self, position_secs: f64) {
        if let Ok(mut guard) = self.last_position_secs.lock() {
            *guard = position_secs;
        }
        // 非歌词模式或未在播放时，进度变化不会影响状态栏文字，直接短路避免无意义锁与字符串构造
        let mode = self
            .display_mode
            .lock()
            .map(|g| *g)
            .unwrap_or(TrayDisplayMode::Lyric);
        if mode != TrayDisplayMode::Lyric {
            return;
        }
        let is_playing = self
            .last_meta
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|m| m.status == PlaybackStatus::Playing))
            .unwrap_or(false);
        if !is_playing {
            return;
        }
        self.update_status_bar_title();
    }

    fn update_status_bar_title(&self) {
        let mode = self
            .display_mode
            .lock()
            .map(|g| *g)
            .unwrap_or(TrayDisplayMode::Lyric);
        let meta_opt = self.last_meta.lock().ok().and_then(|g| g.clone());
        let pos_secs = self.last_position_secs.lock().map(|g| *g).unwrap_or(0.0);
        let prefer_trans = self.prefer_translation.load(Ordering::SeqCst);

        let bar_title = match (mode, meta_opt.as_ref()) {
            (TrayDisplayMode::Hidden, _) | (_, None) => String::new(),
            (_, Some(meta)) => {
                let is_active = matches!(
                    meta.status,
                    PlaybackStatus::Playing | PlaybackStatus::Paused | PlaybackStatus::Loading
                );
                match (&meta.track, is_active) {
                    (Some(track), true) => match mode {
                        TrayDisplayMode::Hidden => String::new(),
                        TrayDisplayMode::Title => format_status_title(track, meta.status, 40),
                        TrayDisplayMode::Lyric => {
                            if meta.status == PlaybackStatus::Playing {
                                let lyric_line = self
                                    .current_lyric
                                    .lock()
                                    .ok()
                                    .and_then(|g| {
                                        g.as_ref()
                                            .filter(|l| l.song_id == track.id)
                                            .and_then(|l| {
                                                find_active_lyric_line(l, pos_secs, prefer_trans)
                                                    .map(ToString::to_string)
                                            })
                                    });
                                match lyric_line {
                                    Some(line) => format_lyric_bar_text(&line, 52),
                                    None => format_status_title(track, meta.status, 40),
                                }
                            } else {
                                format_status_title(track, meta.status, 40)
                            }
                        }
                    },
                    _ => String::new(),
                }
            }
        };

        if let Ok(mut last) = self.last_bar_title.lock() {
            if *last == bar_title {
                return;
            }
            *last = bar_title.clone();
        }
        let _ = self.tray.set_title(Some(bar_title));
    }

    pub fn set_window_visible(&self, visible: bool) {
        self.window_visible.store(visible, Ordering::SeqCst);
        let _ = self
            .toggle_window
            .set_text(if visible { "隐藏主窗口" } else { "显示主窗口" });
    }
}

pub fn init_tray(app: &AppHandle, state: &AppState) -> Result<TrayController, AppError> {
    let settings = load_settings();
    let initial_mode = settings.resolved_tray_display_mode();
    let display_mode = Arc::new(Mutex::new(initial_mode));
    let prefer_translation = Arc::new(AtomicBool::new(settings.tray_lyric_translation));
    let close_to_tray = Arc::clone(&state.close_to_tray);
    close_to_tray.store(settings.close_to_tray, Ordering::SeqCst);
    let window_visible = Arc::new(AtomicBool::new(true));

    let track_info = MenuItem::with_id(app, "tray_track_info", "未在播放", false, None::<&str>)
        .map_err(|e| AppError::Platform(e.to_string()))?;
    let sep1 = PredefinedMenuItem::separator(app).map_err(|e| AppError::Platform(e.to_string()))?;

    let play_pause = MenuItem::with_id(app, "tray_play_pause", "播放", false, None::<&str>)
        .map_err(|e| AppError::Platform(e.to_string()))?;
    let prev = MenuItem::with_id(app, "tray_prev", "上一首", false, None::<&str>)
        .map_err(|e| AppError::Platform(e.to_string()))?;
    let next = MenuItem::with_id(app, "tray_next", "下一首", false, None::<&str>)
        .map_err(|e| AppError::Platform(e.to_string()))?;
    let like = MenuItem::with_id(app, "tray_like", "♡ 喜欢当前歌曲", false, None::<&str>)
        .map_err(|e| AppError::Platform(e.to_string()))?;
    let play_mode = MenuItem::with_id(
        app,
        "tray_play_mode",
        play_mode_label(settings.play_mode),
        true,
        None::<&str>,
    )
    .map_err(|e| AppError::Platform(e.to_string()))?;
    let sep2 = PredefinedMenuItem::separator(app).map_err(|e| AppError::Platform(e.to_string()))?;

    let display_mode_item = MenuItem::with_id(
        app,
        "tray_display_mode",
        display_mode_label(initial_mode),
        true,
        None::<&str>,
    )
    .map_err(|e| AppError::Platform(e.to_string()))?;
    let lyric_translation_item = CheckMenuItem::with_id(
        app,
        "tray_lyric_translation",
        "状态栏歌词优先译文",
        true,
        settings.tray_lyric_translation,
        None::<&str>,
    )
    .map_err(|e| AppError::Platform(e.to_string()))?;
    let close_to_tray_item = CheckMenuItem::with_id(
        app,
        "tray_close_to_tray",
        "关闭时最小化到托盘",
        true,
        settings.close_to_tray,
        None::<&str>,
    )
    .map_err(|e| AppError::Platform(e.to_string()))?;
    let sep3 = PredefinedMenuItem::separator(app).map_err(|e| AppError::Platform(e.to_string()))?;

    let toggle_window =
        MenuItem::with_id(app, "tray_toggle_window", "隐藏主窗口", true, None::<&str>)
            .map_err(|e| AppError::Platform(e.to_string()))?;
    let quit = MenuItem::with_id(app, "tray_quit", "退出 CloudLite", true, None::<&str>)
        .map_err(|e| AppError::Platform(e.to_string()))?;

    let menu = Menu::with_items(
        app,
        &[
            &track_info,
            &sep1,
            &play_pause,
            &prev,
            &next,
            &like,
            &play_mode,
            &sep2,
            &display_mode_item,
            &lyric_translation_item,
            &close_to_tray_item,
            &sep3,
            &toggle_window,
            &quit,
        ],
    )
    .map_err(|e| AppError::Platform(e.to_string()))?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .menu(&menu)
        .tooltip("CloudLite")
        .title("");

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    let player = Arc::clone(&state.player);
    let protocol = Arc::clone(&state.protocol);
    let current_user = Arc::clone(&state.current_user);
    let liked_ids = Arc::clone(&state.liked_ids);
    let is_quitting = Arc::clone(&state.is_quitting);
    let tray_slot: Arc<Mutex<Option<TrayController>>> = Arc::clone(&state.tray);

    let display_mode_cb = Arc::clone(&display_mode);
    let prefer_translation_cb = Arc::clone(&prefer_translation);
    let close_to_tray_cb = Arc::clone(&close_to_tray);
    let window_visible_cb = Arc::clone(&window_visible);
    let display_mode_item_cb = display_mode_item.clone();
    let lyric_translation_item_cb = lyric_translation_item.clone();
    let close_to_tray_item_cb = close_to_tray_item.clone();
    let toggle_window_cb = toggle_window.clone();

    let tray = builder
        .on_menu_event(move |app_handle, event| {
            let id = event.id.as_ref();
            match id {
                "tray_play_pause" => {
                    let p = Arc::clone(&player);
                    tauri::async_runtime::spawn(async move {
                        let _ = p.toggle_pause().await;
                    });
                }
                "tray_prev" => {
                    let p = Arc::clone(&player);
                    tauri::async_runtime::spawn(async move {
                        let _ = p.prev().await;
                    });
                }
                "tray_next" => {
                    let p = Arc::clone(&player);
                    tauri::async_runtime::spawn(async move {
                        let _ = p.next().await;
                    });
                }
                "tray_like" => {
                    let p = Arc::clone(&player);
                    let proto = Arc::clone(&protocol);
                    let user_lock = Arc::clone(&current_user);
                    let liked_lock = Arc::clone(&liked_ids);
                    let tray_ref = Arc::clone(&tray_slot);
                    let ah = app_handle.clone();
                    tauri::async_runtime::spawn(async move {
                        let snap = p.snapshot_meta().await;
                        let Some(track) = snap.current_track.clone() else {
                            return;
                        };
                        let currently_liked = liked_lock.read().await.contains(&track.id);
                        let next_like = !currently_liked;
                        match proto.set_song_like(track.id, next_like).await {
                            Ok(()) => {
                                {
                                    let mut guard = liked_lock.write().await;
                                    if next_like {
                                        guard.insert(track.id);
                                    } else {
                                        guard.remove(&track.id);
                                    }
                                }
                                let uid_opt = user_lock.read().await.as_ref().map(|u| u.uid);
                                tauri::async_runtime::spawn_blocking(move || {
                                    invalidate_playlist_caches();
                                    if let Some(uid) = uid_opt {
                                        invalidate_liked_ids_cache(uid);
                                    }
                                });
                                let _ = ah.emit(
                                    "library:like-changed",
                                    LikeChangedPayload {
                                        song_id: track.id,
                                        liked: next_like,
                                    },
                                );
                                let _ = ah.emit(
                                    "player:notice",
                                    NoticePayload {
                                        kind: "like_updated".to_string(),
                                        message: if next_like {
                                            "已添加到「我喜欢的音乐」".to_string()
                                        } else {
                                            "已从「我喜欢的音乐」移除".to_string()
                                        },
                                    },
                                );
                                let ctrl_opt = tray_ref.lock().ok().and_then(|g| g.clone());
                                if let Some(ctrl) = ctrl_opt {
                                    ctrl.refresh(&snap, next_like);
                                }
                            }
                            Err(e) => {
                                warn!("托盘红心操作失败: {e}");
                            }
                        }
                    });
                }
                "tray_play_mode" => {
                    let p = Arc::clone(&player);
                    tauri::async_runtime::spawn(async move {
                        let current_mode = p.play_mode().await;
                        let next_mode = match current_mode {
                            PlayMode::Sequence => PlayMode::RepeatOne,
                            PlayMode::RepeatOne => PlayMode::Shuffle,
                            PlayMode::Shuffle => PlayMode::Sequence,
                        };
                        let _ = p.set_play_mode(next_mode).await;
                    });
                }
                "tray_display_mode" => {
                    let next_mode = {
                        let mut guard = display_mode_cb
                            .lock()
                            .unwrap_or_else(|poisoned| poisoned.into_inner());
                        let next = match *guard {
                            TrayDisplayMode::Lyric => TrayDisplayMode::Title,
                            TrayDisplayMode::Title => TrayDisplayMode::Hidden,
                            TrayDisplayMode::Hidden => TrayDisplayMode::Lyric,
                        };
                        *guard = next;
                        next
                    };
                    let _ = display_mode_item_cb.set_text(display_mode_label(next_mode));
                    tauri::async_runtime::spawn_blocking(move || {
                        let _ = update_settings(|s| {
                            s.tray_display_mode = Some(next_mode);
                            s.tray_show_title = next_mode != TrayDisplayMode::Hidden;
                        });
                    });
                    let ctrl_opt = tray_slot.lock().ok().and_then(|g| g.clone());
                    if let Some(ctrl) = ctrl_opt {
                        ctrl.update_status_bar_title();
                    }
                }
                "tray_lyric_translation" => {
                    let next_val = !prefer_translation_cb.load(Ordering::SeqCst);
                    prefer_translation_cb.store(next_val, Ordering::SeqCst);
                    let _ = lyric_translation_item_cb.set_checked(next_val);
                    tauri::async_runtime::spawn_blocking(move || {
                        let _ = update_settings(|s| {
                            s.tray_lyric_translation = next_val;
                        });
                    });
                    let ctrl_opt = tray_slot.lock().ok().and_then(|g| g.clone());
                    if let Some(ctrl) = ctrl_opt {
                        ctrl.update_status_bar_title();
                    }
                }
                "tray_close_to_tray" => {
                    let next_val = !close_to_tray_cb.load(Ordering::SeqCst);
                    close_to_tray_cb.store(next_val, Ordering::SeqCst);
                    let _ = close_to_tray_item_cb.set_checked(next_val);
                    tauri::async_runtime::spawn_blocking(move || {
                        let _ = update_settings(|s| {
                            s.close_to_tray = next_val;
                        });
                    });
                }
                "tray_toggle_window" => {
                    if let Some(win) = app_handle.get_webview_window("main") {
                        let visible = win.is_visible().unwrap_or(true);
                        if visible {
                            let _ = win.hide();
                            window_visible_cb.store(false, Ordering::SeqCst);
                            let _ = toggle_window_cb.set_text("显示主窗口");
                            let p = Arc::clone(&player);
                            tauri::async_runtime::spawn(async move {
                                let _ = p.set_spectrum_enabled(false).await;
                            });
                        } else {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                            window_visible_cb.store(true, Ordering::SeqCst);
                            let _ = toggle_window_cb.set_text("隐藏主窗口");
                        }
                    }
                }
                "tray_quit" => {
                    is_quitting.store(true, Ordering::SeqCst);
                    let p = Arc::clone(&player);
                    let ah = app_handle.clone();
                    tauri::async_runtime::spawn(async move {
                        p.shutdown().await;
                        ah.exit(0);
                    });
                }
                _ => {}
            }
        })
        .build(app)
        .map_err(|e| AppError::Platform(e.to_string()))?;

    Ok(TrayController {
        tray,
        track_info,
        play_pause,
        prev,
        next,
        like,
        play_mode,
        display_mode_item,
        lyric_translation_item,
        close_to_tray_item,
        toggle_window,
        display_mode,
        prefer_translation,
        window_visible,
        current_lyric: Arc::new(Mutex::new(None)),
        last_meta: Arc::new(Mutex::new(None)),
        last_position_secs: Arc::new(Mutex::new(0.0)),
        last_bar_title: Arc::new(Mutex::new(String::new())),
        last_menu_cache: Arc::new(Mutex::new(TrayMenuCache::default())),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::LyricLine;

    fn sample_track(name: &str, artists: Vec<&str>) -> Track {
        Track {
            id: 1,
            name: name.to_string(),
            artists: artists.into_iter().map(ToString::to_string).collect(),
            artist_ids: vec![],
            album: String::new(),
            album_id: None,
            cover_url: String::new(),
            duration_ms: 0,
            fee: 0,
            available: true,
            max_quality: None,
        }
    }

    #[test]
    fn test_format_status_title_variants() {
        let t1 = sample_track("Peace", vec!["Elle Coves"]);
        assert_eq!(
            format_status_title(&t1, PlaybackStatus::Playing, 40),
            "♪ Peace - Elle Coves"
        );
        assert_eq!(
            format_status_title(&t1, PlaybackStatus::Paused, 40),
            "⏸ Peace - Elle Coves"
        );

        let t2 = sample_track("纯音乐", vec![]);
        assert_eq!(format_status_title(&t2, PlaybackStatus::Playing, 40), "♪ 纯音乐");

        let t3 = sample_track("这是一首名字非常非常非常长长长长长长长长长长的中文歌", vec!["歌手甲"]);
        let truncated = format_status_title(&t3, PlaybackStatus::Playing, 20);
        assert!(truncated.ends_with('…'));
        assert!(truncated.chars().count() < 20);
    }

    #[test]
    fn test_find_active_lyric_line_variants() {
        let lyric = LyricData {
            song_id: 10,
            lines: vec![
                LyricLine {
                    time_secs: 10.0,
                    end_secs: Some(20.0),
                    text: "Hello world".to_string(),
                    translation: Some("你好世界".to_string()),
                    romaji: None,
                    words: vec![],
                },
                LyricLine {
                    time_secs: 20.0,
                    end_secs: None,
                    text: "No translation line".to_string(),
                    translation: None,
                    romaji: None,
                    words: vec![],
                },
            ],
            has_translation: true,
            has_romaji: false,
            has_word_timing: false,
            instrumental: false,
        };

        assert_eq!(find_active_lyric_line(&lyric, 5.0, false), None);
        assert_eq!(find_active_lyric_line(&lyric, f64::NAN, false), None);
        assert_eq!(find_active_lyric_line(&lyric, 9.86, false), Some("Hello world"));
        assert_eq!(find_active_lyric_line(&lyric, 10.0, false), Some("Hello world"));
        assert_eq!(find_active_lyric_line(&lyric, 10.0, true), Some("你好世界"));
        assert_eq!(
            find_active_lyric_line(&lyric, 22.0, true),
            Some("No translation line")
        );

        let inst = LyricData {
            song_id: 11,
            lines: vec![],
            has_translation: false,
            has_romaji: false,
            has_word_timing: false,
            instrumental: true,
        };
        assert_eq!(find_active_lyric_line(&inst, 15.0, false), None);
    }
}
