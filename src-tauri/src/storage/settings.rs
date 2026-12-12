use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use tracing::warn;

use crate::error::AppError;
use crate::models::{PlayMode, QualityLevel};
use crate::storage::config_dir;

static SETTINGS_STATE: OnceLock<Mutex<Option<AppSettings>>> = OnceLock::new();
static SETTINGS_TMP_SEQ: AtomicUsize = AtomicUsize::new(0);

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrayDisplayMode {
    Lyric,
    Title,
    Hidden,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub preferred_quality: QualityLevel,
    pub volume: u8,
    pub play_mode: PlayMode,
    #[serde(default = "default_true")]
    pub tray_show_title: bool,
    #[serde(default)]
    pub tray_display_mode: Option<TrayDisplayMode>,
    #[serde(default)]
    pub tray_lyric_translation: bool,
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
}

impl AppSettings {
    pub fn resolved_tray_display_mode(&self) -> TrayDisplayMode {
        self.tray_display_mode.unwrap_or(if self.tray_show_title {
            TrayDisplayMode::Lyric
        } else {
            TrayDisplayMode::Hidden
        })
    }
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            preferred_quality: QualityLevel::Lossless,
            volume: 80,
            play_mode: PlayMode::Sequence,
            tray_show_title: true,
            tray_display_mode: Some(TrayDisplayMode::Lyric),
            tray_lyric_translation: false,
            close_to_tray: true,
        }
    }
}

fn settings_path() -> PathBuf {
    config_dir().join("settings.json")
}

fn load_settings_from_disk() -> AppSettings {
    let path = settings_path();
    if !path.exists() {
        return AppSettings::default();
    }
    match fs::read_to_string(&path) {
        Ok(content) => serde_json::from_str(&content).unwrap_or_else(|e| {
            warn!("解析 settings.json 失败，使用默认配置: {e}");
            AppSettings::default()
        }),
        Err(e) => {
            warn!("读取 settings.json 失败，使用默认配置: {e}");
            AppSettings::default()
        }
    }
}

pub fn load_settings() -> AppSettings {
    let lock = SETTINGS_STATE.get_or_init(|| Mutex::new(None));
    let mut guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(ref cached) = *guard {
        return cached.clone();
    }
    let loaded = load_settings_from_disk();
    *guard = Some(loaded.clone());
    loaded
}

pub fn save_settings(settings: &AppSettings) -> Result<(), AppError> {
    let dir = config_dir();
    fs::create_dir_all(&dir)
        .map_err(|e| AppError::Storage(format!("创建配置目录失败: {e}")))?;
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| AppError::Storage(format!("序列化配置失败: {e}")))?;
    let seq = SETTINGS_TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_path = dir.join(format!(".settings.{}.{seq}.tmp", std::process::id()));
    fs::write(&tmp_path, json)
        .map_err(|e| AppError::Storage(format!("写入临时 settings.json 失败: {e}")))?;
    if let Err(e) = fs::rename(&tmp_path, settings_path()) {
        let _ = fs::remove_file(&tmp_path);
        return Err(AppError::Storage(format!("原子更新 settings.json 失败: {e}")));
    }
    Ok(())
}

pub fn update_settings<F: FnOnce(&mut AppSettings)>(f: F) -> Result<AppSettings, AppError> {
    let lock = SETTINGS_STATE.get_or_init(|| Mutex::new(None));
    let mut guard = lock
        .lock()
        .map_err(|e| AppError::Storage(format!("获取配置锁失败: {e}")))?;
    let mut current = guard.clone().unwrap_or_else(load_settings_from_disk);
    f(&mut current);
    save_settings(&current)?;
    *guard = Some(current.clone());
    Ok(current)
}
