use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use gstreamer as gst;
use gstreamer::prelude::*;
use gstreamer_audio as gst_audio;
use tokio::sync::mpsc;
use tracing::{debug, info, warn};

use crate::error::AppError;
use crate::player::backend::{AudioBackend, AudioBackendEvent};

const RAW_SPECTRUM_BANDS: u32 = 256;
const OUTPUT_SPECTRUM_BARS: usize = 48;
const SPECTRUM_THRESHOLD_DB: i32 = -72;
const SPECTRUM_INTERVAL_NS: u64 = 33_000_000; // ~30 fps

static GST_INIT: OnceLock<Result<(), String>> = OnceLock::new();

fn ensure_gst_init() -> Result<(), AppError> {
    let res = GST_INIT.get_or_init(|| gst::init().map_err(|e| e.to_string()));
    match res {
        Ok(()) => Ok(()),
        Err(msg) => Err(AppError::Player(format!("初始化 GStreamer 失败: {msg}"))),
    }
}

pub struct GStreamerBackend {
    playbin: gst::Element,
    spectrum: Option<gst::Element>,
    user_paused: Arc<AtomicBool>,
    buffering_active: Arc<AtomicBool>,
    seeking: Arc<AtomicBool>,
    seek_started_at: Arc<std::sync::Mutex<Option<Instant>>>,
    track_ready_emitted: Arc<AtomicBool>,
    spectrum_enabled: Arc<AtomicBool>,
    shutdown_flag: Arc<AtomicBool>,
    bus_thread: std::sync::Mutex<Option<JoinHandle<()>>>,
}

impl GStreamerBackend {
    pub fn spawn() -> Result<(Self, mpsc::UnboundedReceiver<AudioBackendEvent>), AppError> {
        ensure_gst_init()?;

        let playbin = gst::ElementFactory::make("playbin3")
            .build()
            .or_else(|_| gst::ElementFactory::make("playbin").build())
            .map_err(|e| {
                AppError::Player(format!(
                    "创建 GStreamer playbin 失败，请确认已安装 gstreamer1.0-plugins-base: {e}"
                ))
            })?;

        // 仅启用音频 + 软音量 + 渐进式下载缓存(downloadbuffer) + 缓冲控制：
        // - 跳过内嵌封面(video)/字幕(text)解码，加快起播与 seek 响应
        // - 开启 download 后整首曲目边播边写入本地临时缓存（切歌自动销毁），已缓存区间 seek 毫秒级瞬时完成
        // - 适度收紧未缓存区间的起播缓冲阈值（0.6s / 512KB），明显缩短拖到未缓存处的加载耗时
        playbin.set_property_from_str("flags", "audio+soft-volume+download+buffering");
        if playbin.find_property("buffer-duration").is_some() {
            playbin.set_property("buffer-duration", 600_000_000_i64);
        }
        if playbin.find_property("buffer-size").is_some() {
            playbin.set_property("buffer-size", 524_288_i32);
        }

        // 禁用视频输出，防止内嵌封面或视频轨弹出独立窗口
        if let Ok(fakesink) = gst::ElementFactory::make("fakesink").build() {
            playbin.set_property("video-sink", &fakesink);
        }

        let (evt_tx, evt_rx) = mpsc::unbounded_channel::<AudioBackendEvent>();

        // 构建音频输出链：audioconvert ! spectrum ! autoaudiosink
        let (audio_bin, spectrum_opt) = build_audio_sink_bin(evt_tx.clone())?;
        playbin.set_property("audio-sink", &audio_bin);

        // 为网易云 HTTP/HTTPS 音频流自动注入 Referer 并优化读取块大小
        playbin.connect("source-setup", false, |values| {
            if let Some(src_val) = values.get(1) {
                if let Ok(src) = src_val.get::<gst::Element>() {
                    if src.find_property("extra-headers").is_some() {
                        let headers = gst::Structure::builder("headers")
                            .field("Referer", "https://music.163.com/")
                            .build();
                        src.set_property("extra-headers", &headers);
                    }
                    if src.find_property("user-agent").is_some() {
                        src.set_property(
                            "user-agent",
                            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 CloudLite/0.1",
                        );
                    }
                    if src.find_property("iradio-mode").is_some() {
                        src.set_property("iradio-mode", false);
                    }
                    if src.find_property("blocksize").is_some() {
                        src.set_property("blocksize", 65_536_u32);
                    }
                    if src.find_property("keep-alive").is_some() {
                        src.set_property("keep-alive", true);
                    }
                    if src.find_property("retries").is_some() {
                        src.set_property("retries", 3_i32);
                    }
                }
            }
            None
        });

        let user_paused = Arc::new(AtomicBool::new(false));
        let buffering_active = Arc::new(AtomicBool::new(false));
        let seeking = Arc::new(AtomicBool::new(false));
        let seek_started_at = Arc::new(std::sync::Mutex::new(None));
        let track_ready_emitted = Arc::new(AtomicBool::new(false));
        let spectrum_enabled = Arc::new(AtomicBool::new(false));
        let shutdown_flag = Arc::new(AtomicBool::new(false));

        let bus = playbin
            .bus()
            .ok_or_else(|| AppError::Player("无法获取 GStreamer 消息总线".to_string()))?;

        let playbin_for_thread = playbin.clone();
        let user_paused_t = Arc::clone(&user_paused);
        let buffering_t = Arc::clone(&buffering_active);
        let seeking_t = Arc::clone(&seeking);
        let seek_started_t = Arc::clone(&seek_started_at);
        let ready_t = Arc::clone(&track_ready_emitted);
        let spectrum_en_t = Arc::clone(&spectrum_enabled);
        let shutdown_t = Arc::clone(&shutdown_flag);

        let handle = std::thread::Builder::new()
            .name("cloudlite-gst-bus".to_string())
            .spawn(move || {
                run_bus_loop(
                    playbin_for_thread,
                    bus,
                    evt_tx,
                    user_paused_t,
                    buffering_t,
                    seeking_t,
                    seek_started_t,
                    ready_t,
                    spectrum_en_t,
                    shutdown_t,
                );
            })
            .map_err(|e| AppError::Player(format!("启动 GStreamer 事件线程失败: {e}")))?;

        info!("GStreamer 音频引擎已启动");

        Ok((
            Self {
                playbin,
                spectrum: spectrum_opt,
                user_paused,
                buffering_active,
                seeking,
                seek_started_at,
                track_ready_emitted,
                spectrum_enabled,
                shutdown_flag,
                bus_thread: std::sync::Mutex::new(Some(handle)),
            },
            evt_rx,
        ))
    }
}

fn build_audio_sink_bin(
    evt_tx: mpsc::UnboundedSender<AudioBackendEvent>,
) -> Result<(gst::Bin, Option<gst::Element>), AppError> {
    let bin = gst::Bin::with_name("cloudlite-audio-bin");
    let convert = gst::ElementFactory::make("audioconvert")
        .build()
        .map_err(|e| AppError::Player(format!("创建 audioconvert 失败: {e}")))?;

    let sink = gst::ElementFactory::make("autoaudiosink")
        .build()
        .or_else(|_| gst::ElementFactory::make("pipewiresink").build())
        .or_else(|_| gst::ElementFactory::make("pulsesink").build())
        .map_err(|e| AppError::Player(format!("创建音频输出设备失败: {e}")))?;

    // 监听解码后协商出的真实采样率并上报音质徽章
    if let Some(sink_pad) = convert.static_pad("sink") {
        let tx_caps = evt_tx;
        sink_pad.connect_notify(Some("caps"), move |pad, _| {
            if let Some(caps) = pad.current_caps() {
                if let Some(s) = caps.structure(0) {
                    if let Ok(rate) = s.get::<i32>("rate") {
                        if rate > 0 {
                            let _ = tx_caps.send(AudioBackendEvent::SampleRate(Some(rate as u32)));
                        }
                    }
                }
            }
        });
    }

    let spectrum = match gst::ElementFactory::make("spectrum")
        .name("cloudlite-spectrum")
        .property("bands", RAW_SPECTRUM_BANDS)
        .property("threshold", SPECTRUM_THRESHOLD_DB)
        .property("interval", SPECTRUM_INTERVAL_NS)
        .property("post-messages", false)
        .property("message-magnitude", true)
        .build()
    {
        Ok(el) => Some(el),
        Err(e) => {
            warn!("未找到 GStreamer spectrum 插件，将跳过实时频谱分析: {e}");
            None
        }
    };

    if let Some(ref spec) = spectrum {
        bin.add_many([&convert, spec, &sink])
            .map_err(|e| AppError::Player(format!("组装 GStreamer 音频链失败: {e}")))?;
        gst::Element::link_many([&convert, spec, &sink])
            .map_err(|e| AppError::Player(format!("连接 GStreamer 音频链失败: {e}")))?;
    } else {
        bin.add_many([&convert, &sink])
            .map_err(|e| AppError::Player(format!("组装 GStreamer 音频链失败: {e}")))?;
        gst::Element::link_many([&convert, &sink])
            .map_err(|e| AppError::Player(format!("连接 GStreamer 音频链失败: {e}")))?;
    }

    let target_pad = convert
        .static_pad("sink")
        .ok_or_else(|| AppError::Player("无法获取 audioconvert sink pad".to_string()))?;
    let ghost = gst::GhostPad::with_target(&target_pad)
        .map_err(|e| AppError::Player(format!("创建 GhostPad 失败: {e}")))?;
    bin.add_pad(&ghost)
        .map_err(|e| AppError::Player(format!("挂载 GhostPad 失败: {e}")))?;

    Ok((bin, spectrum))
}

#[allow(clippy::too_many_arguments)]
fn run_bus_loop(
    playbin: gst::Element,
    bus: gst::Bus,
    evt_tx: mpsc::UnboundedSender<AudioBackendEvent>,
    user_paused: Arc<AtomicBool>,
    buffering_active: Arc<AtomicBool>,
    seeking: Arc<AtomicBool>,
    seek_started_at: Arc<std::sync::Mutex<Option<Instant>>>,
    track_ready_emitted: Arc<AtomicBool>,
    spectrum_enabled: Arc<AtomicBool>,
    shutdown_flag: Arc<AtomicBool>,
) {
    let mut last_pos_poll = Instant::now();

    while !shutdown_flag.load(Ordering::Relaxed) {
        if let Some(msg) = bus.timed_pop(Some(gst::ClockTime::from_mseconds(30))) {
            use gst::MessageView;
            match msg.view() {
                MessageView::AsyncDone(_) => {
                    let was_seeking = seeking.swap(false, Ordering::SeqCst);
                    if let Ok(mut guard) = seek_started_at.lock() {
                        *guard = None;
                    }
                    if let Some(dur) = playbin.query_duration::<gst::ClockTime>() {
                        let secs = dur.nseconds() as f64 / 1_000_000_000.0;
                        if secs.is_finite() && secs > 0.0 {
                            let _ = evt_tx.send(AudioBackendEvent::Duration(secs));
                        }
                    }
                    if !track_ready_emitted.swap(true, Ordering::SeqCst) {
                        let _ = evt_tx.send(AudioBackendEvent::TrackReady);
                    }
                    if was_seeking {
                        if let Some(pos) = playbin.query_position::<gst::ClockTime>() {
                            let secs = pos.nseconds() as f64 / 1_000_000_000.0;
                            if secs.is_finite() && secs >= 0.0 {
                                let _ = evt_tx.send(AudioBackendEvent::TimePos(secs));
                            }
                        }
                    }
                }
                MessageView::DurationChanged(_) => {
                    if let Some(dur) = playbin.query_duration::<gst::ClockTime>() {
                        let secs = dur.nseconds() as f64 / 1_000_000_000.0;
                        if secs.is_finite() && secs > 0.0 {
                            let _ = evt_tx.send(AudioBackendEvent::Duration(secs));
                        }
                    }
                }
                MessageView::Buffering(buf) => {
                    let pct = buf.percent();
                    if pct < 100 {
                        if !buffering_active.swap(true, Ordering::SeqCst) {
                            let _ = playbin.set_state(gst::State::Paused);
                            let _ = evt_tx.send(AudioBackendEvent::Buffering(true));
                        }
                    } else if buffering_active.swap(false, Ordering::SeqCst) {
                        let _ = evt_tx.send(AudioBackendEvent::Buffering(false));
                        if !user_paused.load(Ordering::SeqCst) {
                            let _ = playbin.set_state(gst::State::Playing);
                        }
                    }
                }
                MessageView::StateChanged(sc) => {
                    if sc.src().map(|s| s == &playbin).unwrap_or(false) {
                        match sc.current() {
                            gst::State::Playing => {
                                if !user_paused.load(Ordering::SeqCst) {
                                    let _ = evt_tx.send(AudioBackendEvent::Paused(false));
                                }
                            }
                            gst::State::Paused => {
                                // 仅在用户主动暂停时才同步 Paused 状态；
                                // seek 刷新或网络缓冲触发的内部短暂 Paused 不改变播放按钮图标
                                if user_paused.load(Ordering::SeqCst)
                                    && !buffering_active.load(Ordering::SeqCst)
                                    && track_ready_emitted.load(Ordering::SeqCst)
                                {
                                    let _ = evt_tx.send(AudioBackendEvent::Paused(true));
                                }
                            }
                            _ => {}
                        }
                    }
                }
                MessageView::Eos(_) => {
                    let _ = evt_tx.send(AudioBackendEvent::EndOfStream);
                }
                MessageView::Error(err) => {
                    let msg_text = format!(
                        "{} ({:?})",
                        err.error(),
                        err.debug().unwrap_or_default()
                    );
                    warn!("GStreamer 播放错误: {msg_text}");
                    let _ = evt_tx.send(AudioBackendEvent::StreamError(msg_text));
                }
                MessageView::Element(el) => {
                    if spectrum_enabled.load(Ordering::Relaxed)
                        && !user_paused.load(Ordering::Relaxed)
                    {
                        if let Some(structure) = el.structure() {
                            if structure.name() == "spectrum" {
                                if let Ok(list) = structure.get::<gst::List>("magnitude") {
                                    let mut raw_db = Vec::with_capacity(list.len());
                                    for v in list.iter() {
                                        if let Ok(db) = v.get::<f32>() {
                                            raw_db.push(db);
                                        }
                                    }
                                    if !raw_db.is_empty() {
                                        let bars = map_spectrum_bands(&raw_db, OUTPUT_SPECTRUM_BARS);
                                        let _ = evt_tx.send(AudioBackendEvent::Spectrum(bars));
                                    }
                                }
                            }
                        }
                    }
                }
                _ => {}
            }
        }

        // 每 100ms 轮询一次精确音频时钟位置，保证逐字歌词同步顺滑；
        // seek 进行中暂停上报旧时钟位置，避免进度条来回回弹
        if last_pos_poll.elapsed() >= Duration::from_millis(100) {
            last_pos_poll = Instant::now();
            let is_seeking = if seeking.load(Ordering::Relaxed) {
                let expired = seek_started_at
                    .lock()
                    .ok()
                    .and_then(|g| *g)
                    .map(|t| t.elapsed() > Duration::from_secs(3))
                    .unwrap_or(true);
                if expired {
                    seeking.store(false, Ordering::SeqCst);
                    if let Ok(mut guard) = seek_started_at.lock() {
                        *guard = None;
                    }
                    false
                } else {
                    true
                }
            } else {
                false
            };

            if !is_seeking {
                let (_, state, _) = playbin.state(gst::ClockTime::ZERO);
                if matches!(state, gst::State::Playing | gst::State::Paused)
                    && track_ready_emitted.load(Ordering::Relaxed)
                {
                    if let Some(pos) = playbin.query_position::<gst::ClockTime>() {
                        let secs = pos.nseconds() as f64 / 1_000_000_000.0;
                        if secs.is_finite() && secs >= 0.0 {
                            let _ = evt_tx.send(AudioBackendEvent::TimePos(secs));
                        }
                    }
                }
            }
        }
    }

    debug!("GStreamer 总线监听线程已退出");
}

impl AudioBackend for GStreamerBackend {
    fn load_url(&self, url: &str) -> Result<(), AppError> {
        if !url.starts_with("http://") && !url.starts_with("https://") {
            return Err(AppError::InvalidInput(
                "仅允许播放 HTTP/HTTPS 音频流".to_string(),
            ));
        }

        let _ = self.playbin.set_state(gst::State::Ready);
        self.buffering_active.store(false, Ordering::SeqCst);
        self.seeking.store(false, Ordering::SeqCst);
        if let Ok(mut guard) = self.seek_started_at.lock() {
            *guard = None;
        }
        self.track_ready_emitted.store(false, Ordering::SeqCst);
        self.user_paused.store(false, Ordering::SeqCst);
        self.playbin.set_property("uri", url);
        self.playbin
            .set_state(gst::State::Playing)
            .map_err(|e| AppError::Player(format!("GStreamer 启动播放失败: {e:?}")))?;
        Ok(())
    }

    fn set_pause(&self, paused: bool) -> Result<(), AppError> {
        self.user_paused.store(paused, Ordering::SeqCst);
        if !paused && self.buffering_active.load(Ordering::SeqCst) {
            return Ok(());
        }
        let target = if paused {
            gst::State::Paused
        } else {
            gst::State::Playing
        };
        self.playbin
            .set_state(target)
            .map_err(|e| AppError::Player(format!("切换播放/暂停状态失败: {e:?}")))?;
        Ok(())
    }

    fn seek_absolute(&self, position_secs: f64) -> Result<(), AppError> {
        let ns = (position_secs.max(0.0) * 1_000_000_000.0) as u64;
        self.seeking.store(true, Ordering::SeqCst);
        if let Ok(mut guard) = self.seek_started_at.lock() {
            *guard = Some(Instant::now());
        }
        if self
            .playbin
            .seek_simple(
                gst::SeekFlags::FLUSH | gst::SeekFlags::KEY_UNIT,
                gst::ClockTime::from_nseconds(ns),
            )
            .is_err()
        {
            self.seeking.store(false, Ordering::SeqCst);
            if let Ok(mut guard) = self.seek_started_at.lock() {
                *guard = None;
            }
            return Err(AppError::Player("拖动播放进度失败".to_string()));
        }
        Ok(())
    }

    fn set_volume(&self, volume: u8) -> Result<(), AppError> {
        let cubic = (volume.min(100) as f64) / 100.0;
        let linear = gst_audio::StreamVolume::convert_volume(
            gst_audio::StreamVolumeFormat::Cubic,
            gst_audio::StreamVolumeFormat::Linear,
            cubic,
        );
        self.playbin.set_property("volume", linear);
        Ok(())
    }

    fn set_spectrum_enabled(&self, enabled: bool) -> Result<(), AppError> {
        self.spectrum_enabled.store(enabled, Ordering::SeqCst);
        if let Some(ref spec) = self.spectrum {
            spec.set_property("post-messages", enabled);
        }
        Ok(())
    }

    fn stop(&self) -> Result<(), AppError> {
        self.buffering_active.store(false, Ordering::SeqCst);
        self.seeking.store(false, Ordering::SeqCst);
        if let Ok(mut guard) = self.seek_started_at.lock() {
            *guard = None;
        }
        self.track_ready_emitted.store(false, Ordering::SeqCst);
        self.user_paused.store(true, Ordering::SeqCst);
        let _ = self.playbin.set_state(gst::State::Ready);
        Ok(())
    }

    fn shutdown(&self) {
        self.shutdown_flag.store(true, Ordering::SeqCst);
        let _ = self.playbin.set_state(gst::State::Null);
        if let Ok(mut slot) = self.bus_thread.lock() {
            if let Some(handle) = slot.take() {
                let _ = handle.join();
            }
        }
    }
}

impl Drop for GStreamerBackend {
    fn drop(&mut self) {
        self.shutdown();
    }
}

/// 将 GStreamer 线性 FFT 频段（dB）按人耳对数听觉曲线映射为固定数量的归一化能量柱 [0.0, 1.0]，
/// 并加入帧内基底对比度扩展与动态曲线塑形，让鼓点与旋律起伏更直观分明。
pub fn map_spectrum_bands(magnitudes_db: &[f32], out_bars: usize) -> Vec<f32> {
    if magnitudes_db.is_empty() || out_bars == 0 {
        return vec![0.0; out_bars];
    }

    let n = magnitudes_db.len();
    // 256 频段下 bin 0~1 即包含 60~170Hz 鼓点与贝斯基频，完整覆盖到约 ~62% 奈奎斯特频率（~13.6kHz）
    let min_bin = 0.5_f32;
    let max_bin = ((n - 1) as f32 * 0.62).max(min_bin + 1.0);
    // 抬高有效显示底噪门限（-58 dB ~ -10 dB），拉开安静谷底与鼓点/人声峰值的视觉落差
    let floor_db = -58.0_f32;
    let ceil_db = -10.0_f32;
    let span_db = (ceil_db - floor_db).max(1.0);

    let mut raw_norms = Vec::with_capacity(out_bars);
    for i in 0..out_bars {
        let t0 = i as f32 / out_bars as f32;
        let t1 = (i + 1) as f32 / out_bars as f32;

        // 对数频率映射：低频鼓点/贝斯与中频人声分布精细，高频自然归并
        let f0 = min_bin * (max_bin / min_bin).powf(t0);
        let f1 = min_bin * (max_bin / min_bin).powf(t1);

        let start = (f0.floor() as usize).clamp(0, n - 1);
        let end = (f1.ceil() as usize).clamp(start + 1, n);

        let mut peak_db = SPECTRUM_THRESHOLD_DB as f32;
        let mut avg_db = 0.0_f32;
        let mut count = 0usize;
        for &db in &magnitudes_db[start..end] {
            if db.is_finite() {
                if db > peak_db {
                    peak_db = db;
                }
                avg_db += db;
                count += 1;
            }
        }
        let chosen_db = if count > 0 {
            peak_db * 0.78 + (avg_db / count as f32) * 0.22
        } else {
            floor_db
        };

        let norm = ((chosen_db - floor_db) / span_db).clamp(0.0, 1.0);
        // 保留完整低频鼓点冲击力，同时适度补偿中高频听觉响应
        let tilt = 1.0 + 0.24 * t0;
        raw_norms.push((norm * tilt).clamp(0.0, 1.0));
    }

    // 帧内自适应基底对比度扩展：削弱高响度混音的整体抬升，让真实波峰波谷清晰分明
    let mut sorted = raw_norms.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let p30_idx = ((sorted.len() * 3) / 10).min(sorted.len() - 1);
    let frame_floor = sorted[p30_idx];
    let base_cut = (frame_floor * 0.52).min(0.52);
    let denom = (1.0 - base_cut).max(0.2);

    raw_norms
        .into_iter()
        .map(|norm| {
            let contrasted = ((norm - base_cut) / denom).clamp(0.0, 1.0);
            (contrasted.powf(1.65) * 1.12).clamp(0.0, 1.0)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_map_spectrum_bands_silence_and_loudness() {
        let silence = vec![-72.0_f32; 128];
        let bars = map_spectrum_bands(&silence, 48);
        assert_eq!(bars.len(), 48);
        assert!(bars.iter().all(|&v| v == 0.0));

        let loud = vec![-6.0_f32; 128];
        let loud_bars = map_spectrum_bands(&loud, 48);
        assert_eq!(loud_bars.len(), 48);
        assert!(loud_bars.iter().all(|&v| v > 0.85 && v <= 1.0));
    }

    #[test]
    fn test_map_spectrum_bands_handles_empty_and_non_finite() {
        assert_eq!(map_spectrum_bands(&[], 16), vec![0.0; 16]);
        let mixed = vec![f32::NEG_INFINITY, f32::NAN, -30.0, -20.0];
        let bars = map_spectrum_bands(&mixed, 8);
        assert_eq!(bars.len(), 8);
        assert!(bars.iter().all(|v| v.is_finite() && *v >= 0.0 && *v <= 1.0));
    }

    #[test]
    fn test_gstreamer_backend_spawn_and_controls() {
        let (backend, _rx) = GStreamerBackend::spawn().expect("GStreamer pipeline 应能正常构建");
        assert_eq!(
            backend.playbin.property::<i64>("buffer-duration"),
            600_000_000_i64
        );
        assert_eq!(backend.playbin.property::<i32>("buffer-size"), 524_288_i32);
        backend.set_volume(75).expect("设置音量应成功");
        backend.set_spectrum_enabled(true).expect("开启频谱应成功");
        backend.set_spectrum_enabled(false).expect("关闭频谱应成功");
        assert!(backend.load_url("file:///etc/passwd").is_err());
        backend.shutdown();
    }
}
