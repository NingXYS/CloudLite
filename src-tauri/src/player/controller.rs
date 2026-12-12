use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio::sync::{broadcast, Mutex, Semaphore};
use tracing::{info, warn};

use crate::error::AppError;
use crate::models::{
    ActualQualityInfo, NoticePayload, PlayMode, PlaybackStatus, PlayerSnapshot, ProgressPayload,
    QualityLevel, StreamInfo, Track, TrackWaveform,
};
use crate::player::backend::{AudioBackend, AudioBackendEvent};
use crate::player::gst_engine::GStreamerBackend;
use crate::player::queue::PlayQueue;
use crate::player::waveform::{
    detect_fallback_chorus, extract_waveform_from_file_cancellable, WAVEFORM_BARS,
};
use crate::protocol::NcmProtocol;
use crate::storage::cache::{load_waveform_cache, save_waveform_cache};
use crate::storage::settings::{load_settings, update_settings};

#[derive(Debug, Clone)]
pub enum PlayerBroadcastEvent {
    StateChanged(Box<PlayerSnapshot>),
    Progress(ProgressPayload),
    Notice(NoticePayload),
    Spectrum(Vec<f32>),
    Waveform(TrackWaveform),
}

struct PlayerInner {
    queue: PlayQueue,
    status: PlaybackStatus,
    preferred_quality: QualityLevel,
    actual_quality: Option<ActualQualityInfo>,
    volume: u8,
    position_secs: f64,
    duration_secs: f64,
    buffering: bool,
    pending_seek_secs: Option<f64>,
    last_seek_at: Option<Instant>,
    pending_pause_after_load: bool,
    retry_count: u8,
    consecutive_skip_count: usize,
    consecutive_stream_errors: u8,
    error_handled_seq: Option<u64>,
    load_seq: u64,
    spectrum_enabled: bool,
    current_waveform: Option<TrackWaveform>,
    waveform_cancel: Arc<AtomicBool>,
    backend: Option<Arc<dyn AudioBackend>>,
}

pub struct PlayerController {
    protocol: Arc<dyn NcmProtocol>,
    inner: Arc<Mutex<PlayerInner>>,
    backend_init_lock: Arc<Mutex<()>>,
    waveform_sem: Arc<Semaphore>,
    tx: broadcast::Sender<PlayerBroadcastEvent>,
}

impl PlayerController {
    pub fn new(protocol: Arc<dyn NcmProtocol>) -> Arc<Self> {
        let settings = load_settings();
        let (tx, _) = broadcast::channel(256);

        let queue = PlayQueue {
            mode: settings.play_mode,
            ..PlayQueue::default()
        };

        let inner = PlayerInner {
            queue,
            status: PlaybackStatus::Idle,
            preferred_quality: settings.preferred_quality,
            actual_quality: None,
            volume: settings.volume,
            position_secs: 0.0,
            duration_secs: 0.0,
            buffering: false,
            pending_seek_secs: None,
            last_seek_at: None,
            pending_pause_after_load: false,
            retry_count: 0,
            consecutive_skip_count: 0,
            consecutive_stream_errors: 0,
            error_handled_seq: None,
            load_seq: 0,
            spectrum_enabled: false,
            current_waveform: None,
            waveform_cancel: Arc::new(AtomicBool::new(false)),
            backend: None,
        };

        Arc::new(Self {
            protocol,
            inner: Arc::new(Mutex::new(inner)),
            backend_init_lock: Arc::new(Mutex::new(())),
            waveform_sem: Arc::new(Semaphore::new(1)),
            tx,
        })
    }

    pub fn subscribe(&self) -> broadcast::Receiver<PlayerBroadcastEvent> {
        self.tx.subscribe()
    }

    fn ensure_backend(
        self: &Arc<Self>,
    ) -> Pin<Box<dyn Future<Output = Result<(), AppError>> + Send + '_>> {
        Box::pin(async move {
            if self.inner.lock().await.backend.is_some() {
                return Ok(());
            }
            let _init_guard = self.backend_init_lock.lock().await;
            let (volume, spectrum_enabled) = {
                let guard = self.inner.lock().await;
                if guard.backend.is_some() {
                    return Ok(());
                }
                (guard.volume, guard.spectrum_enabled)
            };

            let (gst_backend, evt_rx) = tokio::task::spawn_blocking(move || {
                let (backend, rx) = GStreamerBackend::spawn()?;
                backend.set_volume(volume)?;
                let _ = backend.set_spectrum_enabled(spectrum_enabled);
                Ok::<_, AppError>((backend, rx))
            })
            .await
            .map_err(|e| AppError::Player(format!("初始化音频后端任务失败: {e}")))??;

            let backend: Arc<dyn AudioBackend> = Arc::new(gst_backend);
            let (sync_vol, sync_spec) = {
                let mut guard = self.inner.lock().await;
                guard.backend = Some(Arc::clone(&backend));
                (
                    (guard.volume != volume).then_some(guard.volume),
                    (guard.spectrum_enabled != spectrum_enabled).then_some(guard.spectrum_enabled),
                )
            };
            if sync_vol.is_some() || sync_spec.is_some() {
                let _ = tokio::task::spawn_blocking(move || {
                    if let Some(v) = sync_vol {
                        let _ = backend.set_volume(v);
                    }
                    if let Some(s) = sync_spec {
                        let _ = backend.set_spectrum_enabled(s);
                    }
                })
                .await;
            }

            let controller = Arc::clone(self);
            tokio::spawn(async move {
                controller.run_backend_event_loop(evt_rx).await;
            });
            Ok(())
        })
    }

    async fn run_backend_event_loop(
        self: Arc<Self>,
        mut evt_rx: tokio::sync::mpsc::UnboundedReceiver<AudioBackendEvent>,
    ) {
        let mut last_progress_emit: Option<Instant> = None;
        while let Some(evt) = evt_rx.recv().await {
            match evt {
                AudioBackendEvent::TimePos(seq, pos) => {
                    let mut guard = self.inner.lock().await;
                    if guard.load_seq != seq {
                        continue;
                    }
                    // 刚发起 seek 时，丢弃事件通道中残留的旧位置，避免进度条瞬间回弹
                    if let Some(seek_at) = guard.last_seek_at {
                        if seek_at.elapsed() < Duration::from_millis(600)
                            && (pos - guard.position_secs).abs() > 2.0
                        {
                            continue;
                        }
                        guard.last_seek_at = None;
                    }
                    guard.position_secs = pos;
                    if last_progress_emit
                        .is_none_or(|t| t.elapsed() >= Duration::from_millis(200))
                    {
                        last_progress_emit = Some(Instant::now());
                        let payload = ProgressPayload {
                            position_secs: guard.position_secs,
                            duration_secs: guard.duration_secs,
                            buffering: guard.buffering,
                        };
                        drop(guard);
                        let _ = self.tx.send(PlayerBroadcastEvent::Progress(payload));
                    }
                }
                AudioBackendEvent::Duration(seq, dur) => {
                    let mut guard = self.inner.lock().await;
                    if guard.load_seq == seq {
                        guard.duration_secs = dur;
                    }
                }
                AudioBackendEvent::Paused(seq, paused) => {
                    let mut guard = self.inner.lock().await;
                    if guard.load_seq != seq {
                        continue;
                    }
                    if guard.queue.current().is_some() && guard.status != PlaybackStatus::Loading {
                        let next_status = if paused {
                            PlaybackStatus::Paused
                        } else {
                            PlaybackStatus::Playing
                        };
                        if guard.status != next_status {
                            guard.status = next_status;
                            let snap = Box::new(snapshot_meta_from(&guard));
                            drop(guard);
                            let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                        }
                    }
                }
                AudioBackendEvent::SampleRate(seq, sample_rate) => {
                    let mut guard = self.inner.lock().await;
                    if guard.load_seq != seq {
                        continue;
                    }
                    if let Some(ref mut aq) = guard.actual_quality {
                        if aq.sample_rate_hz != sample_rate {
                            aq.sample_rate_hz = sample_rate;
                            let snap = Box::new(snapshot_meta_from(&guard));
                            drop(guard);
                            let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                        }
                    }
                }
                AudioBackendEvent::Buffering(seq, buf) => {
                    let mut guard = self.inner.lock().await;
                    if guard.load_seq != seq {
                        continue;
                    }
                    guard.buffering = buf;
                    let payload = ProgressPayload {
                        position_secs: guard.position_secs,
                        duration_secs: guard.duration_secs,
                        buffering: buf,
                    };
                    drop(guard);
                    let _ = self.tx.send(PlayerBroadcastEvent::Progress(payload));
                }
                AudioBackendEvent::TrackReady(seq) => {
                    let ready = {
                        let mut guard = self.inner.lock().await;
                        if guard.load_seq != seq {
                            None
                        } else {
                            guard.consecutive_stream_errors = 0;
                            guard.error_handled_seq = None;
                            let seek_to = guard.pending_seek_secs.take();
                            let pause_after = guard.pending_pause_after_load;
                            guard.pending_pause_after_load = false;
                            guard.status = if pause_after {
                                PlaybackStatus::Paused
                            } else {
                                PlaybackStatus::Playing
                            };
                            Some((
                                guard.backend.clone(),
                                seek_to,
                                pause_after,
                                Box::new(snapshot_meta_from(&guard)),
                            ))
                        }
                    };
                    let Some((backend_opt, seek_to, pause_after, snap)) = ready else {
                        continue;
                    };
                    if let Some(backend) = backend_opt {
                        let _ = tokio::task::spawn_blocking(move || {
                            if let Some(pos) = seek_to {
                                let _ = backend.seek_absolute(pos);
                            }
                            if pause_after {
                                let _ = backend.set_pause(true);
                            }
                        })
                        .await;
                    }
                    let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                }
                AudioBackendEvent::EndOfStream(seq) => {
                    let ctrl = Arc::clone(&self);
                    tokio::spawn(async move {
                        let _ = ctrl.play_next_internal_if_seq(false, Some(seq)).await;
                    });
                }
                AudioBackendEvent::StreamError(seq, msg) => {
                    warn!("音频后端流错误 (seq={seq}): {msg}");
                    let should_handle = {
                        let mut guard = self.inner.lock().await;
                        // 忽略旧世代的延迟错误，且同一 load_seq 仅处理第一条 GStreamer 级联错误
                        if guard.load_seq != seq || guard.error_handled_seq == Some(seq) {
                            false
                        } else {
                            guard.error_handled_seq = Some(seq);
                            true
                        }
                    };
                    if should_handle {
                        let ctrl = Arc::clone(&self);
                        tokio::spawn(async move {
                            ctrl.handle_stream_error(seq).await;
                        });
                    }
                }
                AudioBackendEvent::Spectrum(bars) => {
                    let _ = self.tx.send(PlayerBroadcastEvent::Spectrum(bars));
                }
                AudioBackendEvent::DownloadCompleted(seq, temp_path) => {
                    let info_opt = {
                        let guard = self.inner.lock().await;
                        if guard.load_seq != seq {
                            None
                        } else {
                            let song_id = guard.queue.current().map(|t| t.id);
                            let has_peaks = guard
                                .current_waveform
                                .as_ref()
                                .map(|w| Some(w.song_id) == song_id && !w.peaks.is_empty())
                                .unwrap_or(false);
                            if has_peaks {
                                None
                            } else {
                                song_id.map(|id| {
                                    let existing_chorus = guard
                                        .current_waveform
                                        .as_ref()
                                        .filter(|w| w.song_id == id)
                                        .map(|w| w.chorus.clone())
                                        .unwrap_or_default();
                                    (
                                        id,
                                        guard.duration_secs,
                                        existing_chorus,
                                        Arc::clone(&guard.waveform_cancel),
                                    )
                                })
                            }
                        }
                    };

                    if let Some((song_id, duration_secs, existing_chorus, cancel)) = info_opt {
                        let ctrl = Arc::clone(&self);
                        tokio::spawn(async move {
                            let Ok(_permit) = ctrl.waveform_sem.clone().acquire_owned().await else {
                                return;
                            };
                            if cancel.load(Ordering::Relaxed) {
                                return;
                            }
                            let cancel_for_extract = Arc::clone(&cancel);
                            let peaks_res = tokio::task::spawn_blocking(move || {
                                extract_waveform_from_file_cancellable(
                                    &temp_path,
                                    WAVEFORM_BARS,
                                    &cancel_for_extract,
                                )
                            })
                            .await;
                            if cancel.load(Ordering::Relaxed) {
                                return;
                            }
                            let Ok(Ok(peaks)) = peaks_res else {
                                return;
                            };

                            let mut chorus = existing_chorus;
                            if chorus.is_empty() {
                                if let Ok(fetched) = ctrl.protocol.get_song_chorus(song_id).await {
                                    chorus = fetched;
                                }
                            }
                            if chorus.is_empty() {
                                chorus = detect_fallback_chorus(&peaks, duration_secs);
                            }

                            let wf = TrackWaveform {
                                song_id,
                                peaks,
                                chorus,
                            };
                            let wf_for_cache = wf.clone();
                            let _ = tokio::task::spawn_blocking(move || {
                                save_waveform_cache(&wf_for_cache);
                            })
                            .await;

                            let mut guard = ctrl.inner.lock().await;
                            if guard.load_seq == seq
                                && guard.queue.current().map(|t| t.id) == Some(song_id)
                            {
                                guard.current_waveform = Some(wf.clone());
                                drop(guard);
                                let _ = ctrl.tx.send(PlayerBroadcastEvent::Waveform(wf));
                            }
                        });
                    }
                }
            }
        }
    }

    async fn handle_stream_error(self: &Arc<Self>, expected_seq: u64) {
        let (track_opt, pos, can_retry, too_many_errors) = {
            let mut guard = self.inner.lock().await;
            if guard.load_seq != expected_seq {
                return;
            }
            let can = guard.retry_count == 0;
            if can {
                guard.retry_count = 1;
                (guard.queue.current().cloned(), guard.position_secs, true, false)
            } else {
                guard.consecutive_stream_errors = guard.consecutive_stream_errors.saturating_add(1);
                let stop_now = guard.consecutive_stream_errors >= 3;
                if stop_now {
                    guard.status = PlaybackStatus::Error;
                    let snap = Box::new(snapshot_meta_from(&guard));
                    let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                    let _ = self.tx.send(PlayerBroadcastEvent::Notice(NoticePayload {
                        kind: "stream_error".to_string(),
                        message: "连续多首音频流加载失败，请检查网络或代理设置后重试".to_string(),
                    }));
                }
                (guard.queue.current().cloned(), guard.position_secs, false, stop_now)
            }
        };

        if too_many_errors {
            return;
        }

        if can_retry {
            if let Some(track) = track_opt {
                info!("检测到音频流失效或 403，尝试重新取流续播: {}", track.name);
                let _ = self.tx.send(PlayerBroadcastEvent::Notice(NoticePayload {
                    kind: "url_refreshed".to_string(),
                    message: format!("《{}》播放连接已刷新，正在续播", track.name),
                }));
                if self.load_current_track(Some(pos), false, true).await.is_ok() {
                    return;
                }
            }
        }

        let _ = self.play_next_internal_if_seq(false, Some(expected_seq)).await;
    }

    pub async fn get_state(&self) -> PlayerSnapshot {
        let guard = self.inner.lock().await;
        snapshot_with_queue(&guard)
    }

    pub async fn snapshot_meta(&self) -> PlayerSnapshot {
        let guard = self.inner.lock().await;
        snapshot_meta_from(&guard)
    }

    pub async fn get_current_waveform(&self) -> Option<TrackWaveform> {
        let guard = self.inner.lock().await;
        guard.current_waveform.clone()
    }

    pub async fn current_track_id(&self) -> Option<u64> {
        let guard = self.inner.lock().await;
        guard.queue.current().map(|t| t.id)
    }

    pub async fn current_track(&self) -> Option<Track> {
        let guard = self.inner.lock().await;
        guard.queue.current().cloned()
    }

    pub async fn play_mode(&self) -> PlayMode {
        let guard = self.inner.lock().await;
        guard.queue.mode
    }

    pub async fn play_playlist(
        self: &Arc<Self>,
        tracks: Vec<Track>,
        start_index: usize,
    ) -> Result<(), AppError> {
        {
            let mut guard = self.inner.lock().await;
            guard.queue.replace_and_select(tracks, start_index);
            guard.consecutive_skip_count = 0;
            guard.consecutive_stream_errors = 0;
            guard.error_handled_seq = None;
            let snap = Box::new(snapshot_with_queue(&guard));
            let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        }
        self.load_current_track(None, false, false).await
    }

    pub async fn play_track(self: &Arc<Self>, track: Track) -> Result<(), AppError> {
        {
            let mut guard = self.inner.lock().await;
            guard.queue.insert_next_and_select(track);
            guard.consecutive_skip_count = 0;
            guard.consecutive_stream_errors = 0;
            guard.error_handled_seq = None;
            let snap = Box::new(snapshot_with_queue(&guard));
            let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        }
        self.load_current_track(None, false, false).await
    }

    pub async fn enqueue_next(&self, track: Track) -> Result<(), AppError> {
        let mut guard = self.inner.lock().await;
        guard.queue.enqueue_next(track);
        let snap = Box::new(snapshot_with_queue(&guard));
        drop(guard);
        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        Ok(())
    }

    pub async fn enqueue_tail(&self, track: Track) -> Result<(), AppError> {
        let mut guard = self.inner.lock().await;
        guard.queue.enqueue_tail(track);
        let snap = Box::new(snapshot_with_queue(&guard));
        drop(guard);
        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        Ok(())
    }

    pub async fn remove_queue_item(self: &Arc<Self>, index: usize) -> Result<(), AppError> {
        let (removed_current, has_next, backend_to_stop) = {
            let mut guard = self.inner.lock().await;
            let removed_cur = guard.queue.remove_at(index);
            let has_next = guard.queue.current().is_some();
            let mut backend_to_stop = None;
            if !has_next {
                guard.load_seq = guard.load_seq.wrapping_add(1);
                guard.waveform_cancel.store(true, Ordering::Relaxed);
                guard.waveform_cancel = Arc::new(AtomicBool::new(false));
                guard.status = PlaybackStatus::Idle;
                guard.actual_quality = None;
                guard.current_waveform = None;
                guard.position_secs = 0.0;
                guard.duration_secs = 0.0;
                guard.buffering = false;
                guard.pending_seek_secs = None;
                guard.pending_pause_after_load = false;
                guard.last_seek_at = None;
                guard.error_handled_seq = None;
                backend_to_stop = guard.backend.clone();
            }
            let snap = Box::new(snapshot_with_queue(&guard));
            let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
            (removed_cur, has_next, backend_to_stop)
        };

        if let Some(backend) = backend_to_stop {
            let _ = tokio::task::spawn_blocking(move || backend.stop()).await;
        }

        if removed_current && has_next {
            self.load_current_track(None, false, false).await?;
        }
        Ok(())
    }

    pub async fn clear_queue(&self) -> Result<(), AppError> {
        let (backend_to_stop, snap) = {
            let mut guard = self.inner.lock().await;
            guard.load_seq = guard.load_seq.wrapping_add(1);
            guard.waveform_cancel.store(true, Ordering::Relaxed);
            guard.waveform_cancel = Arc::new(AtomicBool::new(false));
            guard.queue.clear();
            guard.status = PlaybackStatus::Idle;
            guard.actual_quality = None;
            guard.current_waveform = None;
            guard.position_secs = 0.0;
            guard.duration_secs = 0.0;
            guard.buffering = false;
            guard.pending_seek_secs = None;
            guard.pending_pause_after_load = false;
            guard.last_seek_at = None;
            guard.error_handled_seq = None;
            (guard.backend.clone(), Box::new(snapshot_with_queue(&guard)))
        };
        if let Some(backend) = backend_to_stop {
            let _ = tokio::task::spawn_blocking(move || backend.stop()).await;
        }
        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        Ok(())
    }

    pub async fn toggle_pause(self: &Arc<Self>) -> Result<(), AppError> {
        let (backend_opt, target_paused, should_reload) = {
            let mut guard = self.inner.lock().await;
            if guard.queue.current().is_none() {
                return Ok(());
            }
            if guard.status == PlaybackStatus::Loading {
                guard.pending_pause_after_load = !guard.pending_pause_after_load;
                return Ok(());
            }
            if guard.backend.is_none()
                || matches!(guard.status, PlaybackStatus::Error | PlaybackStatus::Idle)
            {
                (None, false, true)
            } else {
                let target = guard.status != PlaybackStatus::Paused;
                (guard.backend.clone(), target, false)
            }
        };

        if should_reload {
            return self.load_current_track(None, false, false).await;
        }

        if let Some(backend) = backend_opt {
            tokio::task::spawn_blocking(move || backend.set_pause(target_paused))
                .await
                .map_err(|e| AppError::Player(format!("切换播放/暂停任务失败: {e}")))??;
        }

        let mut guard = self.inner.lock().await;
        guard.status = if target_paused {
            PlaybackStatus::Paused
        } else {
            PlaybackStatus::Playing
        };
        let snap = Box::new(snapshot_meta_from(&guard));
        drop(guard);
        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        Ok(())
    }

    pub async fn next(self: &Arc<Self>) -> Result<(), AppError> {
        self.play_next_internal(true).await
    }

    pub async fn prev(self: &Arc<Self>) -> Result<(), AppError> {
        let has_prev = {
            let mut guard = self.inner.lock().await;
            guard.consecutive_skip_count = 0;
            if let Some(idx) = guard.queue.prev_index() {
                guard.queue.current_index = Some(idx);
                true
            } else {
                false
            }
        };
        if has_prev {
            self.load_current_track(None, false, false).await?;
        }
        Ok(())
    }

    pub async fn seek(&self, position_secs: f64) -> Result<(), AppError> {
        if !position_secs.is_finite() {
            return Ok(());
        }
        let target_pos = position_secs.max(0.0);
        let (backend_opt, payload) = {
            let mut guard = self.inner.lock().await;
            guard.position_secs = target_pos;
            guard.last_seek_at = Some(Instant::now());
            let payload = ProgressPayload {
                position_secs: guard.position_secs,
                duration_secs: guard.duration_secs,
                buffering: guard.buffering,
            };
            (guard.backend.clone(), payload)
        };
        let _ = self.tx.send(PlayerBroadcastEvent::Progress(payload));
        if let Some(backend) = backend_opt {
            tokio::task::spawn_blocking(move || backend.seek_absolute(target_pos))
                .await
                .map_err(|e| AppError::Player(format!("执行进度跳转任务失败: {e}")))??;
        }
        Ok(())
    }

    pub async fn set_volume(&self, volume: u8) -> Result<(), AppError> {
        let vol = volume.min(100);
        let (backend_opt, snap) = {
            let mut guard = self.inner.lock().await;
            if guard.volume == vol {
                return Ok(());
            }
            guard.volume = vol;
            (guard.backend.clone(), Box::new(snapshot_meta_from(&guard)))
        };
        if let Some(backend) = backend_opt {
            let _ = tokio::task::spawn_blocking(move || backend.set_volume(vol)).await;
        }
        tokio::task::spawn_blocking(move || {
            let _ = update_settings(|s| {
                s.volume = vol;
            });
        });
        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        Ok(())
    }

    pub async fn set_play_mode(&self, mode: PlayMode) -> Result<(), AppError> {
        let snap = {
            let mut guard = self.inner.lock().await;
            if guard.queue.mode == mode {
                return Ok(());
            }
            guard.queue.mode = mode;
            Box::new(snapshot_meta_from(&guard))
        };
        tokio::task::spawn_blocking(move || {
            let _ = update_settings(|s| {
                s.play_mode = mode;
            });
        });
        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        Ok(())
    }

    pub async fn set_quality(self: &Arc<Self>, level: QualityLevel) -> Result<(), AppError> {
        let (has_track, pos, was_paused, snap) = {
            let mut guard = self.inner.lock().await;
            guard.preferred_quality = level;
            (
                guard.queue.current().is_some(),
                guard.position_secs,
                guard.status == PlaybackStatus::Paused,
                Box::new(snapshot_meta_from(&guard)),
            )
        };
        tokio::task::spawn_blocking(move || {
            let _ = update_settings(|s| {
                s.preferred_quality = level;
            });
        });
        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));

        if has_track {
            self.load_current_track(Some(pos), was_paused, false).await?;
        }
        Ok(())
    }

    pub async fn set_spectrum_enabled(&self, enabled: bool) -> Result<(), AppError> {
        let backend_opt = {
            let mut guard = self.inner.lock().await;
            if guard.spectrum_enabled == enabled {
                return Ok(());
            }
            guard.spectrum_enabled = enabled;
            guard.backend.clone()
        };
        if let Some(backend) = backend_opt {
            let _ = tokio::task::spawn_blocking(move || backend.set_spectrum_enabled(enabled)).await;
        }
        Ok(())
    }

    async fn play_next_internal(self: &Arc<Self>, manual: bool) -> Result<(), AppError> {
        self.play_next_internal_if_seq(manual, None).await
    }

    async fn play_next_internal_if_seq(
        self: &Arc<Self>,
        manual: bool,
        expected_seq: Option<u64>,
    ) -> Result<(), AppError> {
        let advanced = {
            let mut guard = self.inner.lock().await;
            if let Some(seq) = expected_seq {
                if guard.load_seq != seq {
                    return Ok(());
                }
            }
            if manual {
                guard.consecutive_skip_count = 0;
            }
            if let Some(idx) = guard.queue.next_index(manual) {
                guard.queue.current_index = Some(idx);
                true
            } else {
                false
            }
        };
        if advanced {
            self.load_current_track(None, false, false).await?;
        }
        Ok(())
    }

    async fn resolve_stream_with_fallback(
        &self,
        song_id: u64,
        preferred: QualityLevel,
    ) -> Result<Option<(StreamInfo, bool)>, AppError> {
        let mut first_trial: Option<StreamInfo> = None;
        let mut first_err: Option<AppError> = None;
        let mut any_ok = false;

        match self.protocol.get_song_url(song_id, preferred).await {
            Ok(Some(s)) if !s.url.is_empty() => {
                any_ok = true;
                if !s.is_trial {
                    return Ok(Some((s, false)));
                }
                first_trial = Some(s);
            }
            Ok(_) => {
                any_ok = true;
            }
            Err(e) => {
                if is_network_transport_error(&e) {
                    return Err(e);
                }
                first_err = Some(e);
            }
        }

        for &fb in preferred.fallback_levels() {
            match self.protocol.get_song_url(song_id, fb).await {
                Ok(Some(s)) if !s.url.is_empty() => {
                    any_ok = true;
                    if !s.is_trial {
                        return Ok(Some((s, true)));
                    }
                    if first_trial.is_none() {
                        first_trial = Some(s);
                    }
                }
                Ok(_) => {
                    any_ok = true;
                }
                Err(e) => {
                    if is_network_transport_error(&e) {
                        return Err(e);
                    }
                    if first_err.is_none() {
                        first_err = Some(e);
                    }
                }
            }
        }

        if let Some(trial) = first_trial {
            let fell_back = trial.level != preferred;
            return Ok(Some((trial, fell_back)));
        }
        if !any_ok {
            if let Some(err) = first_err {
                return Err(err);
            }
        }
        Ok(None)
    }

    async fn load_current_track(
        self: &Arc<Self>,
        mut seek_secs: Option<f64>,
        mut pause_after: bool,
        is_retry: bool,
    ) -> Result<(), AppError> {
        self.ensure_backend().await?;

        let seq = {
            let mut guard = self.inner.lock().await;
            guard.load_seq = guard.load_seq.wrapping_add(1);
            guard.waveform_cancel.store(true, Ordering::Relaxed);
            guard.waveform_cancel = Arc::new(AtomicBool::new(false));
            guard.error_handled_seq = None;
            guard.load_seq
        };

        loop {
            let (track, preferred_quality) = {
                let mut guard = self.inner.lock().await;
                if guard.load_seq != seq {
                    return Ok(());
                }
                let track = guard
                    .queue
                    .current()
                    .cloned()
                    .ok_or_else(|| AppError::InvalidInput("当前播放队列为空".to_string()))?;
                guard.status = PlaybackStatus::Loading;
                guard.position_secs = seek_secs.unwrap_or(0.0);
                guard.last_seek_at = None;
                guard.duration_secs = (track.duration_ms as f64) / 1000.0;
                guard.pending_seek_secs = seek_secs;
                guard.pending_pause_after_load = pause_after;
                if !is_retry {
                    guard.retry_count = 0;
                }
                let snap = Box::new(snapshot_meta_from(&guard));
                let preferred = guard.preferred_quality;
                drop(guard);
                let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                (track, preferred)
            };

            // 波形缓存读取放到阻塞线程池，避免阻塞异步运行时或长时间占用 self.inner 锁
            let song_id = track.id;
            let cached_wf = tokio::task::spawn_blocking(move || load_waveform_cache(song_id))
                .await
                .ok()
                .flatten();
            let need_chorus_fetch = {
                let mut guard = self.inner.lock().await;
                if guard.load_seq != seq {
                    return Ok(());
                }
                if let Some(wf) = cached_wf {
                    guard.current_waveform = Some(wf.clone());
                    drop(guard);
                    let _ = self.tx.send(PlayerBroadcastEvent::Waveform(wf));
                    false
                } else {
                    let empty_wf = TrackWaveform {
                        song_id,
                        peaks: Vec::new(),
                        chorus: Vec::new(),
                    };
                    guard.current_waveform = Some(empty_wf.clone());
                    drop(guard);
                    let _ = self.tx.send(PlayerBroadcastEvent::Waveform(empty_wf));
                    true
                }
            };
            if need_chorus_fetch {
                let ctrl = Arc::clone(self);
                tokio::spawn(async move {
                    if let Ok(chorus) = ctrl.protocol.get_song_chorus(song_id).await {
                        if !chorus.is_empty() {
                            let wf_to_save = {
                                let mut guard = ctrl.inner.lock().await;
                                if guard.load_seq == seq
                                    && guard.queue.current().map(|t| t.id) == Some(song_id)
                                {
                                    let peaks = guard
                                        .current_waveform
                                        .as_ref()
                                        .filter(|w| w.song_id == song_id)
                                        .map(|w| w.peaks.clone())
                                        .unwrap_or_default();
                                    let wf = TrackWaveform {
                                        song_id,
                                        peaks,
                                        chorus,
                                    };
                                    guard.current_waveform = Some(wf.clone());
                                    drop(guard);
                                    let _ = ctrl.tx.send(PlayerBroadcastEvent::Waveform(wf.clone()));
                                    (!wf.peaks.is_empty()).then_some(wf)
                                } else {
                                    None
                                }
                            };
                            if let Some(wf) = wf_to_save {
                                let _ = tokio::task::spawn_blocking(move || {
                                    save_waveform_cache(&wf);
                                })
                                .await;
                            }
                        }
                    }
                });
            }

            let resolved = match self
                .resolve_stream_with_fallback(track.id, preferred_quality)
                .await
            {
                Ok(res) => res,
                Err(err) => {
                    let mut guard = self.inner.lock().await;
                    if guard.load_seq == seq {
                        guard.status = PlaybackStatus::Error;
                        let snap = Box::new(snapshot_meta_from(&guard));
                        drop(guard);
                        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                        let _ = self.tx.send(PlayerBroadcastEvent::Notice(NoticePayload {
                            kind: "stream_error".to_string(),
                            message: format!("《{}》加载失败：{}", track.name, err),
                        }));
                    }
                    return Err(err);
                }
            };

            {
                let guard = self.inner.lock().await;
                if guard.load_seq != seq {
                    return Ok(());
                }
            }

            let (stream, fell_back) = match resolved {
                Some((s, fb)) => (s, fb),
                None => {
                    let next_idx = {
                        let mut guard = self.inner.lock().await;
                        if guard.load_seq != seq {
                            return Ok(());
                        }
                        guard.consecutive_skip_count += 1;
                        let can_skip = guard.queue.mode != PlayMode::RepeatOne
                            && guard.consecutive_skip_count < guard.queue.items.len().min(10);
                        let candidate = if can_skip {
                            guard.queue.next_index(false)
                        } else {
                            None
                        };
                        match candidate {
                            Some(idx) if Some(idx) != guard.queue.current_index => {
                                guard.queue.current_index = Some(idx);
                                Some(idx)
                            }
                            _ => {
                                guard.status = PlaybackStatus::Error;
                                None
                            }
                        }
                    };
                    let _ = self.tx.send(PlayerBroadcastEvent::Notice(NoticePayload {
                        kind: "skipped_unavailable".to_string(),
                        message: format!("《{}》暂无版权或无法播放，已自动跳过", track.name),
                    }));
                    if next_idx.is_some() {
                        seek_secs = None;
                        pause_after = false;
                        continue;
                    } else {
                        let guard = self.inner.lock().await;
                        if guard.load_seq == seq {
                            let snap = Box::new(snapshot_meta_from(&guard));
                            drop(guard);
                            let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                        }
                        return Err(AppError::Player(
                            "当前歌曲或连续多首歌曲均无版权，已停止播放".to_string(),
                        ));
                    }
                }
            };

            if fell_back && stream.level != preferred_quality {
                let _ = self.tx.send(PlayerBroadcastEvent::Notice(NoticePayload {
                    kind: "quality_fallback".to_string(),
                    message: format!(
                        "《{}》暂不支持{}，已自动切换为{}",
                        track.name,
                        preferred_quality.display_name(),
                        stream.level.display_name()
                    ),
                }));
            }

            let (backend_opt, pause_now) = {
                let mut guard = self.inner.lock().await;
                if guard.load_seq != seq {
                    return Ok(());
                }
                guard.consecutive_skip_count = 0;
                guard.actual_quality = Some(ActualQualityInfo {
                    level: stream.level,
                    format: stream.format.clone(),
                    bitrate_kbps: stream.bitrate_kbps,
                    sample_rate_hz: None,
                    is_trial: stream.is_trial,
                });
                let pause_now = guard.pending_pause_after_load;
                let backend_opt = guard.backend.clone();
                (backend_opt, pause_now)
            };

            // 切勿在持有 self.inner 互斥锁期间同步调用 GStreamer set_state，否则会阻塞事件循环与播控指令
            if let Some(backend) = backend_opt {
                let url = stream.url.clone();
                let load_res = tokio::task::spawn_blocking(move || {
                    backend.load_url(&url, seq)?;
                    if pause_now {
                        let _ = backend.set_pause(true);
                    }
                    Ok::<(), AppError>(())
                })
                .await
                .map_err(|e| AppError::Player(format!("启动音频播放任务失败: {e}")))
                .and_then(|r| r);

                if let Err(err) = load_res {
                    let mut guard = self.inner.lock().await;
                    if guard.load_seq == seq {
                        guard.status = PlaybackStatus::Error;
                        let err_snap = Box::new(snapshot_meta_from(&guard));
                        drop(guard);
                        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(err_snap));
                        let _ = self.tx.send(PlayerBroadcastEvent::Notice(NoticePayload {
                            kind: "stream_error".to_string(),
                            message: format!("《{}》播放失败：{}", track.name, err),
                        }));
                    }
                    return Err(err);
                }
            }

            // 重新抓取最新快照，避免在 load_url 期间已到达的 TrackReady(Playing) 被旧的 Loading 快照回退覆盖
            let fresh_snap = {
                let guard = self.inner.lock().await;
                if guard.load_seq == seq {
                    Some(Box::new(snapshot_meta_from(&guard)))
                } else {
                    None
                }
            };
            if let Some(snap) = fresh_snap {
                let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
            }
            return Ok(());
        }
    }

    pub async fn shutdown(&self) {
        let backend_opt = {
            let mut guard = self.inner.lock().await;
            guard.load_seq = guard.load_seq.wrapping_add(1);
            guard.waveform_cancel.store(true, Ordering::Relaxed);
            guard.backend.take()
        };
        if let Some(backend) = backend_opt {
            let _ = tokio::task::spawn_blocking(move || backend.shutdown()).await;
        }
    }
}

fn snapshot_meta_from(inner: &PlayerInner) -> PlayerSnapshot {
    PlayerSnapshot {
        status: inner.status,
        current_track: inner.queue.current().cloned(),
        current_index: inner.queue.current_index,
        queue: None,
        preferred_quality: inner.preferred_quality,
        actual_quality: inner.actual_quality.clone(),
        play_mode: inner.queue.mode,
        volume: inner.volume,
        position_secs: inner.position_secs,
        duration_secs: inner.duration_secs,
        buffering: inner.buffering,
    }
}

fn snapshot_with_queue(inner: &PlayerInner) -> PlayerSnapshot {
    let mut snap = snapshot_meta_from(inner);
    snap.queue = Some(inner.queue.items.clone());
    snap
}

fn is_network_transport_error(err: &AppError) -> bool {
    let msg = err.to_string();
    msg.contains("网络请求失败") || msg.contains("读取响应失败")
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use std::collections::HashMap;

    struct MockProtocol {
        responses: HashMap<QualityLevel, Option<StreamInfo>>,
    }

    impl MockProtocol {
        fn stream(level: QualityLevel, is_trial: bool) -> StreamInfo {
            StreamInfo {
                song_id: 1,
                url: format!("https://example.com/{}.flac", level.as_str()),
                level,
                format: "flac".to_string(),
                bitrate_kbps: 1411,
                size_bytes: 1024,
                duration_ms: 200_000,
                is_trial,
                trial_start_ms: None,
                trial_end_ms: None,
            }
        }
    }

    #[async_trait]
    impl NcmProtocol for MockProtocol {
        async fn set_cookies(&self, _cookies: HashMap<String, String>) {}
        async fn clear_cookies(&self) {}
        async fn export_cookies(&self) -> HashMap<String, String> {
            HashMap::new()
        }
        async fn has_session(&self) -> bool {
            false
        }
        async fn create_qr_key(&self) -> Result<crate::models::QrCreateResult, AppError> {
            unreachable!()
        }
        async fn poll_qr_status(
            &self,
            _unikey: &str,
        ) -> Result<(crate::models::QrPollResult, Option<HashMap<String, String>>), AppError> {
            unreachable!()
        }
        async fn get_account(&self) -> Result<Option<crate::models::UserProfile>, AppError> {
            unreachable!()
        }
        async fn get_user_playlists(
            &self,
            _uid: u64,
        ) -> Result<Vec<crate::models::PlaylistSummary>, AppError> {
            unreachable!()
        }
        async fn get_playlist_detail(
            &self,
            _playlist_id: u64,
        ) -> Result<crate::models::PlaylistDetail, AppError> {
            unreachable!()
        }
        async fn get_playlist_preview(
            &self,
            _playlist_id: u64,
            _limit: usize,
        ) -> Result<Vec<Track>, AppError> {
            unreachable!()
        }
        async fn search_tracks(
            &self,
            _keyword: &str,
            _limit: u32,
            _offset: u32,
        ) -> Result<crate::models::SearchResult, AppError> {
            unreachable!()
        }
        async fn search_artists(
            &self,
            _keyword: &str,
            _limit: u32,
            _offset: u32,
        ) -> Result<crate::models::SearchArtistsResult, AppError> {
            unreachable!()
        }
        async fn search_albums(
            &self,
            _keyword: &str,
            _limit: u32,
            _offset: u32,
        ) -> Result<crate::models::SearchAlbumsResult, AppError> {
            unreachable!()
        }
        async fn search_playlists(
            &self,
            _keyword: &str,
            _limit: u32,
            _offset: u32,
        ) -> Result<crate::models::SearchPlaylistsResult, AppError> {
            unreachable!()
        }
        async fn get_artist_detail(
            &self,
            _artist_id: u64,
        ) -> Result<crate::models::ArtistDetail, AppError> {
            unreachable!()
        }
        async fn get_artist_albums(
            &self,
            _artist_id: u64,
            _limit: u32,
            _offset: u32,
        ) -> Result<crate::models::ArtistAlbumsPage, AppError> {
            unreachable!()
        }
        async fn get_album_detail(
            &self,
            _album_id: u64,
        ) -> Result<crate::models::AlbumDetail, AppError> {
            unreachable!()
        }
        async fn subscribe_playlist(
            &self,
            _playlist_id: u64,
            _subscribe: bool,
        ) -> Result<(), AppError> {
            unreachable!()
        }
        async fn get_song_url(
            &self,
            _song_id: u64,
            level: QualityLevel,
        ) -> Result<Option<StreamInfo>, AppError> {
            Ok(self.responses.get(&level).cloned().flatten())
        }
        async fn get_daily_recommend(
            &self,
        ) -> Result<crate::models::DailyRecommendResult, AppError> {
            unreachable!()
        }
        async fn get_recent_songs(
            &self,
            _limit: u32,
        ) -> Result<Vec<crate::models::RecentPlayItem>, AppError> {
            Ok(Vec::new())
        }
        async fn report_song_start(&self, _song_id: u64, _source_id: u64) -> Result<(), AppError> {
            Ok(())
        }
        async fn report_song_play(
            &self,
            _song_id: u64,
            _source_id: u64,
            _played_secs: u64,
            _completed: bool,
        ) -> Result<(), AppError> {
            Ok(())
        }
        async fn get_song_lyric(&self, _song_id: u64) -> Result<crate::models::LyricData, AppError> {
            unreachable!()
        }
        async fn get_song_chorus(
            &self,
            _song_id: u64,
        ) -> Result<Vec<crate::models::ChorusSegment>, AppError> {
            Ok(Vec::new())
        }
        async fn get_liked_song_ids(&self, _uid: u64) -> Result<Vec<u64>, AppError> {
            unreachable!()
        }
        async fn set_song_like(&self, _song_id: u64, _like: bool) -> Result<(), AppError> {
            unreachable!()
        }
        async fn manipulate_playlist_tracks(
            &self,
            _playlist_id: u64,
            _track_ids: &[u64],
            _add: bool,
        ) -> Result<(), AppError> {
            unreachable!()
        }
        async fn update_playlist_track_order(
            &self,
            _playlist_id: u64,
            _track_ids: &[u64],
        ) -> Result<(), AppError> {
            unreachable!()
        }
        async fn create_playlist(
            &self,
            _name: &str,
            _privacy: bool,
        ) -> Result<crate::models::PlaylistSummary, AppError> {
            unreachable!()
        }
        async fn rename_playlist(&self, _playlist_id: u64, _name: &str) -> Result<(), AppError> {
            unreachable!()
        }
        async fn delete_playlist(&self, _playlist_id: u64) -> Result<(), AppError> {
            unreachable!()
        }
        async fn get_song_comments(
            &self,
            _song_id: u64,
            _limit: u32,
            _offset: u32,
            _before_time: i64,
        ) -> Result<crate::models::CommentsPage, AppError> {
            unreachable!()
        }
        async fn post_song_comment(
            &self,
            _song_id: u64,
            _content: &str,
        ) -> Result<Option<crate::models::SongComment>, AppError> {
            unreachable!()
        }
        async fn reply_song_comment(
            &self,
            _song_id: u64,
            _comment_id: u64,
            _content: &str,
        ) -> Result<Option<crate::models::SongComment>, AppError> {
            unreachable!()
        }
        async fn delete_song_comment(
            &self,
            _song_id: u64,
            _comment_id: u64,
        ) -> Result<(), AppError> {
            unreachable!()
        }
        async fn like_song_comment(
            &self,
            _song_id: u64,
            _comment_id: u64,
            _like: bool,
        ) -> Result<(), AppError> {
            unreachable!()
        }
    }

    #[tokio::test]
    async fn test_resolve_stream_direct_and_fallback() {
        let mut map = HashMap::new();
        map.insert(QualityLevel::Jymaster, Some(MockProtocol::stream(QualityLevel::Jymaster, false)));
        let ctrl = PlayerController::new(Arc::new(MockProtocol { responses: map }));
        let (stream, fell_back) = ctrl
            .resolve_stream_with_fallback(1, QualityLevel::Jymaster)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(stream.level, QualityLevel::Jymaster);
        assert!(!fell_back);

        let mut map2 = HashMap::new();
        map2.insert(QualityLevel::Sky, None);
        map2.insert(QualityLevel::Hires, None);
        map2.insert(QualityLevel::Lossless, Some(MockProtocol::stream(QualityLevel::Lossless, false)));
        let ctrl2 = PlayerController::new(Arc::new(MockProtocol { responses: map2 }));
        let (stream2, fell_back2) = ctrl2
            .resolve_stream_with_fallback(1, QualityLevel::Sky)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(stream2.level, QualityLevel::Lossless);
        assert!(fell_back2);
    }

    #[tokio::test]
    async fn test_resolve_stream_prefers_full_over_trial_and_none() {
        let mut map = HashMap::new();
        map.insert(QualityLevel::Jymaster, Some(MockProtocol::stream(QualityLevel::Jymaster, true)));
        map.insert(QualityLevel::Lossless, Some(MockProtocol::stream(QualityLevel::Lossless, false)));
        let ctrl = PlayerController::new(Arc::new(MockProtocol { responses: map }));
        let (stream, fell_back) = ctrl
            .resolve_stream_with_fallback(1, QualityLevel::Jymaster)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(stream.level, QualityLevel::Lossless);
        assert!(!stream.is_trial);
        assert!(fell_back);

        let ctrl_empty = PlayerController::new(Arc::new(MockProtocol {
            responses: HashMap::new(),
        }));
        let res = ctrl_empty
            .resolve_stream_with_fallback(1, QualityLevel::Jymaster)
            .await
            .unwrap();
        assert!(res.is_none());
    }

    struct DummyBackend;
    impl AudioBackend for DummyBackend {
        fn load_url(&self, _url: &str, _seq: u64) -> Result<(), AppError> {
            Ok(())
        }
        fn set_pause(&self, _paused: bool) -> Result<(), AppError> {
            Ok(())
        }
        fn seek_absolute(&self, _position_secs: f64) -> Result<(), AppError> {
            Ok(())
        }
        fn set_volume(&self, _volume: u8) -> Result<(), AppError> {
            Ok(())
        }
        fn set_spectrum_enabled(&self, _enabled: bool) -> Result<(), AppError> {
            Ok(())
        }
        fn stop(&self) -> Result<(), AppError> {
            Ok(())
        }
        fn shutdown(&self) {}
    }

    fn mock_track(id: u64) -> Track {
        Track {
            id,
            name: format!("Track {id}"),
            artists: vec!["Artist".to_string()],
            artist_ids: vec![],
            album: "Album".to_string(),
            album_id: None,
            cover_url: String::new(),
            duration_ms: 180_000,
            fee: 0,
            available: true,
            max_quality: None,
        }
    }

    #[tokio::test]
    async fn test_repeat_one_stops_on_unavailable_track_without_looping() {
        let ctrl = PlayerController::new(Arc::new(MockProtocol {
            responses: HashMap::new(),
        }));
        {
            let mut guard = ctrl.inner.lock().await;
            guard.backend = Some(Arc::new(DummyBackend));
            guard.queue.mode = PlayMode::RepeatOne;
            guard.queue.replace_and_select(vec![mock_track(1), mock_track(2)], 0);
        }

        let res = ctrl.load_current_track(None, false, false).await;
        assert!(res.is_err());
        let guard = ctrl.inner.lock().await;
        assert_eq!(guard.status, PlaybackStatus::Error);
        assert_eq!(guard.consecutive_skip_count, 1);
    }

    #[tokio::test]
    async fn test_stale_generation_events_are_ignored() {
        let ctrl = PlayerController::new(Arc::new(MockProtocol {
            responses: HashMap::new(),
        }));
        {
            let mut guard = ctrl.inner.lock().await;
            guard.backend = Some(Arc::new(DummyBackend));
            guard.queue.replace_and_select(vec![mock_track(1)], 0);
            guard.load_seq = 5;
            guard.status = PlaybackStatus::Playing;
            guard.position_secs = 42.0;
            guard.duration_secs = 180.0;
        }

        let (evt_tx, evt_rx) = tokio::sync::mpsc::unbounded_channel();
        let loop_handle = tokio::spawn(Arc::clone(&ctrl).run_backend_event_loop(evt_rx));

        // 发送旧世代 seq=4 的事件，均应被丢弃
        evt_tx.send(AudioBackendEvent::TimePos(4, 1.5)).unwrap();
        evt_tx.send(AudioBackendEvent::Duration(4, 99.0)).unwrap();
        evt_tx.send(AudioBackendEvent::Paused(4, true)).unwrap();
        evt_tx.send(AudioBackendEvent::Buffering(4, true)).unwrap();
        evt_tx
            .send(AudioBackendEvent::StreamError(4, "stale error".to_string()))
            .unwrap();

        // 发送当前世代 seq=5 的事件，应正常生效
        evt_tx.send(AudioBackendEvent::TimePos(5, 55.0)).unwrap();
        evt_tx.send(AudioBackendEvent::Duration(5, 200.0)).unwrap();
        drop(evt_tx);
        loop_handle.await.unwrap();

        let guard = ctrl.inner.lock().await;
        assert!((guard.position_secs - 55.0).abs() < 1e-6);
        assert!((guard.duration_secs - 200.0).abs() < 1e-6);
        assert_eq!(guard.status, PlaybackStatus::Playing);
        assert!(!guard.buffering);
        assert_eq!(guard.error_handled_seq, None);
    }
}
