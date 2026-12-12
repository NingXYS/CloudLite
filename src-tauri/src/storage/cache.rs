use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::SystemTime;

use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::models::{
    DailyRecommendResult, LyricData, PlaylistDetail, PlaylistSummary, Track, TrackWaveform,
};
use crate::storage::cache_dir;

const PLAYLIST_CACHE_TTL_SECS: i64 = 2 * 3600; // 2 小时（支持手动刷新覆盖）
const PLAYLIST_PREVIEW_CACHE_TTL_SECS: i64 = 6 * 3600; // 6 小时
const LYRIC_CACHE_TTL_SECS: i64 = 7 * 24 * 3600; // 7 天
const PRUNE_EVERY_N_WRITES: usize = 40;
const MAX_LYRIC_FILES: usize = 600;
const MAX_WAVEFORM_FILES: usize = 400;
const MAX_PLAYLIST_JSON_FILES: usize = 150;

static CACHE_TMP_SEQ: AtomicUsize = AtomicUsize::new(0);
static CACHE_WRITE_COUNTER: AtomicUsize = AtomicUsize::new(0);
static CACHE_PRUNE_RUNNING: AtomicBool = AtomicBool::new(false);

fn atomic_write_string(path: &Path, content: &str) {
    let Some(parent) = path.parent() else {
        return;
    };
    if fs::create_dir_all(parent).is_err() {
        return;
    }
    let stem = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("cache");
    let seq = CACHE_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_path = parent.join(format!(".{stem}.{}.{seq}.tmp", std::process::id()));
    if fs::write(&tmp_path, content).is_ok() {
        if fs::rename(&tmp_path, path).is_err() {
            let _ = fs::remove_file(&tmp_path);
        }
    } else {
        let _ = fs::remove_file(&tmp_path);
    }
}

fn maybe_prune_caches() {
    let count = CACHE_WRITE_COUNTER.fetch_add(1, Ordering::Relaxed) + 1;
    if !count.is_multiple_of(PRUNE_EVERY_N_WRITES) {
        return;
    }
    if CACHE_PRUNE_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::Relaxed)
        .is_err()
    {
        return;
    }
    prune_dir_by_mtime(&cache_dir().join("lyrics"), None, MAX_LYRIC_FILES);
    prune_dir_by_mtime(&cache_dir().join("waveforms"), None, MAX_WAVEFORM_FILES);
    prune_dir_by_mtime(&cache_dir(), Some("playlist_"), MAX_PLAYLIST_JSON_FILES);
    CACHE_PRUNE_RUNNING.store(false, Ordering::SeqCst);
}

fn prune_dir_by_mtime(dir: &Path, name_prefix: Option<&str>, max_files: usize) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(PathBuf, SystemTime)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if !name.ends_with(".json") {
            continue;
        }
        if let Some(prefix) = name_prefix {
            if !name.starts_with(prefix) {
                continue;
            }
        }
        let mtime = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .unwrap_or(SystemTime::UNIX_EPOCH);
        files.push((path, mtime));
    }
    if files.len() <= max_files {
        return;
    }
    files.sort_by_key(|(_, mtime)| *mtime);
    let remove_count = files.len().saturating_sub(max_files);
    for (path, _) in files.into_iter().take(remove_count) {
        let _ = fs::remove_file(path);
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct CachedPlaylists {
    updated_at: i64,
    playlists: Vec<PlaylistSummary>,
}

fn playlists_path(uid: u64) -> PathBuf {
    cache_dir().join(format!("playlists_{uid}.json"))
}

fn playlist_detail_path(playlist_id: u64) -> PathBuf {
    cache_dir().join(format!("playlist_{playlist_id}.json"))
}

fn playlist_preview_path(playlist_id: u64) -> PathBuf {
    cache_dir().join(format!("playlist_preview_{playlist_id}.json"))
}

#[derive(Debug, Serialize, Deserialize)]
struct CachedPlaylistPreview {
    updated_at: i64,
    tracks: Vec<Track>,
}

pub fn load_playlists_cache(uid: u64) -> Option<Vec<PlaylistSummary>> {
    let path = playlists_path(uid);
    let content = fs::read_to_string(path).ok()?;
    let cached: CachedPlaylists = serde_json::from_str(&content).ok()?;
    if Utc::now().timestamp() - cached.updated_at > PLAYLIST_CACHE_TTL_SECS {
        return None;
    }
    Some(cached.playlists)
}

pub fn load_playlists_cache_stale(uid: u64) -> Option<Vec<PlaylistSummary>> {
    let path = playlists_path(uid);
    let content = fs::read_to_string(path).ok()?;
    let cached: CachedPlaylists = serde_json::from_str(&content).ok()?;
    Some(cached.playlists)
}

pub fn invalidate_playlists_cache(uid: u64) {
    let _ = fs::remove_file(playlists_path(uid));
}

pub fn save_playlists_cache(uid: u64, playlists: &[PlaylistSummary]) {
    let payload = CachedPlaylists {
        updated_at: Utc::now().timestamp(),
        playlists: playlists.to_vec(),
    };
    if let Ok(json) = serde_json::to_string(&payload) {
        atomic_write_string(&playlists_path(uid), &json);
    }
}

pub fn load_playlist_detail_cache(playlist_id: u64) -> Option<PlaylistDetail> {
    let path = playlist_detail_path(playlist_id);
    let content = fs::read_to_string(path).ok()?;
    let detail: PlaylistDetail = serde_json::from_str(&content).ok()?;
    if Utc::now().timestamp() - detail.updated_at > PLAYLIST_CACHE_TTL_SECS {
        return None;
    }
    Some(detail)
}

pub fn load_playlist_detail_cache_stale(playlist_id: u64) -> Option<PlaylistDetail> {
    let path = playlist_detail_path(playlist_id);
    let content = fs::read_to_string(path).ok()?;
    serde_json::from_str(&content).ok()
}

pub fn invalidate_playlist_detail_cache(playlist_id: u64) {
    let _ = fs::remove_file(playlist_detail_path(playlist_id));
    invalidate_playlist_preview_cache(playlist_id);
}

pub fn load_playlist_preview_cache(playlist_id: u64) -> Option<Vec<Track>> {
    let path = playlist_preview_path(playlist_id);
    let content = fs::read_to_string(path).ok()?;
    let cached: CachedPlaylistPreview = serde_json::from_str(&content).ok()?;
    if Utc::now().timestamp() - cached.updated_at > PLAYLIST_PREVIEW_CACHE_TTL_SECS {
        return None;
    }
    Some(cached.tracks)
}

pub fn load_playlist_preview_cache_stale(playlist_id: u64) -> Option<Vec<Track>> {
    let path = playlist_preview_path(playlist_id);
    let content = fs::read_to_string(path).ok()?;
    let cached: CachedPlaylistPreview = serde_json::from_str(&content).ok()?;
    Some(cached.tracks)
}

pub fn save_playlist_preview_cache(playlist_id: u64, tracks: &[Track]) {
    let payload = CachedPlaylistPreview {
        updated_at: Utc::now().timestamp(),
        tracks: tracks.to_vec(),
    };
    if let Ok(json) = serde_json::to_string(&payload) {
        atomic_write_string(&playlist_preview_path(playlist_id), &json);
        maybe_prune_caches();
    }
}

pub fn invalidate_playlist_preview_cache(playlist_id: u64) {
    let _ = fs::remove_file(playlist_preview_path(playlist_id));
}

pub fn save_playlist_detail_cache(detail: &PlaylistDetail) {
    if let Ok(json) = serde_json::to_string(detail) {
        atomic_write_string(&playlist_detail_path(detail.summary.id), &json);
        maybe_prune_caches();
    }
}

pub fn clear_all_cache() {
    let dir = cache_dir();
    if dir.exists() {
        let _ = fs::remove_dir_all(dir);
    }
}

pub fn load_daily_recommend_cache(
    uid: u64,
    expected_day_key: &str,
) -> Option<DailyRecommendResult> {
    let path = cache_dir().join(format!("daily_recommend_{uid}.json"));
    let content = fs::read_to_string(path).ok()?;
    let cached: DailyRecommendResult = serde_json::from_str(&content).ok()?;
    if cached.day_key != expected_day_key {
        return None;
    }
    Some(cached)
}

pub fn load_daily_recommend_cache_stale(uid: u64) -> Option<DailyRecommendResult> {
    let path = cache_dir().join(format!("daily_recommend_{uid}.json"));
    let content = fs::read_to_string(path).ok()?;
    serde_json::from_str(&content).ok()
}

pub fn save_daily_recommend_cache(uid: u64, data: &DailyRecommendResult) {
    if let Ok(json) = serde_json::to_string(data) {
        atomic_write_string(&cache_dir().join(format!("daily_recommend_{uid}.json")), &json);
    }
}

const LYRIC_CACHE_VERSION: u8 = 2;

#[derive(Debug, Serialize, Deserialize)]
struct CachedLyric {
    #[serde(default)]
    version: u8,
    updated_at: i64,
    data: LyricData,
}

pub fn load_lyric_cache(song_id: u64) -> Option<LyricData> {
    let path = cache_dir().join("lyrics").join(format!("{song_id}.json"));
    let content = fs::read_to_string(path).ok()?;
    let cached: CachedLyric = serde_json::from_str(&content).ok()?;
    if cached.version < LYRIC_CACHE_VERSION {
        return None;
    }
    if Utc::now().timestamp() - cached.updated_at > LYRIC_CACHE_TTL_SECS {
        return None;
    }
    Some(cached.data)
}

pub fn save_lyric_cache(data: &LyricData) {
    let payload = CachedLyric {
        version: LYRIC_CACHE_VERSION,
        updated_at: Utc::now().timestamp(),
        data: data.clone(),
    };
    if let Ok(json) = serde_json::to_string(&payload) {
        atomic_write_string(
            &cache_dir().join("lyrics").join(format!("{}.json", data.song_id)),
            &json,
        );
        maybe_prune_caches();
    }
}

pub fn invalidate_playlist_caches() {
    let dir = cache_dir();
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
            if name.starts_with("playlist_") && name.ends_with(".json") {
                let _ = fs::remove_file(path);
            }
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
struct CachedLikedIds {
    updated_at: i64,
    ids: Vec<u64>,
}

pub fn load_liked_ids_cache(uid: u64) -> Option<Vec<u64>> {
    let path = cache_dir().join(format!("liked_ids_{uid}.json"));
    let content = fs::read_to_string(path).ok()?;
    let cached: CachedLikedIds = serde_json::from_str(&content).ok()?;
    if Utc::now().timestamp() - cached.updated_at > PLAYLIST_CACHE_TTL_SECS {
        return None;
    }
    Some(cached.ids)
}

pub fn save_liked_ids_cache(uid: u64, ids: &[u64]) {
    let payload = CachedLikedIds {
        updated_at: Utc::now().timestamp(),
        ids: ids.to_vec(),
    };
    if let Ok(json) = serde_json::to_string(&payload) {
        atomic_write_string(&cache_dir().join(format!("liked_ids_{uid}.json")), &json);
    }
}

pub fn invalidate_liked_ids_cache(uid: u64) {
    let _ = fs::remove_file(cache_dir().join(format!("liked_ids_{uid}.json")));
}

const WAVEFORM_CACHE_VERSION: u8 = 1;

#[derive(Debug, Serialize, Deserialize)]
struct CachedWaveform {
    #[serde(default)]
    version: u8,
    data: TrackWaveform,
}

pub fn load_waveform_cache(song_id: u64) -> Option<TrackWaveform> {
    let path = cache_dir().join("waveforms").join(format!("{song_id}.json"));
    let content = fs::read_to_string(path).ok()?;
    let cached: CachedWaveform = serde_json::from_str(&content).ok()?;
    if cached.version < WAVEFORM_CACHE_VERSION || cached.data.peaks.is_empty() {
        return None;
    }
    Some(cached.data)
}

pub fn save_waveform_cache(data: &TrackWaveform) {
    if data.peaks.is_empty() {
        return;
    }
    let payload = CachedWaveform {
        version: WAVEFORM_CACHE_VERSION,
        data: data.clone(),
    };
    if let Ok(json) = serde_json::to_string(&payload) {
        atomic_write_string(
            &cache_dir().join("waveforms").join(format!("{}.json", data.song_id)),
            &json,
        );
        maybe_prune_caches();
    }
}
