use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::{Duration, Instant};

use tokio::sync::{broadcast, Mutex};
use tracing::{info, warn};

use crate::error::AppError;
use crate::models::{
    ActualQualityInfo, NoticePayload, PlayMode, PlaybackStatus, PlayerSnapshot, ProgressPayload,
    QualityLevel, Track,
};
use crate::player::mpv_ipc::{MpvEvent, MpvIpc};
use crate::player::queue::PlayQueue;
use crate::protocol::NcmProtocol;
use crate::storage::settings::{load_settings, save_settings, AppSettings};

#[derive(Debug, Clone)]
pub enum PlayerBroadcastEvent {
    StateChanged(PlayerSnapshot),
    Progress(ProgressPayload),
    Notice(NoticePayload),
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
    pending_pause_after_load: bool,
    retry_count: u8,
    consecutive_skip_count: usize,
    mpv: Option<MpvIpc>,
}

pub struct PlayerController {
    protocol: Arc<dyn NcmProtocol>,
    inner: Arc<Mutex<PlayerInner>>,
    tx: broadcast::Sender<PlayerBroadcastEvent>,
}

impl PlayerController {
    pub fn new(protocol: Arc<dyn NcmProtocol>) -> Arc<Self> {
        let settings = load_settings();
        let (tx, _) = broadcast::channel(128);

        let mut queue = PlayQueue::default();
        queue.mode = settings.play_mode;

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
            pending_pause_after_load: false,
            retry_count: 0,
            consecutive_skip_count: 0,
            mpv: None,
        };

        Arc::new(Self {
            protocol,
            inner: Arc::new(Mutex::new(inner)),
            tx,
        })
    }

    pub fn subscribe(&self) -> broadcast::Receiver<PlayerBroadcastEvent> {
        self.tx.subscribe()
    }

    fn ensure_mpv(
        self: &Arc<Self>,
    ) -> Pin<Box<dyn Future<Output = Result<(), AppError>> + Send + '_>> {
        Box::pin(async move {
            let mut guard = self.inner.lock().await;
            if guard.mpv.is_some() {
                return Ok(());
            }
            let (ipc, evt_rx) = MpvIpc::spawn().await?;
            ipc.set_volume(guard.volume)?;
            guard.mpv = Some(ipc);
            drop(guard);

            let controller = Arc::clone(self);
            tokio::spawn(async move {
                controller.run_mpv_event_loop(evt_rx).await;
            });
            Ok(())
        })
    }

    async fn run_mpv_event_loop(
        self: Arc<Self>,
        mut evt_rx: tokio::sync::mpsc::UnboundedReceiver<MpvEvent>,
    ) {
        let mut last_progress_emit = Instant::now() - Duration::from_secs(1);
        while let Some(evt) = evt_rx.recv().await {
            match evt {
                MpvEvent::TimePos(pos) => {
                    let mut guard = self.inner.lock().await;
                    guard.position_secs = pos;
                    if last_progress_emit.elapsed() >= Duration::from_millis(250) {
                        last_progress_emit = Instant::now();
                        let payload = ProgressPayload {
                            position_secs: guard.position_secs,
                            duration_secs: guard.duration_secs,
                            buffering: guard.buffering,
                        };
                        let _ = self.tx.send(PlayerBroadcastEvent::Progress(payload));
                    }
                }
                MpvEvent::Duration(dur) => {
                    let mut guard = self.inner.lock().await;
                    guard.duration_secs = dur;
                }
                MpvEvent::Pause(paused) => {
                    let mut guard = self.inner.lock().await;
                    if guard.queue.current().is_some() && guard.status != PlaybackStatus::Loading {
                        guard.status = if paused {
                            PlaybackStatus::Paused
                        } else {
                            PlaybackStatus::Playing
                        };
                        let snap = snapshot_from(&guard);
                        drop(guard);
                        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                    }
                }
                MpvEvent::AudioParams { sample_rate } => {
                    let mut guard = self.inner.lock().await;
                    if let Some(ref mut aq) = guard.actual_quality {
                        if aq.sample_rate_hz != sample_rate {
                            aq.sample_rate_hz = sample_rate;
                            let snap = snapshot_from(&guard);
                            drop(guard);
                            let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                        }
                    }
                }
                MpvEvent::Buffering(buf) => {
                    let mut guard = self.inner.lock().await;
                    guard.buffering = buf;
                    let payload = ProgressPayload {
                        position_secs: guard.position_secs,
                        duration_secs: guard.duration_secs,
                        buffering: buf,
                    };
                    let _ = self.tx.send(PlayerBroadcastEvent::Progress(payload));
                }
                MpvEvent::FileLoaded => {
                    let mut guard = self.inner.lock().await;
                    let seek_to = guard.pending_seek_secs.take();
                    let pause_after = guard.pending_pause_after_load;
                    guard.pending_pause_after_load = false;
                    guard.status = if pause_after {
                        PlaybackStatus::Paused
                    } else {
                        PlaybackStatus::Playing
                    };
                    if let Some(ref mpv) = guard.mpv {
                        if let Some(pos) = seek_to {
                            let _ = mpv.seek_absolute(pos);
                        }
                        if pause_after {
                            let _ = mpv.set_pause(true);
                        }
                    }
                    let snap = snapshot_from(&guard);
                    drop(guard);
                    let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                }
                MpvEvent::EndFile { reason } => {
                    if reason == "eof" {
                        let _ = self.play_next_internal(false).await;
                    } else if reason == "error" {
                        self.handle_stream_error().await;
                    }
                }
                MpvEvent::ProcessExited => {
                    warn!("mpv 进程已退出");
                    let mut guard = self.inner.lock().await;
                    guard.mpv = None;
                    if guard.status == PlaybackStatus::Playing {
                        guard.status = PlaybackStatus::Paused;
                        let snap = snapshot_from(&guard);
                        drop(guard);
                        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                    }
                    break;
                }
            }
        }
    }

    async fn handle_stream_error(self: &Arc<Self>) {
        let (track_opt, pos, can_retry) = {
            let mut guard = self.inner.lock().await;
            let can = guard.retry_count == 0;
            if can {
                guard.retry_count = 1;
            }
            (guard.queue.current().cloned(), guard.position_secs, can)
        };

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

        let _ = self.play_next_internal(false).await;
    }

    pub async fn get_state(&self) -> PlayerSnapshot {
        let guard = self.inner.lock().await;
        snapshot_from(&guard)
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
        }
        self.load_current_track(None, false, false).await
    }

    pub async fn play_track(self: &Arc<Self>, track: Track) -> Result<(), AppError> {
        {
            let mut guard = self.inner.lock().await;
            guard.queue.insert_next_and_select(track);
            guard.consecutive_skip_count = 0;
        }
        self.load_current_track(None, false, false).await
    }

    pub async fn enqueue_next(&self, track: Track) -> Result<(), AppError> {
        let mut guard = self.inner.lock().await;
        guard.queue.enqueue_next(track);
        let snap = snapshot_from(&guard);
        drop(guard);
        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        Ok(())
    }

    pub async fn enqueue_tail(&self, track: Track) -> Result<(), AppError> {
        let mut guard = self.inner.lock().await;
        guard.queue.enqueue_tail(track);
        let snap = snapshot_from(&guard);
        drop(guard);
        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        Ok(())
    }

    pub async fn remove_queue_item(self: &Arc<Self>, index: usize) -> Result<(), AppError> {
        let (removed_current, has_next) = {
            let mut guard = self.inner.lock().await;
            let removed_cur = guard.queue.remove_at(index);
            let has_next = guard.queue.current().is_some();
            if !has_next {
                guard.status = PlaybackStatus::Idle;
                guard.actual_quality = None;
                guard.position_secs = 0.0;
                guard.duration_secs = 0.0;
                if let Some(ref mpv) = guard.mpv {
                    let _ = mpv.stop();
                }
            }
            let snap = snapshot_from(&guard);
            let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
            (removed_cur, has_next)
        };

        if removed_current && has_next {
            self.load_current_track(None, false, false).await?;
        }
        Ok(())
    }

    pub async fn clear_queue(&self) -> Result<(), AppError> {
        let mut guard = self.inner.lock().await;
        guard.queue.clear();
        guard.status = PlaybackStatus::Idle;
        guard.actual_quality = None;
        guard.position_secs = 0.0;
        guard.duration_secs = 0.0;
        if let Some(ref mpv) = guard.mpv {
            let _ = mpv.stop();
        }
        let snap = snapshot_from(&guard);
        drop(guard);
        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        Ok(())
    }

    pub async fn toggle_pause(self: &Arc<Self>) -> Result<(), AppError> {
        let (is_paused, has_track, has_mpv) = {
            let guard = self.inner.lock().await;
            (
                guard.status == PlaybackStatus::Paused,
                guard.queue.current().is_some(),
                guard.mpv.is_some(),
            )
        };
        if !has_track {
            return Ok(());
        }
        if !has_mpv {
            return self.load_current_track(None, false, false).await;
        }
        let guard = self.inner.lock().await;
        if let Some(ref mpv) = guard.mpv {
            mpv.set_pause(!is_paused)?;
        }
        Ok(())
    }

    pub async fn next(self: &Arc<Self>) -> Result<(), AppError> {
        self.play_next_internal(true).await
    }

    pub async fn prev(self: &Arc<Self>) -> Result<(), AppError> {
        let prev_idx = {
            let mut guard = self.inner.lock().await;
            guard.consecutive_skip_count = 0;
            guard.queue.prev_index()
        };
        if let Some(idx) = prev_idx {
            {
                let mut guard = self.inner.lock().await;
                guard.queue.current_index = Some(idx);
            }
            self.load_current_track(None, false, false).await?;
        }
        Ok(())
    }

    pub async fn seek(&self, position_secs: f64) -> Result<(), AppError> {
        let mut guard = self.inner.lock().await;
        guard.position_secs = position_secs.max(0.0);
        if let Some(ref mpv) = guard.mpv {
            mpv.seek_absolute(guard.position_secs)?;
        }
        let payload = ProgressPayload {
            position_secs: guard.position_secs,
            duration_secs: guard.duration_secs,
            buffering: guard.buffering,
        };
        drop(guard);
        let _ = self.tx.send(PlayerBroadcastEvent::Progress(payload));
        Ok(())
    }

    pub async fn set_volume(&self, volume: u8) -> Result<(), AppError> {
        let vol = volume.min(100);
        let mut guard = self.inner.lock().await;
        guard.volume = vol;
        if let Some(ref mpv) = guard.mpv {
            let _ = mpv.set_volume(vol);
        }
        let settings = AppSettings {
            preferred_quality: guard.preferred_quality,
            volume: guard.volume,
            play_mode: guard.queue.mode,
        };
        let snap = snapshot_from(&guard);
        drop(guard);
        let _ = save_settings(&settings);
        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        Ok(())
    }

    pub async fn set_play_mode(&self, mode: PlayMode) -> Result<(), AppError> {
        let mut guard = self.inner.lock().await;
        guard.queue.mode = mode;
        let settings = AppSettings {
            preferred_quality: guard.preferred_quality,
            volume: guard.volume,
            play_mode: guard.queue.mode,
        };
        let snap = snapshot_from(&guard);
        drop(guard);
        let _ = save_settings(&settings);
        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
        Ok(())
    }

    pub async fn set_quality(self: &Arc<Self>, level: QualityLevel) -> Result<(), AppError> {
        let (has_track, pos, was_paused) = {
            let mut guard = self.inner.lock().await;
            guard.preferred_quality = level;
            let settings = AppSettings {
                preferred_quality: guard.preferred_quality,
                volume: guard.volume,
                play_mode: guard.queue.mode,
            };
            let _ = save_settings(&settings);
            let snap = snapshot_from(&guard);
            let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
            (
                guard.queue.current().is_some(),
                guard.position_secs,
                guard.status == PlaybackStatus::Paused,
            )
        };

        if has_track {
            self.load_current_track(Some(pos), was_paused, false).await?;
        }
        Ok(())
    }

    async fn play_next_internal(self: &Arc<Self>, manual: bool) -> Result<(), AppError> {
        let next_idx = {
            let mut guard = self.inner.lock().await;
            if manual {
                guard.consecutive_skip_count = 0;
            }
            guard.queue.next_index(manual)
        };
        if let Some(idx) = next_idx {
            {
                let mut guard = self.inner.lock().await;
                guard.queue.current_index = Some(idx);
            }
            self.load_current_track(None, false, false).await?;
        }
        Ok(())
    }

    async fn load_current_track(
        self: &Arc<Self>,
        mut seek_secs: Option<f64>,
        mut pause_after: bool,
        is_retry: bool,
    ) -> Result<(), AppError> {
        self.ensure_mpv().await?;

        loop {
            let (track, preferred_quality) = {
                let mut guard = self.inner.lock().await;
                let track = guard
                    .queue
                    .current()
                    .cloned()
                    .ok_or_else(|| AppError::InvalidInput("当前播放队列为空".to_string()))?;
                guard.status = PlaybackStatus::Loading;
                guard.position_secs = seek_secs.unwrap_or(0.0);
                guard.duration_secs = (track.duration_ms as f64) / 1000.0;
                guard.pending_seek_secs = seek_secs;
                guard.pending_pause_after_load = pause_after;
                if !is_retry {
                    guard.retry_count = 0;
                }
                let snap = snapshot_from(&guard);
                let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                (track, guard.preferred_quality)
            };

            let stream = self
                .protocol
                .get_song_url(track.id, preferred_quality)
                .await?;

            let stream = match stream {
                Some(s) if !s.url.is_empty() => s,
                _ => {
                    let next_idx = {
                        let mut guard = self.inner.lock().await;
                        guard.consecutive_skip_count += 1;
                        let can_skip =
                            guard.consecutive_skip_count < guard.queue.items.len().min(10);
                        if can_skip {
                            guard.queue.next_index(false)
                        } else {
                            None
                        }
                    };
                    let _ = self.tx.send(PlayerBroadcastEvent::Notice(NoticePayload {
                        kind: "skipped_unavailable".to_string(),
                        message: format!("《{}》暂无版权或无法播放，已自动跳过", track.name),
                    }));
                    if let Some(idx) = next_idx {
                        let mut guard = self.inner.lock().await;
                        guard.queue.current_index = Some(idx);
                        seek_secs = None;
                        pause_after = false;
                        continue;
                    } else {
                        let mut guard = self.inner.lock().await;
                        guard.status = PlaybackStatus::Error;
                        let snap = snapshot_from(&guard);
                        drop(guard);
                        let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
                        return Err(AppError::Player(
                            "连续多首歌曲均无版权，已停止播放".to_string(),
                        ));
                    }
                }
            };

            let mut guard = self.inner.lock().await;
            guard.consecutive_skip_count = 0;
            guard.actual_quality = Some(ActualQualityInfo {
                level: stream.level,
                format: stream.format.clone(),
                bitrate_kbps: stream.bitrate_kbps,
                sample_rate_hz: None,
                is_trial: stream.is_trial,
            });
            if let Some(ref mpv) = guard.mpv {
                mpv.load_url(&stream.url)?;
            }
            let snap = snapshot_from(&guard);
            drop(guard);
            let _ = self.tx.send(PlayerBroadcastEvent::StateChanged(snap));
            return Ok(());
        }
    }

    pub async fn shutdown(&self) {
        let mpv_opt = self.inner.lock().await.mpv.take();
        if let Some(mpv) = mpv_opt {
            mpv.shutdown().await;
        }
    }
}

fn snapshot_from(inner: &PlayerInner) -> PlayerSnapshot {
    PlayerSnapshot {
        status: inner.status,
        current_track: inner.queue.current().cloned(),
        current_index: inner.queue.current_index,
        queue: inner.queue.items.clone(),
        preferred_quality: inner.preferred_quality,
        actual_quality: inner.actual_quality.clone(),
        play_mode: inner.queue.mode,
        volume: inner.volume,
        position_secs: inner.position_secs,
        duration_secs: inner.duration_secs,
        buffering: inner.buffering,
    }
}
