use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::models::{RecentPlayItem, Track};
use crate::storage::config_dir;

const MAX_RECENT_PLAYS: usize = 300;

static RECENT_IO_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn io_lock() -> &'static Mutex<()> {
    RECENT_IO_LOCK.get_or_init(|| Mutex::new(()))
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct RecentPlaysFile {
    #[serde(default)]
    cleared_before_ms: i64,
    #[serde(default)]
    items: Vec<RecentPlayItem>,
}

fn recent_plays_path(uid: u64) -> PathBuf {
    config_dir().join(format!("recent_plays_{uid}.json"))
}

fn read_file(path: &Path) -> RecentPlaysFile {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn write_file(path: &Path, data: &RecentPlaysFile) {
    let Some(dir) = path.parent() else {
        return;
    };
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let Ok(json) = serde_json::to_string(data) else {
        return;
    };
    let tmp = path.with_extension("json.tmp");
    if fs::write(&tmp, json).is_ok() {
        if fs::rename(&tmp, path).is_err() {
            let _ = fs::remove_file(&tmp);
        }
    }
}

fn merge_items(
    existing: Vec<RecentPlayItem>,
    incoming: Vec<RecentPlayItem>,
    cleared_before_ms: i64,
) -> Vec<RecentPlayItem> {
    let mut map: HashMap<u64, RecentPlayItem> = HashMap::new();

    for item in existing.into_iter().chain(incoming.into_iter()) {
        if item.track.id == 0 {
            continue;
        }
        if cleared_before_ms > 0 && item.played_at_ms > 0 && item.played_at_ms <= cleared_before_ms {
            continue;
        }
        map.entry(item.track.id)
            .and_modify(|cur| {
                if item.played_at_ms >= cur.played_at_ms {
                    let prev_cover = std::mem::take(&mut cur.track.cover_url);
                    *cur = item.clone();
                    if cur.track.cover_url.is_empty() {
                        cur.track.cover_url = prev_cover;
                    }
                } else if cur.track.cover_url.is_empty() && !item.track.cover_url.is_empty() {
                    cur.track.cover_url = item.track.cover_url.clone();
                }
            })
            .or_insert(item);
    }

    let mut out: Vec<RecentPlayItem> = map.into_values().collect();
    out.sort_by(|a, b| {
        b.played_at_ms
            .cmp(&a.played_at_ms)
            .then_with(|| a.track.id.cmp(&b.track.id))
    });
    out.truncate(MAX_RECENT_PLAYS);
    out
}

pub fn load_recent_plays(uid: u64) -> Vec<RecentPlayItem> {
    let _guard = io_lock().lock().unwrap_or_else(|e| e.into_inner());
    read_file(&recent_plays_path(uid)).items
}

pub fn record_recent_play(uid: u64, track: Track) -> Vec<RecentPlayItem> {
    if track.id == 0 {
        return load_recent_plays(uid);
    }
    let _guard = io_lock().lock().unwrap_or_else(|e| e.into_inner());
    let path = recent_plays_path(uid);
    let mut file = read_file(&path);
    let now_ms = Utc::now().timestamp_millis();
    file.items.retain(|item| item.track.id != track.id);
    file.items.insert(
        0,
        RecentPlayItem {
            track,
            played_at_ms: now_ms,
        },
    );
    file.items.truncate(MAX_RECENT_PLAYS);
    write_file(&path, &file);
    file.items
}

pub fn merge_cloud_recent_plays(
    uid: u64,
    cloud_items: Vec<RecentPlayItem>,
) -> Vec<RecentPlayItem> {
    let _guard = io_lock().lock().unwrap_or_else(|e| e.into_inner());
    let path = recent_plays_path(uid);
    let mut file = read_file(&path);
    file.items = merge_items(file.items, cloud_items, file.cleared_before_ms);
    write_file(&path, &file);
    file.items
}

pub fn remove_recent_play(uid: u64, song_id: u64) -> Vec<RecentPlayItem> {
    let _guard = io_lock().lock().unwrap_or_else(|e| e.into_inner());
    let path = recent_plays_path(uid);
    let mut file = read_file(&path);
    file.items.retain(|item| item.track.id != song_id);
    write_file(&path, &file);
    file.items
}

pub fn clear_recent_plays(uid: u64) {
    let _guard = io_lock().lock().unwrap_or_else(|e| e.into_inner());
    let path = recent_plays_path(uid);
    let file = RecentPlaysFile {
        cleared_before_ms: Utc::now().timestamp_millis(),
        items: Vec::new(),
    };
    write_file(&path, &file);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_track(id: u64, name: &str, cover: &str) -> Track {
        Track {
            id,
            name: name.to_string(),
            artists: vec!["Artist".to_string()],
            artist_ids: vec![1],
            album: "Album".to_string(),
            album_id: Some(10),
            cover_url: cover.to_string(),
            duration_ms: 200_000,
            fee: 0,
            available: true,
            max_quality: Some("lossless".to_string()),
        }
    }

    #[test]
    fn test_merge_items_dedup_sort_and_cleared_cutoff() {
        let local = vec![
            RecentPlayItem {
                track: sample_track(1, "Song A", "https://cover/a.jpg"),
                played_at_ms: 2000,
            },
            RecentPlayItem {
                track: sample_track(2, "Song B", ""),
                played_at_ms: 1500,
            },
        ];
        let cloud = vec![
            RecentPlayItem {
                track: sample_track(1, "Song A", ""),
                played_at_ms: 1000,
            },
            RecentPlayItem {
                track: sample_track(2, "Song B", "https://cover/b.jpg"),
                played_at_ms: 2500,
            },
            RecentPlayItem {
                track: sample_track(3, "Old Song", "https://cover/c.jpg"),
                played_at_ms: 900,
            },
        ];

        let merged = merge_items(local, cloud, 1000);
        assert_eq!(merged.len(), 2);
        assert_eq!(merged[0].track.id, 2);
        assert_eq!(merged[0].played_at_ms, 2500);
        assert_eq!(merged[0].track.cover_url, "https://cover/b.jpg");
        assert_eq!(merged[1].track.id, 1);
        assert_eq!(merged[1].played_at_ms, 2000);
        assert_eq!(merged[1].track.cover_url, "https://cover/a.jpg");
    }
}
