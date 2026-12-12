use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use gstreamer as gst;
use gstreamer::prelude::*;
use tracing::debug;

use crate::error::AppError;
use crate::models::ChorusSegment;
use crate::player::gst_engine::ensure_gst_init;

pub const WAVEFORM_BARS: usize = 84;
const LEVEL_INTERVAL_NS: u64 = 150_000_000; // 150ms 采样粒度，3 分钟歌曲约 1200 个原始响度点
const ANALYSIS_TIMEOUT_SECS: u64 = 12;

/// 使用 GStreamer 离线无声极速管道（`filesrc ! decodebin ! audioconvert ! level ! fakesink sync=false`）
/// 对已落盘的本地临时音频文件提取整首歌的真实 RMS 响度包络，降采样并塑形为 84 段山峰波形 [0.0, 1.0]。
pub fn extract_waveform_from_file(path: &Path, bars: usize) -> Result<Vec<f32>, AppError> {
    let cancel = AtomicBool::new(false);
    extract_waveform_from_file_cancellable(path, bars, &cancel)
}

/// 可中断版本的离线波形提取：切歌或退出应用时置位 `cancel`，50ms 内即刻释放 GStreamer 管道与临时文件句柄。
pub fn extract_waveform_from_file_cancellable(
    path: &Path,
    bars: usize,
    cancel: &AtomicBool,
) -> Result<Vec<f32>, AppError> {
    if bars == 0 {
        return Ok(Vec::new());
    }
    if cancel.load(Ordering::Relaxed) {
        return Err(AppError::Player("波形分析已取消".to_string()));
    }
    if !path.exists() {
        return Err(AppError::Player("本地音频缓存文件不存在".to_string()));
    }

    ensure_gst_init()?;

    let pipeline = gst::Pipeline::new();
    let filesrc = gst::ElementFactory::make("filesrc")
        .property("location", path.to_string_lossy().as_ref())
        .build()
        .map_err(|e| AppError::Player(format!("创建 filesrc 失败: {e}")))?;
    let decodebin = gst::ElementFactory::make("decodebin")
        .build()
        .map_err(|e| AppError::Player(format!("创建 decodebin 失败: {e}")))?;
    let convert = gst::ElementFactory::make("audioconvert")
        .build()
        .map_err(|e| AppError::Player(format!("创建 audioconvert 失败: {e}")))?;
    let level = gst::ElementFactory::make("level")
        .property("interval", LEVEL_INTERVAL_NS)
        .property("post-messages", true)
        .build()
        .map_err(|e| AppError::Player(format!("创建 level 分析节点失败: {e}")))?;
    let sink = gst::ElementFactory::make("fakesink")
        .property("sync", false)
        .build()
        .map_err(|e| AppError::Player(format!("创建 fakesink 失败: {e}")))?;

    pipeline
        .add_many([&filesrc, &decodebin, &convert, &level, &sink])
        .map_err(|e| AppError::Player(format!("组装波形分析管道失败: {e}")))?;
    filesrc
        .link(&decodebin)
        .map_err(|e| AppError::Player(format!("连接 filesrc -> decodebin 失败: {e}")))?;
    gst::Element::link_many([&convert, &level, &sink])
        .map_err(|e| AppError::Player(format!("连接波形分析链失败: {e}")))?;

    let convert_weak = convert.downgrade();
    decodebin.connect_pad_added(move |_dbin, src_pad| {
        let Some(convert_el) = convert_weak.upgrade() else {
            return;
        };
        let is_audio = src_pad
            .current_caps()
            .or_else(|| Some(src_pad.query_caps(None)))
            .and_then(|caps| caps.structure(0).map(|s| s.name().starts_with("audio/")))
            .unwrap_or(false);
        if !is_audio {
            return;
        }
        if let Some(sink_pad) = convert_el.static_pad("sink") {
            if !sink_pad.is_linked() {
                let _ = src_pad.link(&sink_pad);
            }
        }
    });

    let bus = pipeline
        .bus()
        .ok_or_else(|| AppError::Player("无法获取波形分析总线".to_string()))?;

    pipeline
        .set_state(gst::State::Playing)
        .map_err(|e| AppError::Player(format!("启动波形分析失败: {e:?}")))?;

    let mut samples_db: Vec<f32> = Vec::with_capacity(2048);
    let started = Instant::now();

    while started.elapsed() < Duration::from_secs(ANALYSIS_TIMEOUT_SECS) {
        if cancel.load(Ordering::Relaxed) {
            let _ = pipeline.set_state(gst::State::Null);
            return Err(AppError::Player("波形分析已取消".to_string()));
        }
        let Some(msg) = bus.timed_pop(Some(gst::ClockTime::from_mseconds(50))) else {
            continue;
        };
        use gst::MessageView;
        match msg.view() {
            MessageView::Element(el) => {
                if let Some(structure) = el.structure() {
                    if structure.name() == "level" {
                        if let Ok(rms_arr) = structure.get::<gst::glib::ValueArray>("rms") {
                            let mut sum = 0.0_f64;
                            let mut count = 0usize;
                            for val in rms_arr.iter() {
                                if let Ok(db) = val.get::<f64>() {
                                    if db.is_finite() {
                                        sum += db;
                                        count += 1;
                                    }
                                }
                            }
                            if count > 0 {
                                samples_db.push((sum / count as f64) as f32);
                            }
                        }
                    }
                }
            }
            MessageView::Eos(_) => break,
            MessageView::Error(err) => {
                let _ = pipeline.set_state(gst::State::Null);
                return Err(AppError::Player(format!(
                    "离线波形分析错误: {}",
                    err.error()
                )));
            }
            _ => {}
        }
    }

    let _ = pipeline.set_state(gst::State::Null);

    if samples_db.len() < 4 {
        return Err(AppError::Player("波形采样点数不足".to_string()));
    }

    debug!(
        "离线波形提取完成：{} 个原始点，耗时 {}ms",
        samples_db.len(),
        started.elapsed().as_millis()
    );
    Ok(normalize_waveform_db(&samples_db, bars))
}

/// 将整首歌的原始 RMS dB 序列降采样到固定柱数，并按单曲自身动态范围做相对归一化与柔顺山坡平滑，
/// 呈现出「安静前奏/主歌低伏、副歌高潮自然成山峰」的网易云风格全景响度波形。
pub fn normalize_waveform_db(samples_db: &[f32], bars: usize) -> Vec<f32> {
    if samples_db.is_empty() || bars == 0 {
        return vec![0.0; bars];
    }

    let n = samples_db.len();
    let mut bucket_db = Vec::with_capacity(bars);
    for i in 0..bars {
        let start = (i * n) / bars;
        let end = (((i + 1) * n) / bars).max(start + 1).min(n);
        let slice = &samples_db[start..end];
        let mut peak = -72.0_f32;
        let mut sum = 0.0_f32;
        let mut count = 0usize;
        for &db in slice {
            if db.is_finite() {
                let clamped = db.clamp(-72.0, 0.0);
                if clamped > peak {
                    peak = clamped;
                }
                sum += clamped;
                count += 1;
            }
        }
        let chosen = if count > 0 {
            peak * 0.45 + (sum / count as f32) * 0.55
        } else {
            -72.0
        };
        bucket_db.push(chosen);
    }

    // 统计单曲自身的安静底噪（p15）与高潮峰值（p98），确保抒情慢歌与高响度流行歌都能呈现清晰山谷与山峰
    let mut sorted = bucket_db.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let p15 = sorted[((sorted.len() * 15) / 100).min(sorted.len() - 1)];
    let p98 = sorted[((sorted.len() * 98) / 100).min(sorted.len() - 1)];

    let floor_db = (p15 - 3.5).clamp(-64.0, -24.0);
    let ceil_db = p98.max(floor_db + 10.0);
    let span = (ceil_db - floor_db).max(1.0);

    let raw: Vec<f32> = bucket_db
        .into_iter()
        .map(|db| {
            let norm = ((db - floor_db) / span).clamp(0.0, 1.0);
            // 指数拉伸：安静主歌/尾奏保持克制低矮，副歌高潮自然跃起为高耸山峰
            norm.powf(1.45)
        })
        .collect();

    // 轻度 5 点高斯平滑，勾勒细腻连绵的山峦曲线
    let mut smooth = vec![0.0_f32; bars];
    for (i, slot) in smooth.iter_mut().enumerate() {
        let m2 = raw[i.saturating_sub(2)];
        let m1 = raw[i.saturating_sub(1)];
        let c = raw[i];
        let p1 = raw[(i + 1).min(bars - 1)];
        let p2 = raw[(i + 2).min(bars - 1)];
        *slot = (m2 * 0.08 + m1 * 0.22 + c * 0.40 + p1 * 0.22 + p2 * 0.08).clamp(0.0, 1.0);
    }
    smooth
}

/// 当网易云 `/api/song/chorus` 未返回官方副歌时间戳时，从真实全曲响度曲线中识别 1~2 个高潮起跳点。
pub fn detect_fallback_chorus(peaks: &[f32], duration_secs: f64) -> Vec<ChorusSegment> {
    if peaks.len() < 20 || !duration_secs.is_finite() || duration_secs < 45.0 {
        return Vec::new();
    }

    let n = peaks.len();
    let mut sorted = peaks.to_vec();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let median = sorted[n / 2];
    let top = sorted[(n * 95) / 100];
    if top - median < 0.22 {
        return Vec::new();
    }

    // 寻找持续能量显著高于中位数的局部高潮区间（跳过前 10% 前奏与后 8% 尾奏）
    let threshold = (median + (top - median) * 0.58).max(0.55);
    let min_gap = (n as f64 * 0.22).round() as usize;
    let start_idx = (n * 10) / 100;
    let end_idx = (n * 92) / 100;

    let mut segments: Vec<(usize, usize, f32)> = Vec::new();
    let mut i = start_idx;
    while i < end_idx {
        if peaks[i] >= threshold {
            let seg_start = i;
            let mut max_v = peaks[i];
            while i < end_idx && peaks[i] >= threshold * 0.82 {
                if peaks[i] > max_v {
                    max_v = peaks[i];
                }
                i += 1;
            }
            let seg_end = i;
            if seg_end - seg_start >= 3 {
                segments.push((seg_start, seg_end, max_v));
            }
        } else {
            i += 1;
        }
    }

    // 按峰值排序挑选最多 2 个相距足够远的副歌高潮点，再按时间升序返回
    segments.sort_by(|a, b| b.2.total_cmp(&a.2));
    let mut chosen: Vec<(usize, usize)> = Vec::new();
    for (s, e, _) in segments {
        if chosen.iter().all(|&(cs, _)| s.abs_diff(cs) >= min_gap) {
            chosen.push((s, e));
            if chosen.len() >= 2 {
                break;
            }
        }
    }
    chosen.sort_by_key(|&(s, _)| s);

    chosen
        .into_iter()
        .map(|(s, e)| ChorusSegment {
            start_secs: (s as f64 / n as f64) * duration_secs,
            end_secs: (e as f64 / n as f64) * duration_secs,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_waveform_db_builds_valleys_and_peaks() {
        // 模拟：前奏安静 -> 副歌1高潮 -> 间奏低谷 -> 副歌2高潮 -> 尾奏渐弱
        let mut samples = Vec::new();
        samples.extend(std::iter::repeat_n(-38.0_f32, 30));
        samples.extend(std::iter::repeat_n(-12.0_f32, 40));
        samples.extend(std::iter::repeat_n(-34.0_f32, 30));
        samples.extend(std::iter::repeat_n(-10.0_f32, 40));
        samples.extend(std::iter::repeat_n(-42.0_f32, 28));

        let peaks = normalize_waveform_db(&samples, WAVEFORM_BARS);
        assert_eq!(peaks.len(), WAVEFORM_BARS);
        assert!(peaks.iter().all(|v| v.is_finite() && *v >= 0.0 && *v <= 1.0));

        // 前奏和尾奏低矮，两个副歌高潮显著高耸
        assert!(peaks[5] < 0.25);
        assert!(peaks[25] > 0.72);
        assert!(peaks[42] < 0.35);
        assert!(peaks[60] > 0.80);
        assert!(peaks[80] < 0.20);

        let chorus = detect_fallback_chorus(&peaks, 200.0);
        assert!(!chorus.is_empty());
        assert!(chorus.len() <= 2);
    }

    #[test]
    fn test_extract_waveform_from_real_flac_file() {
        gst::init().expect("gst init");
        let tmp_path = std::env::temp_dir().join(format!(
            "cloudlite_wf_test_{}.flac",
            std::process::id()
        ));
        let gen_pipe = gst::parse::launch(&format!(
            "audiotestsrc num-buffers=200 wave=sine freq=440 ! audio/x-raw,rate=44100,channels=2 ! flacenc ! filesink location={}",
            tmp_path.display()
        ))
        .expect("构建测试 FLAC 管道失败");
        gen_pipe.set_state(gst::State::Playing).unwrap();
        let bus = gen_pipe.bus().unwrap();
        for msg in bus.iter_timed(Some(gst::ClockTime::from_seconds(10))) {
            match msg.view() {
                gst::MessageView::Eos(_) => break,
                gst::MessageView::Error(e) => panic!("生成测试 FLAC 失败: {}", e.error()),
                _ => {}
            }
        }
        let _ = gen_pipe.set_state(gst::State::Null);

        let peaks = extract_waveform_from_file(&tmp_path, WAVEFORM_BARS)
            .expect("离线波形提取应成功");
        let _ = std::fs::remove_file(&tmp_path);

        assert_eq!(peaks.len(), WAVEFORM_BARS);
        assert!(peaks.iter().all(|v| v.is_finite() && *v >= 0.0 && *v <= 1.0));
        assert!(peaks.iter().any(|&v| v > 0.1));
    }
}
