use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("协议请求失败: {0}")]
    Protocol(String),

    #[error("未登录或登录态已过期")]
    AuthRequired,

    #[error("本地存储失败: {0}")]
    Storage(String),

    #[error("播放器引擎错误: {0}")]
    Player(String),

    #[error("IO 错误: {0}")]
    Io(#[from] std::io::Error),

    #[error("无效参数: {0}")]
    InvalidInput(String),

    #[error("桌面平台错误: {0}")]
    Platform(String),
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            AppError::Protocol(_) => "PROTOCOL_ERROR",
            AppError::AuthRequired => "AUTH_REQUIRED",
            AppError::Storage(_) => "STORAGE_ERROR",
            AppError::Player(_) => "PLAYER_ERROR",
            AppError::Io(_) => "IO_ERROR",
            AppError::InvalidInput(_) => "INVALID_INPUT",
            AppError::Platform(_) => "PLATFORM_ERROR",
        }
    }
}

#[derive(Debug, Serialize)]
struct SerializedError {
    code: &'static str,
    message: String,
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        SerializedError {
            code: self.code(),
            message: self.to_string(),
        }
        .serialize(serializer)
    }
}
