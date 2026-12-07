use crate::models::{LyricData, LyricLine};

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

    let lines: Vec<LyricLine> = base
        .into_iter()
        .map(|(time_secs, text)| {
            let translation = find_closest(&trans, time_secs);
            if translation.is_some() {
                has_translation = true;
            }
            let romaji = find_closest(&roma, time_secs);
            if romaji.is_some() {
                has_romaji = true;
            }
            LyricLine {
                time_secs,
                text,
                translation,
                romaji,
            }
        })
        .collect();

    let instrumental = nolyric || lines.is_empty();

    LyricData {
        song_id,
        lines,
        has_translation,
        has_romaji,
        instrumental,
    }
}

fn find_closest(list: &[(f64, String)], target: f64) -> Option<String> {
    let mut best: Option<(f64, &str)> = None;
    for (t, text) in list {
        let diff = (t - target).abs();
        if diff <= 0.25 {
            if best.is_none_or(|(b_diff, _)| diff < b_diff) {
                best = Some((diff, text.as_str()));
            }
        }
    }
    best.map(|(_, s)| s.to_string())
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
    Some(mins * 60.0 + secs)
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
        assert_eq!(data.lines.len(), 3);
        assert_eq!(data.lines[0].text, "Hello World");
        assert_eq!(data.lines[0].translation.as_deref(), Some("你好世界"));
        assert_eq!(data.lines[0].romaji.as_deref(), Some("he lou"));
        assert!((data.lines[1].time_secs - 20.5).abs() < 0.01);
        assert!((data.lines[2].time_secs - 62.5).abs() < 0.01);
    }

    #[test]
    fn test_instrumental_detection() {
        let data = parse_lrc_bundle(200, "", None, None, true);
        assert!(data.instrumental);
        assert!(data.lines.is_empty());
    }
}
