use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::UnixStream;
use tokio::process::{Child, Command};
use tokio::sync::{mpsc, Mutex};
use tracing::{debug, info, warn};

use crate::error::AppError;

#[derive(Debug, Clone, PartialEq)]
pub enum MpvEvent {
    TimePos(f64),
    Duration(f64),
    Pause(bool),
    AudioParams { sample_rate: Option<u32> },
    Buffering(bool),
    FileLoaded,
    EndFile { reason: String },
    ProcessExited,
}

pub struct MpvIpc {
    socket_path: PathBuf,
    child: Arc<Mutex<Option<Child>>>,
    cmd_tx: mpsc::UnboundedSender<String>,
}

impl MpvIpc {
    pub async fn spawn() -> Result<(Self, mpsc::UnboundedReceiver<MpvEvent>), AppError> {
        cleanup_orphan_mpv_sockets();

        let runtime_dir = std::env::var("XDG_RUNTIME_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from("/tmp"));
        let socket_path = runtime_dir.join(format!("cloudlite-mpv-{}.sock", std::process::id()));
        if socket_path.exists() {
            let _ = std::fs::remove_file(&socket_path);
        }

        let ipc_arg = format!("--input-ipc-server={}", socket_path.display());
        let mut cmd = Command::new("mpv");
        cmd.args([
            "--no-config",
            "--load-scripts=no",
            "--ytdl=no",
            "--access-references=no",
            "--idle=yes",
            "--no-video",
            "--audio-display=no",
            "--no-sub",
            "--vd=-lavc:magicyuv",
            "--demuxer-lavf-o=codec_whitelist=\"mp3,mp3float,mp2,mp2float,flac,aac,aac_fixed,aac_latm,opus,vorbis,alac,ape,wavpack,eac3,ac3,wmav2,pcm_s16le,pcm_s24le,pcm_s32le,pcm_f32le,pcm_u8,pcm_s16be,pcm_s24be\",protocol_whitelist=\"http,https,httpproxy,tcp,tls,crypto\"",
            "--stream-lavf-o=protocol_whitelist=\"http,https,httpproxy,tcp,tls,crypto\"",
            "--no-terminal",
            "--really-quiet",
            "--cache=yes",
            "--demuxer-max-bytes=12MiB",
            "--demuxer-max-back-bytes=4MiB",
            "--http-header-fields=Referer: https://music.163.com/",
            &ipc_arg,
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);

        #[cfg(target_os = "linux")]
        {
            let parent_pid = std::process::id() as libc::pid_t;
            unsafe {
                cmd.pre_exec(move || {
                    libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM);
                    if libc::getppid() != parent_pid {
                        std::process::exit(0);
                    }
                    Ok(())
                });
            }
        }

        let child = cmd
            .spawn()
            .map_err(|e| AppError::Player(format!("启动 mpv 失败，请确认已安装 mpv: {e}")))?;

        let mut stream = None;
        for _ in 0..60 {
            if socket_path.exists() {
                if let Ok(s) = UnixStream::connect(&socket_path).await {
                    stream = Some(s);
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        let stream = stream.ok_or_else(|| {
            AppError::Player("连接 mpv IPC socket 超时".to_string())
        })?;

        let (reader, mut writer) = stream.into_split();
        let (cmd_tx, mut cmd_rx) = mpsc::unbounded_channel::<String>();
        let (evt_tx, evt_rx) = mpsc::unbounded_channel::<MpvEvent>();

        tokio::spawn(async move {
            while let Some(line) = cmd_rx.recv().await {
                if writer.write_all(line.as_bytes()).await.is_err() {
                    break;
                }
                if writer.write_all(b"\n").await.is_err() {
                    break;
                }
            }
        });

        tokio::spawn(async move {
            let mut lines = BufReader::new(reader).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if let Some(evt) = parse_mpv_ipc_line(&line) {
                    if evt_tx.send(evt).is_err() {
                        break;
                    }
                }
            }
            let _ = evt_tx.send(MpvEvent::ProcessExited);
        });

        let ipc = Self {
            socket_path,
            child: Arc::new(Mutex::new(Some(child))),
            cmd_tx,
        };

        // 订阅核心播放属性
        ipc.observe_property(1, "time-pos")?;
        ipc.observe_property(2, "duration")?;
        ipc.observe_property(3, "pause")?;
        ipc.observe_property(4, "audio-params")?;
        ipc.observe_property(5, "paused-for-cache")?;

        info!("mpv IPC 引擎已启动");
        Ok((ipc, evt_rx))
    }

    fn send_command(&self, command: Value) -> Result<(), AppError> {
        let payload = json!({ "command": command }).to_string();
        debug!("mpv <- {payload}");
        self.cmd_tx
            .send(payload)
            .map_err(|_| AppError::Player("mpv IPC 写入通道已关闭".to_string()))
    }

    fn observe_property(&self, id: u64, name: &str) -> Result<(), AppError> {
        self.send_command(json!(["observe_property", id, name]))
    }

    pub fn load_url(&self, url: &str) -> Result<(), AppError> {
        if !url.starts_with("http://") && !url.starts_with("https://") {
            return Err(AppError::InvalidInput(
                "仅允许播放 HTTP/HTTPS 音频流".to_string(),
            ));
        }
        self.send_command(json!(["loadfile", url, "replace"]))
    }

    pub fn set_pause(&self, paused: bool) -> Result<(), AppError> {
        self.send_command(json!(["set_property", "pause", paused]))
    }

    pub fn seek_absolute(&self, position_secs: f64) -> Result<(), AppError> {
        self.send_command(json!(["seek", position_secs.max(0.0), "absolute"]))
    }

    pub fn set_volume(&self, volume: u8) -> Result<(), AppError> {
        self.send_command(json!(["set_property", "volume", volume.min(100) as f64]))
    }

    pub fn stop(&self) -> Result<(), AppError> {
        self.send_command(json!(["stop"]))
    }

    pub async fn shutdown(&self) {
        let _ = self.send_command(json!(["quit"]));
        if let Some(mut child) = self.child.lock().await.take() {
            let _ = tokio::time::timeout(Duration::from_millis(500), child.wait()).await;
            let _ = child.kill().await;
        }
        if self.socket_path.exists() {
            if let Err(e) = std::fs::remove_file(&self.socket_path) {
                warn!("清理 mpv socket 失败: {e}");
            }
        }
    }
}

impl Drop for MpvIpc {
    fn drop(&mut self) {
        let _ = self.cmd_tx.send(json!({ "command": ["quit"] }).to_string());
        if self.socket_path.exists() {
            let _ = std::fs::remove_file(&self.socket_path);
        }
    }
}

/// 清理因热重启或异常退出遗留的孤儿 mpv 进程与 socket 文件
pub fn cleanup_orphan_mpv_sockets() {
    let runtime_dir = std::env::var("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("/tmp"));
    let Ok(entries) = std::fs::read_dir(&runtime_dir) else {
        return;
    };
    let current_pid = std::process::id();
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let Some(pid_str) = name
            .strip_prefix("cloudlite-mpv-")
            .and_then(|s| s.strip_suffix(".sock"))
        else {
            continue;
        };
        let Ok(pid) = pid_str.parse::<u32>() else {
            continue;
        };
        if pid == current_pid {
            continue;
        }
        let proc_path = PathBuf::from(format!("/proc/{pid}"));
        if !proc_path.exists() {
            if let Ok(mut stream) = std::os::unix::net::UnixStream::connect(&path) {
                use std::io::Write;
                let _ = stream.set_write_timeout(Some(Duration::from_millis(200)));
                let _ = stream.write_all(b"{\"command\":[\"quit\"]}\n");
            }
            let _ = std::fs::remove_file(&path);
        }
    }
}

pub fn parse_mpv_ipc_line(line: &str) -> Option<MpvEvent> {
    let val: Value = serde_json::from_str(line).ok()?;
    let event = val.get("event")?.as_str()?;
    match event {
        "property-change" => {
            let name = val.get("name")?.as_str()?;
            let data = val.get("data")?;
            match name {
                "time-pos" => data.as_f64().map(MpvEvent::TimePos),
                "duration" => data.as_f64().map(MpvEvent::Duration),
                "pause" => data.as_bool().map(MpvEvent::Pause),
                "paused-for-cache" => data.as_bool().map(MpvEvent::Buffering),
                "audio-params" => {
                    let sample_rate = data
                        .get("samplerate")
                        .and_then(|v| v.as_u64())
                        .map(|v| v as u32);
                    Some(MpvEvent::AudioParams { sample_rate })
                }
                _ => None,
            }
        }
        "file-loaded" => Some(MpvEvent::FileLoaded),
        "end-file" => {
            let reason = val
                .get("reason")
                .and_then(|v| v.as_str())
                .unwrap_or("unknown")
                .to_string();
            Some(MpvEvent::EndFile { reason })
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_mpv_events() {
        assert_eq!(
            parse_mpv_ipc_line(r#"{"event":"property-change","id":1,"name":"time-pos","data":12.5}"#),
            Some(MpvEvent::TimePos(12.5))
        );
        assert_eq!(
            parse_mpv_ipc_line(r#"{"event":"property-change","id":4,"name":"audio-params","data":{"samplerate":96000}}"#),
            Some(MpvEvent::AudioParams { sample_rate: Some(96000) })
        );
        assert_eq!(
            parse_mpv_ipc_line(r#"{"event":"end-file","reason":"eof"}"#),
            Some(MpvEvent::EndFile { reason: "eof".to_string() })
        );
    }
}
