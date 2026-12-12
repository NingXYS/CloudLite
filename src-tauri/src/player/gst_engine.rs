use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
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

const RAW_SPECTRUM_BANDS: u32 = 1024;
const OUTPUT_SPECTRUM_BARS: usize = 96;
const SPECTRUM_THRESHOLD_DB: i32 = -96;
const SPECTRUM_INTERVAL_NS: u64 = 25_000_000; // ~40 fps，兼顾鼓点瞬态响应与低 IPC 开销
const DEFAULT_SAMPLE_RATE_HZ: u32 = 44_100;

static GST_INIT: OnceLock<Result<(), String>> = OnceLock::new();
static DEFAULT_GAUSS_KERNEL: OnceLock<Vec<f32>> = OnceLock::new();

pub(crate) fn ensure_gst_init() -> Result<(), AppError> {
    let res = GST_INIT.get_or_init(|| gst::init().map_err(|e| e.to_string()));
    match res {
        Ok(()) => Ok(()),
        Err(msg) => Err(AppError::Player(format!("初始化 GStreamer 失败: {msg}"))),
    }
}

pub struct GStreamerBackend {
    playbin: gst::Element,
    spectrum: Option<gst::Element>,
    spectrum_valve: Option<gst::Element>,
    state_lock: Arc<std::sync::Mutex<()>>,
    active_seq: Arc<AtomicU64>,
    user_paused: Arc<AtomicBool>,
    buffering_active: Arc<AtomicBool>,
    seeking: Arc<AtomicBool>,
    seek_started_at: Arc<std::sync::Mutex<Option<Instant>>>,
    track_ready_emitted: Arc<AtomicBool>,
    download_buffer: Arc<std::sync::Mutex<Option<gst::Element>>>,
    download_emitted: Arc<AtomicBool>,
    spectrum_enabled: Arc<AtomicBool>,
    volume_gain_db_bits: Arc<AtomicU32>,
    volume_muted: Arc<AtomicBool>,
    shutdown_flag: Arc<AtomicBool>,
    bus_thread: std::sync::Mutex<Option<JoinHandle<()>>>,
}

impl GStreamerBackend {
    fn apply_spectrum_gate(&self) {
        let enabled = self.spectrum_enabled.load(Ordering::SeqCst)
            && !self.shutdown_flag.load(Ordering::SeqCst);
        let post_messages = enabled && !self.user_paused.load(Ordering::SeqCst);
        // 仅在频谱停用时关闭 valve 丢弃旁路帧（零 FFT CPU）；暂停时管道本身无数据流动，保持 valve 导通以确保暂停期间 seek 的 flush/segment 事件正常冲刷
        if let Some(ref valve) = self.spectrum_valve {
            valve.set_property("drop", !enabled);
        }
        if let Some(ref spec) = self.spectrum {
            spec.set_property("post-messages", post_messages);
        }
    }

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
        // - 适度保持 1.8s / 1.5MB 起播缓冲，避免 Hi-Res/FLAC 开播初期因网络波动或封面并发拉取出现反复断续卡顿
        playbin.set_property_from_str("flags", "audio+soft-volume+download+buffering");
        if playbin.find_property("buffer-duration").is_some() {
            playbin.set_property("buffer-duration", 1_800_000_000_i64);
        }
        if playbin.find_property("buffer-size").is_some() {
            playbin.set_property("buffer-size", 1_572_864_i32);
        }

        // 禁用视频输出，防止内嵌封面或视频轨弹出独立窗口
        if let Ok(fakesink) = gst::ElementFactory::make("fakesink").build() {
            playbin.set_property("video-sink", &fakesink);
        }

        let (evt_tx, evt_rx) = mpsc::unbounded_channel::<AudioBackendEvent>();
        let sample_rate_hz = Arc::new(AtomicU32::new(DEFAULT_SAMPLE_RATE_HZ));
        let active_seq = Arc::new(AtomicU64::new(0));

        // 构建音频输出链：audioconvert ! tee -> (queue ! autoaudiosink) + (valve(drop=true) ! queue(leaky) ! spectrum ! fakesink)
        // 频谱停用或暂停时 valve 直接丢弃旁路帧，主播放链零 FFT CPU 开销
        let (audio_bin, spectrum_opt, valve_opt) = build_audio_sink_bin(
            evt_tx.clone(),
            Arc::clone(&sample_rate_hz),
            Arc::clone(&active_seq),
        )?;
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
                        src.set_property("blocksize", 131_072_u32);
                    }
                    if src.find_property("keep-alive").is_some() {
                        src.set_property("keep-alive", true);
                    }
                    if src.find_property("retries").is_some() {
                        src.set_property("retries", 3_i32);
                    }
                    if src.find_property("timeout").is_some() {
                        src.set_property("timeout", 20_u32);
                    }
                    if src.find_property("ssl-strict").is_some() {
                        src.set_property("ssl-strict", false);
                    }
                }
            }
            None
        });

        let state_lock = Arc::new(std::sync::Mutex::new(()));
        let user_paused = Arc::new(AtomicBool::new(false));
        let buffering_active = Arc::new(AtomicBool::new(false));
        let seeking = Arc::new(AtomicBool::new(false));
        let seek_started_at = Arc::new(std::sync::Mutex::new(None));
        let track_ready_emitted = Arc::new(AtomicBool::new(false));
        let download_buffer: Arc<std::sync::Mutex<Option<gst::Element>>> =
            Arc::new(std::sync::Mutex::new(None));
        let download_emitted = Arc::new(AtomicBool::new(false));
        let spectrum_enabled = Arc::new(AtomicBool::new(false));
        let volume_gain_db_bits = Arc::new(AtomicU32::new(0.0_f32.to_bits()));
        let volume_muted = Arc::new(AtomicBool::new(false));
        let shutdown_flag = Arc::new(AtomicBool::new(false));

        // 捕获 playbin3 动态创建的 downloadbuffer，用于下载完成后复用本地文件提取全曲响度波形（零重复下载）
        let dl_buf_capture = Arc::clone(&download_buffer);
        playbin.connect("deep-element-added", false, move |values| {
            if let Some(el_val) = values.get(2) {
                if let Ok(el) = el_val.get::<gst::Element>() {
                    let is_dl = el
                        .factory()
                        .map(|f| f.name() == "downloadbuffer")
                        .unwrap_or(false);
                    if is_dl {
                        if let Ok(mut guard) = dl_buf_capture.lock() {
                            *guard = Some(el);
                        }
                    }
                }
            }
            None
        });

        let bus = playbin
            .bus()
            .ok_or_else(|| AppError::Player("无法获取 GStreamer 消息总线".to_string()))?;

        let ctx = BusLoopCtx {
            playbin: playbin.clone(),
            bus,
            evt_tx,
            state_lock: Arc::clone(&state_lock),
            active_seq: Arc::clone(&active_seq),
            user_paused: Arc::clone(&user_paused),
            buffering_active: Arc::clone(&buffering_active),
            seeking: Arc::clone(&seeking),
            seek_started_at: Arc::clone(&seek_started_at),
            track_ready_emitted: Arc::clone(&track_ready_emitted),
            download_buffer: Arc::clone(&download_buffer),
            download_emitted: Arc::clone(&download_emitted),
            spectrum_enabled: Arc::clone(&spectrum_enabled),
            volume_gain_db_bits: Arc::clone(&volume_gain_db_bits),
            volume_muted: Arc::clone(&volume_muted),
            sample_rate_hz: Arc::clone(&sample_rate_hz),
            shutdown_flag: Arc::clone(&shutdown_flag),
        };

        let handle = std::thread::Builder::new()
            .name("cloudlite-gst-bus".to_string())
            .spawn(move || run_bus_loop(ctx))
            .map_err(|e| AppError::Player(format!("启动 GStreamer 事件线程失败: {e}")))?;

        info!("GStreamer 音频引擎已启动");

        Ok((
            Self {
                playbin,
                spectrum: spectrum_opt,
                spectrum_valve: valve_opt,
                state_lock,
                active_seq,
                user_paused,
                buffering_active,
                seeking,
                seek_started_at,
                track_ready_emitted,
                download_buffer,
                download_emitted,
                spectrum_enabled,
                volume_gain_db_bits,
                volume_muted,
                shutdown_flag,
                bus_thread: std::sync::Mutex::new(Some(handle)),
            },
            evt_rx,
        ))
    }
}

fn build_audio_sink_bin(
    evt_tx: mpsc::UnboundedSender<AudioBackendEvent>,
    sample_rate_hz: Arc<AtomicU32>,
    active_seq: Arc<AtomicU64>,
) -> Result<(gst::Bin, Option<gst::Element>, Option<gst::Element>), AppError> {
    let bin = gst::Bin::with_name("cloudlite-audio-bin");
    let convert = gst::ElementFactory::make("audioconvert")
        .build()
        .map_err(|e| AppError::Player(format!("创建 audioconvert 失败: {e}")))?;

    let sink = gst::ElementFactory::make("autoaudiosink")
        .build()
        .or_else(|_| gst::ElementFactory::make("pipewiresink").build())
        .or_else(|_| gst::ElementFactory::make("pulsesink").build())
        .map_err(|e| AppError::Player(format!("创建音频输出设备失败: {e}")))?;

    // 监听解码后协商出的真实采样率：既上报音质徽章，也用于 44.1k/48k/96kHz 频谱频率对齐
    if let Some(sink_pad) = convert.static_pad("sink") {
        let tx_caps = evt_tx;
        sink_pad.connect_notify(Some("caps"), move |pad, _| {
            if let Some(caps) = pad.current_caps() {
                if let Some(s) = caps.structure(0) {
                    if let Ok(rate) = s.get::<i32>("rate") {
                        if rate > 0 {
                            let r = rate as u32;
                            sample_rate_hz.store(r, Ordering::Relaxed);
                            let seq = active_seq.load(Ordering::SeqCst);
                            let _ = tx_caps.send(AudioBackendEvent::SampleRate(seq, Some(r)));
                        }
                    }
                }
            }
        });
    }

    // 优先使用 tee + valve 旁路频谱分析：关闭频谱或暂停时 valve(drop=true) 彻底零 FFT CPU 占用
    let spec_branch = (|| -> Option<(gst::Element, gst::Element, gst::Element, gst::Element, gst::Element, gst::Element)> {
        let tee = gst::ElementFactory::make("tee").name("cloudlite-audio-tee").build().ok()?;
        let audio_q = gst::ElementFactory::make("queue")
            .name("cloudlite-audio-queue")
            .property("max-size-buffers", 8_u32)
            .property("max-size-bytes", 0_u32)
            .property("max-size-time", 0_u64)
            .build()
            .ok()?;
        let valve = gst::ElementFactory::make("valve")
            .name("cloudlite-spectrum-valve")
            .property("drop", true)
            .build()
            .ok()?;
        if valve.find_property("drop-mode").is_some() {
            valve.set_property_from_str("drop-mode", "forward-sticky-events");
        }
        let spec_q = gst::ElementFactory::make("queue")
            .name("cloudlite-spectrum-queue")
            .property("max-size-buffers", 16_u32)
            .property("max-size-bytes", 0_u32)
            .property("max-size-time", 0_u64)
            .property_from_str("leaky", "downstream")
            .build()
            .ok()?;
        let spectrum = gst::ElementFactory::make("spectrum")
            .name("cloudlite-spectrum")
            .property("bands", RAW_SPECTRUM_BANDS)
            .property("threshold", SPECTRUM_THRESHOLD_DB)
            .property("interval", SPECTRUM_INTERVAL_NS)
            .property("post-messages", false)
            .property("message-magnitude", true)
            .build()
            .ok()?;
        // sync=true 使旁路频谱与主音频输出同频时钟对齐，既消除频谱抢跑 ~350ms，也防止 fakesink(sync=false) 拉偏 playbin.query_position()；
        // async=false 确保 valve(drop=true) 时不阻塞 playbin preroll 与状态切换
        let spec_sink = gst::ElementFactory::make("fakesink")
            .name("cloudlite-spectrum-sink")
            .property("sync", true)
            .property("async", false)
            .build()
            .ok()?;
        Some((tee, audio_q, valve, spec_q, spectrum, spec_sink))
    })();

    let (spectrum_opt, valve_opt) = if let Some((tee, audio_q, valve, spec_q, spectrum, spec_sink)) =
        spec_branch
    {
        bin.add_many([
            &convert, &tee, &audio_q, &sink, &valve, &spec_q, &spectrum, &spec_sink,
        ])
        .map_err(|e| AppError::Player(format!("组装 GStreamer 音频链失败: {e}")))?;
        gst::Element::link_many([&convert, &tee])
            .map_err(|e| AppError::Player(format!("连接 audioconvert -> tee 失败: {e}")))?;
        gst::Element::link_many([&tee, &audio_q, &sink])
            .map_err(|e| AppError::Player(format!("连接主音频输出分支失败: {e}")))?;
        gst::Element::link_many([&tee, &valve, &spec_q, &spectrum, &spec_sink])
            .map_err(|e| AppError::Player(format!("连接旁路频谱分支失败: {e}")))?;
        (Some(spectrum), Some(valve))
    } else {
        warn!("未找到 GStreamer spectrum/valve 插件，将跳过实时频谱分析");
        bin.add_many([&convert, &sink])
            .map_err(|e| AppError::Player(format!("组装 GStreamer 音频链失败: {e}")))?;
        gst::Element::link_many([&convert, &sink])
            .map_err(|e| AppError::Player(format!("连接 GStreamer 音频链失败: {e}")))?;
        (None, None)
    };

    let target_pad = convert
        .static_pad("sink")
        .ok_or_else(|| AppError::Player("无法获取 audioconvert sink pad".to_string()))?;
    let ghost = gst::GhostPad::with_target(&target_pad)
        .map_err(|e| AppError::Player(format!("创建 GhostPad 失败: {e}")))?;
    bin.add_pad(&ghost)
        .map_err(|e| AppError::Player(format!("挂载 GhostPad 失败: {e}")))?;

    Ok((bin, spectrum_opt, valve_opt))
}

struct BusLoopCtx {
    playbin: gst::Element,
    bus: gst::Bus,
    evt_tx: mpsc::UnboundedSender<AudioBackendEvent>,
    state_lock: Arc<std::sync::Mutex<()>>,
    active_seq: Arc<AtomicU64>,
    user_paused: Arc<AtomicBool>,
    buffering_active: Arc<AtomicBool>,
    seeking: Arc<AtomicBool>,
    seek_started_at: Arc<std::sync::Mutex<Option<Instant>>>,
    track_ready_emitted: Arc<AtomicBool>,
    download_buffer: Arc<std::sync::Mutex<Option<gst::Element>>>,
    download_emitted: Arc<AtomicBool>,
    spectrum_enabled: Arc<AtomicBool>,
    volume_gain_db_bits: Arc<AtomicU32>,
    volume_muted: Arc<AtomicBool>,
    sample_rate_hz: Arc<AtomicU32>,
    shutdown_flag: Arc<AtomicBool>,
}

fn run_bus_loop(ctx: BusLoopCtx) {
    let mut last_pos_poll = Instant::now();
    let mut last_dl_poll = Instant::now();
    let mut last_emitted_pos: Option<(u64, f64)> = None;

    while !ctx.shutdown_flag.load(Ordering::Relaxed) {
        let is_actively_playing =
            ctx.track_ready_emitted.load(Ordering::Relaxed) && !ctx.user_paused.load(Ordering::Relaxed);
        // 空闲或暂停时将轮询超时放宽至 250ms（CPU 唤醒频率直降 8 倍），播放中保持 30ms 低延迟
        let pop_timeout_ms = if is_actively_playing { 30 } else { 250 };

        if let Some(msg) = ctx
            .bus
            .timed_pop(Some(gst::ClockTime::from_mseconds(pop_timeout_ms)))
        {
            let cur_seq = ctx.active_seq.load(Ordering::SeqCst);
            use gst::MessageView;
            match msg.view() {
                MessageView::AsyncDone(_) => {
                    let was_seeking = ctx.seeking.swap(false, Ordering::SeqCst);
                    if let Ok(mut guard) = ctx.seek_started_at.lock() {
                        *guard = None;
                    }
                    if let Some(dur) = ctx.playbin.query_duration::<gst::ClockTime>() {
                        let secs = dur.nseconds() as f64 / 1_000_000_000.0;
                        if secs.is_finite() && secs > 0.0 {
                            let _ = ctx.evt_tx.send(AudioBackendEvent::Duration(cur_seq, secs));
                        }
                    }
                    if !ctx.track_ready_emitted.swap(true, Ordering::SeqCst) {
                        let _ = ctx.evt_tx.send(AudioBackendEvent::TrackReady(cur_seq));
                    }
                    if was_seeking {
                        if let Some(pos) = ctx.playbin.query_position::<gst::ClockTime>() {
                            let secs = pos.nseconds() as f64 / 1_000_000_000.0;
                            if secs.is_finite() && secs >= 0.0 {
                                last_emitted_pos = Some((cur_seq, secs));
                                let _ = ctx.evt_tx.send(AudioBackendEvent::TimePos(cur_seq, secs));
                            }
                        }
                    }
                }
                MessageView::DurationChanged(_) => {
                    if let Some(dur) = ctx.playbin.query_duration::<gst::ClockTime>() {
                        let secs = dur.nseconds() as f64 / 1_000_000_000.0;
                        if secs.is_finite() && secs > 0.0 {
                            let _ = ctx.evt_tx.send(AudioBackendEvent::Duration(cur_seq, secs));
                        }
                    }
                }
                MessageView::Buffering(buf) => {
                    let pct = buf.percent();
                    let _state_guard = ctx.state_lock.lock().unwrap_or_else(|e| e.into_inner());
                    if ctx.shutdown_flag.load(Ordering::SeqCst)
                        || ctx.active_seq.load(Ordering::SeqCst) != cur_seq
                    {
                        continue;
                    }
                    if pct < 100 {
                        if !ctx.buffering_active.swap(true, Ordering::SeqCst) {
                            let _ = ctx.playbin.set_state(gst::State::Paused);
                            let _ = ctx.evt_tx.send(AudioBackendEvent::Buffering(cur_seq, true));
                        }
                    } else if ctx.buffering_active.swap(false, Ordering::SeqCst) {
                        let _ = ctx.evt_tx.send(AudioBackendEvent::Buffering(cur_seq, false));
                        if !ctx.user_paused.load(Ordering::SeqCst) {
                            let _ = ctx.playbin.set_state(gst::State::Playing);
                        }
                    }
                }
                MessageView::StateChanged(sc) => {
                    if sc.src().map(|s| s == &ctx.playbin).unwrap_or(false) {
                        match sc.current() {
                            gst::State::Playing => {
                                if !ctx.user_paused.load(Ordering::SeqCst) {
                                    let _ =
                                        ctx.evt_tx.send(AudioBackendEvent::Paused(cur_seq, false));
                                }
                            }
                            gst::State::Paused => {
                                // 仅在用户主动暂停时才同步 Paused 状态；
                                // seek 刷新或网络缓冲触发的内部短暂 Paused 不改变播放按钮图标
                                if ctx.user_paused.load(Ordering::SeqCst)
                                    && !ctx.buffering_active.load(Ordering::SeqCst)
                                    && ctx.track_ready_emitted.load(Ordering::SeqCst)
                                {
                                    let _ =
                                        ctx.evt_tx.send(AudioBackendEvent::Paused(cur_seq, true));
                                }
                            }
                            _ => {}
                        }
                    }
                }
                MessageView::Eos(_) => {
                    let _ = ctx.evt_tx.send(AudioBackendEvent::EndOfStream(cur_seq));
                }
                MessageView::Warning(warn_msg) => {
                    warn!(
                        "GStreamer 警告: {} ({:?})",
                        warn_msg.error(),
                        warn_msg.debug().unwrap_or_default()
                    );
                }
                MessageView::Error(err) => {
                    let msg_text = format!(
                        "{} ({:?})",
                        err.error(),
                        err.debug().unwrap_or_default()
                    );
                    warn!("GStreamer 播放错误: {msg_text}");
                    let _ = ctx
                        .evt_tx
                        .send(AudioBackendEvent::StreamError(cur_seq, msg_text));
                }
                MessageView::Element(el)
                    if ctx.spectrum_enabled.load(Ordering::Relaxed)
                        && !ctx.user_paused.load(Ordering::Relaxed) =>
                {
                    if let Some(structure) = el.structure() {
                        if structure.name() == "spectrum" {
                            if ctx.volume_muted.load(Ordering::Relaxed) {
                                let _ = ctx.evt_tx.send(AudioBackendEvent::Spectrum(vec![
                                    0.0;
                                    OUTPUT_SPECTRUM_BARS
                                ]));
                            } else {
                                let comp_db = f32::from_bits(
                                    ctx.volume_gain_db_bits.load(Ordering::Relaxed),
                                );
                                let raw_db = extract_spectrum_magnitudes(structure, comp_db);
                                if !raw_db.is_empty() {
                                    let sr = ctx.sample_rate_hz.load(Ordering::Relaxed);
                                    let bars =
                                        map_spectrum_bands(&raw_db, OUTPUT_SPECTRUM_BARS, sr);
                                    let _ = ctx.evt_tx.send(AudioBackendEvent::Spectrum(bars));
                                }
                            }
                        }
                    }
                }
                _ => {}
            }
        }

        // 仅在真正播放中每 100ms 轮询一次音频时钟位置；暂停或空闲时零位置轮询与 IPC 广播
        if !ctx.user_paused.load(Ordering::Relaxed)
            && ctx.track_ready_emitted.load(Ordering::Relaxed)
            && last_pos_poll.elapsed() >= Duration::from_millis(100)
        {
            last_pos_poll = Instant::now();
            let is_seeking = if ctx.seeking.load(Ordering::Relaxed) {
                let expired = ctx
                    .seek_started_at
                    .lock()
                    .ok()
                    .and_then(|g| *g)
                    .map(|t| t.elapsed() > Duration::from_secs(3))
                    .unwrap_or(true);
                if expired {
                    ctx.seeking.store(false, Ordering::SeqCst);
                    if let Ok(mut guard) = ctx.seek_started_at.lock() {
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
                let (_, state, _) = ctx.playbin.state(gst::ClockTime::ZERO);
                if state == gst::State::Playing {
                    if let Some(pos) = ctx.playbin.query_position::<gst::ClockTime>() {
                        let secs = pos.nseconds() as f64 / 1_000_000_000.0;
                        let cur_seq = ctx.active_seq.load(Ordering::SeqCst);
                        let changed = match last_emitted_pos {
                            Some((prev_seq, prev_secs)) => {
                                prev_seq != cur_seq || (secs - prev_secs).abs() >= 0.01
                            }
                            None => true,
                        };
                        if secs.is_finite() && secs >= 0.0 && changed {
                            last_emitted_pos = Some((cur_seq, secs));
                            let _ = ctx.evt_tx.send(AudioBackendEvent::TimePos(cur_seq, secs));
                        }
                    }
                }
            }
        }

        // 检查 downloadbuffer 是否已完整落盘（0%..99%+ 连续区间），完成后通知上层离线提取全曲响度波形
        if !ctx.download_emitted.load(Ordering::Relaxed)
            && ctx.track_ready_emitted.load(Ordering::Relaxed)
            && last_dl_poll.elapsed() >= Duration::from_millis(250)
        {
            last_dl_poll = Instant::now();
            let mut q = gst::query::Buffering::new(gst::Format::Percent);
            if ctx.playbin.query(&mut q) {
                let complete = q.ranges().iter().any(|(start, stop)| {
                    matches!(
                        (start, stop),
                        (
                            gst::GenericFormattedValue::Percent(Some(s)),
                            gst::GenericFormattedValue::Percent(Some(e))
                        ) if s.percent() == 0 && e.percent() >= 99
                    )
                });
                if complete {
                    let temp_loc = ctx
                        .download_buffer
                        .lock()
                        .ok()
                        .and_then(|g| g.as_ref().cloned())
                        .and_then(|dl| {
                            if dl.has_property("temp-location", None) {
                                dl.property_value("temp-location")
                                    .get::<Option<String>>()
                                    .ok()
                                    .flatten()
                            } else {
                                None
                            }
                        });
                    if let Some(loc) = temp_loc {
                        let path = PathBuf::from(loc);
                        let cur_seq = ctx.active_seq.load(Ordering::SeqCst);
                        if path.exists() && !ctx.download_emitted.swap(true, Ordering::SeqCst) {
                            let _ = ctx
                                .evt_tx
                                .send(AudioBackendEvent::DownloadCompleted(cur_seq, path));
                        }
                    }
                }
            }
        }
    }

    debug!("GStreamer 总线监听线程已退出");
}

impl AudioBackend for GStreamerBackend {
    fn load_url(&self, url: &str, seq: u64) -> Result<(), AppError> {
        if !url.starts_with("http://") && !url.starts_with("https://") {
            return Err(AppError::InvalidInput(
                "仅允许播放 HTTP/HTTPS 音频流".to_string(),
            ));
        }

        // 串行化 playbin3 状态切换，并拒绝过期的并发切歌请求，先归零至 Null 彻底清空旧总线残态
        let _state_guard = self.state_lock.lock().unwrap_or_else(|e| e.into_inner());
        if self.shutdown_flag.load(Ordering::SeqCst)
            || seq < self.active_seq.load(Ordering::SeqCst)
        {
            return Ok(());
        }
        self.active_seq.store(seq, Ordering::SeqCst);

        let _ = self.playbin.set_state(gst::State::Null);
        let _ = self.playbin.state(Some(gst::ClockTime::from_mseconds(200)));

        self.buffering_active.store(false, Ordering::SeqCst);
        self.seeking.store(false, Ordering::SeqCst);
        if let Ok(mut guard) = self.seek_started_at.lock() {
            *guard = None;
        }
        self.track_ready_emitted.store(false, Ordering::SeqCst);
        self.download_emitted.store(false, Ordering::SeqCst);
        if let Ok(mut guard) = self.download_buffer.lock() {
            *guard = None;
        }
        self.user_paused.store(false, Ordering::SeqCst);
        self.apply_spectrum_gate();

        let host_hint = url
            .split("://")
            .nth(1)
            .and_then(|s| s.split('/').next())
            .unwrap_or("unknown");

        let effective_uri = crate::storage::cover_cache::audio_proxy_url(url)
            .unwrap_or_else(|| url.to_string());
        let via_proxy = effective_uri.starts_with("http://127.0.0.1:");
        info!("GStreamer 加载音频流: seq={seq}, host={host_hint}, local_proxy={via_proxy}");

        self.playbin.set_property("uri", &effective_uri);
        self.playbin
            .set_state(gst::State::Playing)
            .map_err(|e| AppError::Player(format!("GStreamer 启动播放失败: {e:?}")))?;
        Ok(())
    }

    fn set_pause(&self, paused: bool) -> Result<(), AppError> {
        let _state_guard = self.state_lock.lock().unwrap_or_else(|e| e.into_inner());
        self.user_paused.store(paused, Ordering::SeqCst);
        self.apply_spectrum_gate();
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
        if !position_secs.is_finite() || position_secs < 0.0 {
            return Err(AppError::InvalidInput("无效的跳转时间位置".to_string()));
        }
        let _state_guard = self.state_lock.lock().unwrap_or_else(|e| e.into_inner());
        let ns = (position_secs.min(86_400.0) * 1_000_000_000.0) as u64;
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
        let clamped = volume.min(100);
        let cubic = (clamped as f64) / 100.0;
        let linear = gst_audio::StreamVolume::convert_volume(
            gst_audio::StreamVolumeFormat::Cubic,
            gst_audio::StreamVolumeFormat::Linear,
            cubic,
        );
        self.playbin.set_property("volume", linear);
        if clamped == 0 || linear <= 1e-6 {
            self.volume_muted.store(true, Ordering::Relaxed);
            self.volume_gain_db_bits
                .store(0.0_f32.to_bits(), Ordering::Relaxed);
        } else {
            // playbin3 的 soft-volume 位于 audio-sink 之前，反推 dB 增益补偿使低音量下频谱山峰依然饱满灵敏
            let comp_db = (-20.0 * (linear as f32).log10()).clamp(0.0, 60.0);
            self.volume_muted.store(false, Ordering::Relaxed);
            self.volume_gain_db_bits
                .store(comp_db.to_bits(), Ordering::Relaxed);
        }
        Ok(())
    }

    fn set_spectrum_enabled(&self, enabled: bool) -> Result<(), AppError> {
        self.spectrum_enabled.store(enabled, Ordering::SeqCst);
        self.apply_spectrum_gate();
        Ok(())
    }

    fn stop(&self) -> Result<(), AppError> {
        let _state_guard = self.state_lock.lock().unwrap_or_else(|e| e.into_inner());
        self.active_seq.fetch_add(1, Ordering::SeqCst);
        self.buffering_active.store(false, Ordering::SeqCst);
        self.seeking.store(false, Ordering::SeqCst);
        if let Ok(mut guard) = self.seek_started_at.lock() {
            *guard = None;
        }
        self.track_ready_emitted.store(false, Ordering::SeqCst);
        self.download_emitted.store(false, Ordering::SeqCst);
        if let Ok(mut guard) = self.download_buffer.lock() {
            *guard = None;
        }
        self.user_paused.store(true, Ordering::SeqCst);
        self.apply_spectrum_gate();
        let _ = self.playbin.set_state(gst::State::Null);
        Ok(())
    }

    fn shutdown(&self) {
        self.shutdown_flag.store(true, Ordering::SeqCst);
        self.apply_spectrum_gate();
        {
            let _state_guard = self.state_lock.lock().unwrap_or_else(|e| e.into_inner());
            let _ = self.playbin.set_state(gst::State::Null);
        }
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

/// 从 GStreamer `spectrum` 元素消息中提取各频段幅度（dB），并叠加音量增益补偿。
fn extract_spectrum_magnitudes(structure: &gst::StructureRef, volume_comp_db: f32) -> Vec<f32> {
    let thresh = SPECTRUM_THRESHOLD_DB as f32;
    let apply_comp = |db: f32| -> f32 {
        if !db.is_finite() || db <= thresh + 0.5 {
            thresh
        } else {
            (db + volume_comp_db).min(0.0)
        }
    };

    if let Ok(list) = structure.get::<gst::List>("magnitude") {
        let mut raw_db = Vec::with_capacity(list.len());
        for v in list.iter() {
            if let Ok(db) = v.get::<f32>() {
                raw_db.push(apply_comp(db));
            }
        }
        return raw_db;
    }

    if let Ok(arr) = structure.get::<gst::glib::ValueArray>("magnitude") {
        let mut raw_db = Vec::with_capacity(arr.len());
        for v in arr.iter() {
            if let Ok(db) = v.get::<f32>() {
                raw_db.push(apply_comp(db));
            }
        }
        return raw_db;
    }

    Vec::new()
}

/// 将 GStreamer 线性 FFT 频段（dB）按真实采样率映射到网易云同款线性低中频窗（20Hz ~ 2350Hz）：
/// 1. dB 还原为线性幅值，避免对数压缩抹平静默与强拍反差；
/// 2. 在线性频轴上采样（使人声/乐器泛音列等距排布成多座独立山峰）；
/// 3. 削峰前做宽核高斯空间柔化（sigma ≈ 3.5 根柱），将尖锐泛音融成圆润连绵的钟形山坡；
/// 4. 应用近线性幂次响应（A^0.92）与校准增益，自然限幅至 [0, 1]。
pub fn map_spectrum_bands(
    magnitudes_db: &[f32],
    out_bars: usize,
    sample_rate_hz: u32,
) -> Vec<f32> {
    if magnitudes_db.is_empty() || out_bars == 0 {
        return vec![0.0; out_bars];
    }

    let n = magnitudes_db.len();
    let nyquist = (sample_rate_hz.max(8_000) as f32) * 0.5;
    let min_hz = 20.0_f32;
    let max_hz = 2_350.0_f32.min(nyquist * 0.85).max(min_hz * 2.0);
    let thresh_db = SPECTRUM_THRESHOLD_DB as f32 + 0.5;

    let bin_to_linear = |idx: usize| -> f32 {
        let db = magnitudes_db[idx];
        if !db.is_finite() || db <= thresh_db {
            0.0
        } else {
            10.0_f32.powf(db.clamp(SPECTRUM_THRESHOLD_DB as f32, 0.0) / 20.0)
        }
    };

    let sample_interp_linear = |pos: f32| -> f32 {
        let clamped = pos.clamp(0.0, (n - 1) as f32);
        let i0 = clamped.floor() as usize;
        let i1 = (i0 + 1).min(n - 1);
        let frac = clamped - i0 as f32;
        bin_to_linear(i0) * (1.0 - frac) + bin_to_linear(i1) * frac
    };

    let min_bin = ((min_hz / nyquist) * (n - 1) as f32).clamp(0.0, (n - 1) as f32);
    let max_bin = ((max_hz / nyquist) * (n - 1) as f32)
        .max(min_bin + 1.0)
        .min((n - 1) as f32);
    let bin_step = if out_bars > 1 {
        (max_bin - min_bin) / (out_bars - 1) as f32
    } else {
        0.0
    };

    let mut raw_linear = Vec::with_capacity(out_bars);
    for i in 0..out_bars {
        let u = if out_bars > 1 {
            i as f32 / (out_bars - 1) as f32
        } else {
            0.5
        };
        let center_bin = min_bin + (max_bin - min_bin) * u;
        let amp = if bin_step <= 1.25 {
            sample_interp_linear(center_bin)
        } else {
            let half = 0.5 * bin_step;
            let start = ((center_bin - half).floor() as usize).clamp(0, n - 1);
            let end = ((center_bin + half).ceil() as usize).clamp(start + 1, n);
            let mut sum_sq = 0.0_f32;
            let mut count = 0usize;
            for idx in start..end {
                let a = bin_to_linear(idx);
                sum_sq += a * a;
                count += 1;
            }
            if count > 0 {
                (sum_sq / count as f32).sqrt()
            } else {
                0.0
            }
        };
        raw_linear.push(amp);
    }

    // 宽核高斯空间平滑（96 柱热路径复用静态预计算核，零每帧 exp() 与堆分配）
    let sigma = (out_bars as f32 * 0.036).clamp(0.0, 4.5);
    let smoothed = if sigma >= 0.45 && out_bars >= 8 {
        let build_kernel = |sig: f32| -> Vec<f32> {
            let rad = (sig * 3.0).ceil() as isize;
            let inv_2sig2 = 1.0 / (2.0 * sig * sig);
            let mut k = Vec::with_capacity((rad * 2 + 1) as usize);
            let mut k_sum = 0.0_f32;
            for d in -rad..=rad {
                let w = (-((d * d) as f32) * inv_2sig2).exp();
                k.push(w);
                k_sum += w;
            }
            for w in &mut k {
                *w /= k_sum;
            }
            k
        };

        let owned_kernel;
        let kernel: &[f32] = if out_bars == OUTPUT_SPECTRUM_BARS {
            DEFAULT_GAUSS_KERNEL.get_or_init(|| build_kernel(sigma))
        } else {
            owned_kernel = build_kernel(sigma);
            &owned_kernel
        };
        let radius = (kernel.len() / 2) as isize;

        let mut buf = vec![0.0_f32; out_bars];
        for (i, slot) in buf.iter_mut().enumerate() {
            let mut acc = 0.0_f32;
            for (ki, &w) in kernel.iter().enumerate() {
                let j = i as isize + (ki as isize - radius);
                if j >= 0 && (j as usize) < out_bars {
                    acc += raw_linear[j as usize] * w;
                }
            }
            *slot = acc;
        }
        buf
    } else {
        raw_linear
    };

    // 近线性幅值响应（校准自 2048 点 Hann 窗 FFT 实测流行/电音动态范围），强峰自然触顶
    smoothed
        .into_iter()
        .map(|a| {
            if a <= 1e-6 || !a.is_finite() {
                0.0
            } else {
                (a.powf(0.92) * 42.0).clamp(0.0, 1.0)
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_map_spectrum_bands_silence_and_loudness() {
        let silence = vec![-96.0_f32; 1024];
        let bars = map_spectrum_bands(&silence, 96, 44_100);
        assert_eq!(bars.len(), 96);
        assert!(bars.iter().all(|&v| v == 0.0));

        let loud = vec![-6.0_f32; 1024];
        let loud_bars = map_spectrum_bands(&loud, 96, 96_000);
        assert_eq!(loud_bars.len(), 96);
        assert!(loud_bars.iter().all(|&v| v > 0.75 && v <= 1.0));
    }

    #[test]
    fn test_map_spectrum_bands_linear_low_mid_frequency_placement() {
        // 48kHz / 1024 bands -> 23.4375 Hz/bin; 440Hz ≈ bin 19, 1760Hz ≈ bin 75
        let mut mags = vec![-96.0_f32; 1024];
        mags[19] = -18.0;
        let bars_440 = map_spectrum_bands(&mags, 96, 48_000);
        let peak_440 = bars_440
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .map(|(i, _)| i)
            .unwrap();
        // (440 - 20) / (2350 - 20) * 95 ≈ 17.1
        assert!((14..=21).contains(&peak_440), "440Hz peak at {peak_440}");

        let mut mags_hi = vec![-96.0_f32; 1024];
        mags_hi[75] = -18.0;
        let bars_1760 = map_spectrum_bands(&mags_hi, 96, 48_000);
        let peak_1760 = bars_1760
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .map(|(i, _)| i)
            .unwrap();
        // (1760 - 20) / (2350 - 20) * 95 ≈ 70.9
        assert!((67..=75).contains(&peak_1760), "1760Hz peak at {peak_1760}");
    }

    #[test]
    fn test_gstreamer_spectrum_element_extracts_real_magnitudes() {
        ensure_gst_init().expect("gst init");
        let pipe = gst::parse::launch(
            "audiotestsrc num-buffers=40 wave=sine freq=440 volume=0.5 ! audio/x-raw,rate=44100,channels=2 ! audioconvert ! spectrum bands=1024 threshold=-96 interval=25000000 post-messages=true message-magnitude=true ! fakesink sync=false",
        )
        .expect("构建 spectrum 测试管道失败");
        pipe.set_state(gst::State::Playing).unwrap();
        let bus = pipe.bus().unwrap();
        let mut received_peaks = false;
        for msg in bus.iter_timed(Some(gst::ClockTime::from_seconds(5))) {
            match msg.view() {
                gst::MessageView::Element(el) => {
                    if let Some(s) = el.structure() {
                        if s.name() == "spectrum" {
                            let mags = extract_spectrum_magnitudes(s, 6.0);
                            if !mags.is_empty() {
                                let bars = map_spectrum_bands(&mags, OUTPUT_SPECTRUM_BARS, 44_100);
                                if bars.iter().any(|&v| v > 0.25) {
                                    received_peaks = true;
                                    break;
                                }
                            }
                        }
                    }
                }
                gst::MessageView::Eos(_) => break,
                gst::MessageView::Error(e) => panic!("spectrum 测试流错误: {}", e.error()),
                _ => {}
            }
        }
        let _ = pipe.set_state(gst::State::Null);
        assert!(received_peaks, "应能从 GStreamer spectrum 元素提取有效实时频谱峰值");
    }

    #[test]
    fn test_map_spectrum_bands_handles_empty_and_non_finite() {
        assert_eq!(map_spectrum_bands(&[], 16, 44_100), vec![0.0; 16]);
        let mixed = vec![f32::NEG_INFINITY, f32::NAN, -30.0, -20.0];
        let bars = map_spectrum_bands(&mixed, 8, 48_000);
        assert_eq!(bars.len(), 8);
        assert!(bars.iter().all(|v| v.is_finite() && *v >= 0.0 && *v <= 1.0));
    }

    #[test]
    fn test_gstreamer_backend_spawn_and_controls() {
        let (backend, _rx) = GStreamerBackend::spawn().expect("GStreamer pipeline 应能正常构建");
        assert_eq!(
            backend.playbin.property::<i64>("buffer-duration"),
            1_800_000_000_i64
        );
        assert_eq!(
            backend.playbin.property::<i32>("buffer-size"),
            1_572_864_i32
        );
        backend.set_volume(75).expect("设置音量应成功");
        backend.set_spectrum_enabled(true).expect("开启频谱应成功");
        backend.set_spectrum_enabled(false).expect("关闭频谱应成功");
        assert!(backend.load_url("file:///etc/passwd", 1).is_err());
        assert!(backend.seek_absolute(f64::INFINITY).is_err());
        assert!(backend.seek_absolute(f64::NAN).is_err());
        backend.shutdown();
    }

    #[test]
    fn test_playbin3_downloadbuffer_completes_and_exposes_temp_location() {
        ensure_gst_init().expect("gst init");
        let tmp_path = std::env::temp_dir().join(format!(
            "cloudlite_dl_test_{}.flac",
            std::process::id()
        ));
        let gen_pipe = gst::parse::launch(&format!(
            "audiotestsrc num-buffers=120 wave=sine freq=440 ! audio/x-raw,rate=44100,channels=2 ! flacenc ! filesink location={}",
            tmp_path.display()
        ))
        .expect("构建测试 FLAC 管道失败");
        gen_pipe.set_state(gst::State::Playing).unwrap();
        for msg in gen_pipe
            .bus()
            .unwrap()
            .iter_timed(Some(gst::ClockTime::from_seconds(10)))
        {
            if matches!(msg.view(), gst::MessageView::Eos(_)) {
                break;
            }
        }
        let _ = gen_pipe.set_state(gst::State::Null);
        let flac_bytes = std::fs::read(&tmp_path).expect("读取测试 FLAC");
        let _ = std::fs::remove_file(&tmp_path);

        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let bytes_for_srv = Arc::new(flac_bytes);
        let srv_handle = std::thread::spawn(move || {
            use std::io::{Read, Write};
            if let Ok((mut stream, _)) = listener.accept() {
                let mut req = [0u8; 1024];
                let _ = stream.read(&mut req);
                let hdr = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: audio/flac\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n",
                    bytes_for_srv.len()
                );
                let _ = stream.write_all(hdr.as_bytes());
                let _ = stream.write_all(&bytes_for_srv);
            }
        });

        let playbin = gst::ElementFactory::make("playbin3").build().unwrap();
        playbin.set_property_from_str("flags", "audio+soft-volume+download+buffering");
        let fakesink = gst::ElementFactory::make("fakesink").build().unwrap();
        playbin.set_property("audio-sink", &fakesink);

        let dl_slot: Arc<std::sync::Mutex<Option<gst::Element>>> =
            Arc::new(std::sync::Mutex::new(None));
        let dl_capture = Arc::clone(&dl_slot);
        playbin.connect("deep-element-added", false, move |values| {
            if let Some(el_val) = values.get(2) {
                if let Ok(el) = el_val.get::<gst::Element>() {
                    if el
                        .factory()
                        .map(|f| f.name() == "downloadbuffer")
                        .unwrap_or(false)
                    {
                        *dl_capture.lock().unwrap() = Some(el);
                    }
                }
            }
            None
        });

        playbin.set_property("uri", format!("http://127.0.0.1:{port}/test.flac"));
        playbin.set_state(gst::State::Playing).unwrap();

        let mut detected_path: Option<String> = None;
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(5) {
            if let Some(dl) = dl_slot.lock().unwrap().as_ref().cloned() {
                let mut q = gst::query::Buffering::new(gst::Format::Percent);
                if playbin.query(&mut q) {
                    let ranges = q.ranges();
                    let complete = ranges.iter().any(|(start, stop)| {
                        matches!(
                            (start, stop),
                            (
                                gst::GenericFormattedValue::Percent(Some(s)),
                                gst::GenericFormattedValue::Percent(Some(e))
                            ) if s.percent() == 0 && e.percent() >= 99
                        )
                    });
                    if complete {
                        if let Some(loc) = dl.property::<Option<String>>("temp-location") {
                            if std::path::Path::new(&loc).exists() {
                                detected_path = Some(loc);
                                break;
                            }
                        }
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(50));
        }

        let extracted = detected_path
            .as_ref()
            .and_then(|p| crate::player::waveform::extract_waveform_from_file(std::path::Path::new(p), 84).ok());

        let _ = playbin.set_state(gst::State::Null);
        let _ = srv_handle.join();

        assert!(
            detected_path.is_some(),
            "应检测到 downloadbuffer 完整下载并获取 temp-location"
        );
        assert_eq!(extracted.map(|v| v.len()), Some(84));
    }
}
