use std::path::PathBuf;

use crate::error::AppError;

#[derive(Debug, Clone, PartialEq)]
pub enum AudioBackendEvent {
    TimePos(u64, f64),
    Duration(u64, f64),
    Paused(u64, bool),
    SampleRate(u64, Option<u32>),
    Buffering(u64, bool),
    TrackReady(u64),
    EndOfStream(u64),
    StreamError(u64, String),
    Spectrum(Vec<f32>),
    DownloadCompleted(u64, PathBuf),
}

pub trait AudioBackend: Send + Sync {
    fn load_url(&self, url: &str, seq: u64) -> Result<(), AppError>;
    fn set_pause(&self, paused: bool) -> Result<(), AppError>;
    fn seek_absolute(&self, position_secs: f64) -> Result<(), AppError>;
    fn set_volume(&self, volume: u8) -> Result<(), AppError>;
    fn set_spectrum_enabled(&self, enabled: bool) -> Result<(), AppError>;
    fn stop(&self) -> Result<(), AppError>;
    fn shutdown(&self);
}
