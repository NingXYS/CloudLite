use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use chrono::Utc;
use keyring::Entry;
use serde::{Deserialize, Serialize};
use tracing::{info, warn};

use crate::error::AppError;
use crate::models::UserProfile;
use crate::storage::config_dir;

const KEYRING_SERVICE: &str = "cloudlite";
const KEYRING_USER: &str = "netease_session";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionCredentials {
    pub cookies: HashMap<String, String>,
    pub saved_at: i64,
    #[serde(default)]
    pub user: Option<UserProfile>,
}

fn fallback_path() -> PathBuf {
    config_dir().join("session.json")
}

pub fn save_credentials(
    cookies: &HashMap<String, String>,
    user: Option<UserProfile>,
) -> Result<(), AppError> {
    let payload = SessionCredentials {
        cookies: cookies.clone(),
        saved_at: Utc::now().timestamp(),
        user,
    };
    let json = serde_json::to_string(&payload)
        .map_err(|e| AppError::Storage(format!("序列化登录凭证失败: {e}")))?;

    match Entry::new(KEYRING_SERVICE, KEYRING_USER) {
        Ok(entry) => match entry.set_password(&json) {
            Ok(()) => {
                // 清理可能存在的旧降级文件
                let _ = fs::remove_file(fallback_path());
                info!("已将登录凭证安全保存至系统密钥环");
                return Ok(());
            }
            Err(e) => {
                warn!("系统密钥环写入失败，降级为 0600 私有文件存储: {e}");
            }
        },
        Err(e) => {
            warn!("无法访问系统密钥环，降级为 0600 私有文件存储: {e}");
        }
    }

    save_fallback_file(&json)
}

pub fn load_credentials() -> Result<Option<SessionCredentials>, AppError> {
    if let Ok(entry) = Entry::new(KEYRING_SERVICE, KEYRING_USER) {
        match entry.get_password() {
            Ok(json) => {
                if let Ok(creds) = serde_json::from_str::<SessionCredentials>(&json) {
                    return Ok(Some(creds));
                }
            }
            Err(keyring::Error::NoEntry) => {}
            Err(e) => {
                warn!("读取系统密钥环失败，尝试读取降级文件: {e}");
            }
        }
    }

    let path = fallback_path();
    if !path.exists() {
        return Ok(None);
    }
    let json = fs::read_to_string(&path)
        .map_err(|e| AppError::Storage(format!("读取本地凭证文件失败: {e}")))?;
    let creds = serde_json::from_str::<SessionCredentials>(&json)
        .map_err(|e| AppError::Storage(format!("解析本地凭证文件失败: {e}")))?;
    Ok(Some(creds))
}

pub fn clear_credentials() -> Result<(), AppError> {
    if let Ok(entry) = Entry::new(KEYRING_SERVICE, KEYRING_USER) {
        let _ = entry.delete_credential();
    }
    let path = fallback_path();
    if path.exists() {
        fs::remove_file(&path)
            .map_err(|e| AppError::Storage(format!("删除本地凭证文件失败: {e}")))?;
    }
    Ok(())
}

fn save_fallback_file(json: &str) -> Result<(), AppError> {
    let dir = config_dir();
    fs::create_dir_all(&dir)
        .map_err(|e| AppError::Storage(format!("创建配置目录失败: {e}")))?;
    let path = fallback_path();
    fs::write(&path, json)
        .map_err(|e| AppError::Storage(format!("写入凭证文件失败: {e}")))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = fs::Permissions::from_mode(0o600);
        fs::set_permissions(&path, perms)
            .map_err(|e| AppError::Storage(format!("设置凭证文件 0600 权限失败: {e}")))?;
    }

    Ok(())
}
