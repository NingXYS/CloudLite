use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tracing::warn;

use crate::error::AppError;
use crate::models::{PlayMode, QualityLevel};
use crate::storage::config_dir;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub preferred_quality: QualityLevel,
    pub volume: u8,
    pub play_mode: PlayMode,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            preferred_quality: QualityLevel::Lossless,
            volume: 80,
            play_mode: PlayMode::Sequence,
        }
    }
}

fn settings_path() -> PathBuf {
    config_dir().join("settings.json")
}

pub fn load_settings() -> AppSettings {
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

pub fn save_settings(settings: &AppSettings) -> Result<(), AppError> {
    let dir = config_dir();
    fs::create_dir_all(&dir)
        .map_err(|e| AppError::Storage(format!("创建配置目录失败: {e}")))?;
    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| AppError::Storage(format!("序列化配置失败: {e}")))?;
    fs::write(settings_path(), json)
        .map_err(|e| AppError::Storage(format!("写入 settings.json 失败: {e}")))?;
    Ok(())
}
