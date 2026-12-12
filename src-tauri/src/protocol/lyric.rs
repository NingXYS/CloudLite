use crate::models::{LyricData, LyricLine, LyricWord};

/// 解析网易云歌词响应，优先使用官方 yrc 逐字歌词，缺失或无有效行时自动回退至标准 lrc。
#[allow(clippy::too_many_arguments)]
pub fn parse_lyric_bundle(
    song_id: u64,
    raw_lrc: &str,
    raw_tlyric: Option<&str>,
    raw_romalrc: Option<&str>,
    raw_yrc: Option<&str>,
    raw_ytlrc: Option<&str>,
    raw_yromalrc: Option<&str>,
    nolyric: bool,
) -> LyricData {
    let yrc_lines = raw_yrc.map(parse_yrc).unwrap_or_default();

    if !yrc_lines.is_empty() {
        let trans = raw_ytlrc
            .filter(|s| !s.trim().is_empty())
            .or(raw_tlyric)
            .map(parse_single_lrc)
            .unwrap_or_default();
        let roma = raw_yromalrc
            .filter(|s| !s.trim().is_empty())
            .or(raw_romalrc)
            .map(parse_single_lrc)
            .unwrap_or_default();

        let mut has_translation = false;
        let mut has_romaji = false;
        let mut has_word_timing = false;

        let lines: Vec<LyricLine> = yrc_lines
            .into_iter()
            .map(|(time_secs, end_secs, text, words)| {
                let translation = find_closest(&trans, time_secs, 0.45);
                if translation.is_some() {
                    has_translation = true;
                }
                let romaji = find_closest(&roma, time_secs, 0.45);
                if romaji.is_some() {
                    has_romaji = true;
                }
                if !words.is_empty() {
                    has_word_timing = true;
                }
                LyricLine {
                    time_secs,
                    end_secs: Some(end_secs),
                    text,
                    translation,
                    romaji,
                    words,
                }
            })
            .collect();

        let instrumental = nolyric || lines.is_empty();
        return LyricData {
            song_id,
            lines,
            has_translation,
            has_romaji,
            has_word_timing,
            instrumental,
        };
    }

    parse_lrc_bundle(song_id, raw_lrc, raw_tlyric, raw_romalrc, nolyric)
}

pub fn parse_lrc_bundle(
    song_id: u64,
    raw_lrc: &str,
    raw_tlyric: Option<&str>,
    raw_romalrc: Option<&str>,
    nolyric: bool,
) -> LyricData {
    let base = parse_single_lrc(raw_lrc);
    let trans = raw_tlyric.map(parse_single_lrc).unwrap_or_default();
    let roma = raw_romalrc.map(parse_single_lrc).unwrap_or_default();

    let mut has_translation = false;
    let mut has_romaji = false;

    let total = base.len();
    let mut lines: Vec<LyricLine> = Vec::with_capacity(total);
    for (idx, (time_secs, text)) in base.iter().enumerate() {
        let translation = find_closest(&trans, *time_secs, 0.25);
        if translation.is_some() {
            has_translation = true;
        }
        let romaji = find_closest(&roma, *time_secs, 0.25);
        if romaji.is_some() {
            has_romaji = true;
        }
        let end_secs = base.get(idx + 1).map(|(next_t, _)| *next_t);
        lines.push(LyricLine {
            time_secs: *time_secs,
            end_secs,
            text: text.clone(),
            translation,
            romaji,
            words: Vec::new(),
        });
    }

    let instrumental = nolyric || lines.is_empty();

    LyricData {
        song_id,
        lines,
        has_translation,
        has_romaji,
        has_word_timing: false,
        instrumental,
    }
}

fn find_closest(list: &[(f64, String)], target: f64, tolerance_secs: f64) -> Option<String> {
    let mut best: Option<(f64, &str)> = None;
    for (t, text) in list {
        let diff = (t - target).abs();
        if diff <= tolerance_secs && best.is_none_or(|(b_diff, _)| diff < b_diff) {
            best = Some((diff, text.as_str()));
        }
    }
    best.map(|(_, s)| s.to_string())
}

/// 解析网易云 YRC 逐字歌词。
/// 行格式示例：`[12340,3450](12340,450,0)你(12790,520,0)好`
fn parse_yrc(raw: &str) -> Vec<(f64, f64, String, Vec<LyricWord>)> {
    let mut result = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || !trimmed.starts_with('[') {
            continue;
        }
        let Some(header_end) = trimmed.find(']') else {
            continue;
        };
        let header = &trimmed[1..header_end];
        let Some((start_str, dur_str)) = header.split_once(',') else {
            continue;
        };
        let (Ok(line_start_ms), Ok(line_dur_ms)) = (
            start_str.trim().parse::<f64>(),
            dur_str.trim().parse::<f64>(),
        ) else {
            continue;
        };
        if !line_start_ms.is_finite() || !line_dur_ms.is_finite() || line_start_ms < 0.0 {
            continue;
        }

        let body = &trimmed[header_end + 1..];
        let words = parse_yrc_words(body);
        if words.is_empty() {
            continue;
        }

        let full_text: String = words.iter().map(|w| w.text.as_str()).collect();
        if full_text.trim().is_empty() {
            continue;
        }

        let line_start_secs = line_start_ms / 1000.0;
        let header_end_secs = (line_start_ms + line_dur_ms.max(0.0)) / 1000.0;
        let words_end_secs = words
            .iter()
            .map(|w| w.start_secs + w.duration_secs)
            .fold(line_start_secs, f64::max);
        let line_end_secs = header_end_secs.max(words_end_secs);

        result.push((line_start_secs, line_end_secs, full_text, words));
    }

    result.sort_by(|a, b| a.0.total_cmp(&b.0));
    result
}

fn parse_yrc_words(body: &str) -> Vec<LyricWord> {
    let bytes = body.as_bytes();
    let len = bytes.len();
    let mut tokens: Vec<(usize, usize, f64, f64)> = Vec::new();
    let mut i = 0;

    while i < len {
        if bytes[i] == b'(' {
            if let Some(rel_close) = body[i + 1..].find(')') {
                let close_idx = i + 1 + rel_close;
                let inner = &body[i + 1..close_idx];
                if let Some((start_ms, dur_ms)) = parse_yrc_word_header(inner) {
                    tokens.push((i, close_idx + 1, start_ms, dur_ms));
                    i = close_idx + 1;
                    continue;
                }
            }
        }
        i += 1;
    }

    let mut words = Vec::with_capacity(tokens.len());
    for idx in 0..tokens.len() {
        let (_, text_start, start_ms, dur_ms) = tokens[idx];
        let text_end = tokens.get(idx + 1).map(|t| t.0).unwrap_or(len);
        let text = &body[text_start..text_end];
        if text.is_empty() {
            continue;
        }
        words.push(LyricWord {
            start_secs: start_ms / 1000.0,
            duration_secs: dur_ms.max(0.0) / 1000.0,
            text: text.to_string(),
        });
    }

    words
}

fn parse_yrc_word_header(inner: &str) -> Option<(f64, f64)> {
    let mut parts = inner.split(',');
    let start_ms: f64 = parts.next()?.trim().parse().ok()?;
    let dur_ms: f64 = parts.next()?.trim().parse().ok()?;
    if !start_ms.is_finite() || !dur_ms.is_finite() || start_ms < 0.0 {
        return None;
    }
    // 允许 2 段 (start,dur) 或 3 段 (start,dur,0)，多余或非数字段视为普通正文括号
    if let Some(third) = parts.next() {
        third.trim().parse::<i64>().ok()?;
    }
    if parts.next().is_some() {
        return None;
    }
    Some((start_ms, dur_ms))
}

fn parse_single_lrc(raw: &str) -> Vec<(f64, String)> {
    let mut result = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        let mut rest = trimmed;
        let mut timestamps = Vec::new();

        while rest.starts_with('[') {
            let Some(end_idx) = rest.find(']') else {
                break;
            };
            let tag = &rest[1..end_idx];
            if let Some(secs) = parse_timestamp(tag) {
                timestamps.push(secs);
                rest = &rest[end_idx + 1..];
            } else {
                // 元信息标签如 [ar:...]、[ti:...]、[offset:...]
                timestamps.clear();
                rest = "";
                break;
            }
        }

        let text = rest.trim();
        if text.is_empty() || timestamps.is_empty() {
            continue;
        }
        for ts in timestamps {
            result.push((ts, text.to_string()));
        }
    }

    result.sort_by(|a, b| a.0.total_cmp(&b.0));
    result
}

fn parse_timestamp(tag: &str) -> Option<f64> {
    let (min_str, sec_part) = tag.split_once(':')?;
    let mins: f64 = min_str.trim().parse().ok()?;
    let sec_normalized = sec_part.replace(':', ".");
    let secs: f64 = sec_normalized.trim().parse().ok()?;
    if !mins.is_finite() || !secs.is_finite() || mins < 0.0 || secs < 0.0 {
        return None;
    }
    let total = mins * 60.0 + secs;
    total.is_finite().then_some(total)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_lrc_with_translation_and_multi_timestamps() {
        let lrc = "[ti:Test]\n[00:12.34][01:02.500]Hello World\n[00:20:50]Second Line\n";
        let tlyric = "[00:12.35]你好世界\n[01:02.50]你好世界\n";
        let roma = "[00:12.34]he lou\n";

        let data = parse_lrc_bundle(100, lrc, Some(tlyric), Some(roma), false);
        assert!(!data.instrumental);
        assert!(data.has_translation);
        assert!(data.has_romaji);
        assert!(!data.has_word_timing);
        assert_eq!(data.lines.len(), 3);
        assert_eq!(data.lines[0].text, "Hello World");
        assert_eq!(data.lines[0].translation.as_deref(), Some("你好世界"));
        assert_eq!(data.lines[0].romaji.as_deref(), Some("he lou"));
        assert!((data.lines[1].time_secs - 20.5).abs() < 0.01);
        assert!((data.lines[2].time_secs - 62.5).abs() < 0.01);
        assert!((data.lines[0].end_secs.unwrap() - 20.5).abs() < 0.01);
    }

    #[test]
    fn test_parse_yrc_word_timing_and_translation() {
        let yrc = concat!(
            "{\"t\":0,\"c\":[{\"tx\":\"作词: 测试\"}]}\n",
            "[12000,2400](12000,600,0)Hello (12600,900,0)World(13500,900,0)!\n",
            "[18500,1500](18500,500,0)你(19000,1000,0)好(yeah)\n"
        );
        let ytlrc = "[00:12.10]你好世界！\n[00:18.40]你好\n";
        let data = parse_lyric_bundle(300, "", None, None, Some(yrc), Some(ytlrc), None, false);

        assert!(!data.instrumental);
        assert!(data.has_word_timing);
        assert!(data.has_translation);
        assert_eq!(data.lines.len(), 2);

        assert_eq!(data.lines[0].text, "Hello World!");
        assert_eq!(data.lines[0].words.len(), 3);
        assert_eq!(data.lines[0].words[0].text, "Hello ");
        assert!((data.lines[0].words[0].start_secs - 12.0).abs() < 0.001);
        assert!((data.lines[0].words[0].duration_secs - 0.6).abs() < 0.001);
        assert_eq!(data.lines[0].translation.as_deref(), Some("你好世界！"));

        // 歌词正文中的普通括号 (yeah) 不会被误识别为时间戳
        assert_eq!(data.lines[1].text, "你好(yeah)");
        assert_eq!(data.lines[1].words.len(), 2);
        assert_eq!(data.lines[1].words[1].text, "好(yeah)");
    }

    #[test]
    fn test_yrc_falls_back_to_lrc_when_empty() {
        let lrc = "[00:05.00]Fallback line\n";
        let data = parse_lyric_bundle(400, lrc, None, None, Some("{\"t\":0,\"c\":[]}\n"), None, None, false);
        assert!(!data.has_word_timing);
        assert_eq!(data.lines.len(), 1);
        assert_eq!(data.lines[0].text, "Fallback line");
    }

    #[test]
    fn test_instrumental_detection() {
        let data = parse_lrc_bundle(200, "", None, None, true);
        assert!(data.instrumental);
        assert!(data.lines.is_empty());
    }

    #[test]
    fn test_rejects_non_finite_timestamps() {
        let lrc = "[NaN:00]bad1\n[00:inf]bad2\n[00:10.00]good\n";
        let data = parse_lrc_bundle(500, lrc, None, None, false);
        assert_eq!(data.lines.len(), 1);
        assert_eq!(data.lines[0].text, "good");

        let yrc = "[NaN,1000](NaN,500,0)bad\n[1000,1000](1000,500,0)ok\n";
        let ydata = parse_lyric_bundle(501, "", None, None, Some(yrc), None, None, false);
        assert_eq!(ydata.lines.len(), 1);
        assert_eq!(ydata.lines[0].text, "ok");
    }
}
