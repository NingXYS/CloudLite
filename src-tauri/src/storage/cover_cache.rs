use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime};

use md5::{Digest, Md5};
use rand::Rng;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{broadcast, Semaphore};
use tracing::{debug, info, warn};

use crate::error::AppError;
use crate::storage::cache_dir;

const MAX_IMAGE_BYTES: usize = 2 * 1024 * 1024; // 2 MB
const MAX_CONCURRENT_FETCHES: usize = 12;
const PRUNE_EVERY_N_WRITES: usize = 80;
const MAX_CACHE_FILES: usize = 2500;
const MAX_CACHE_BYTES: u64 = 160 * 1024 * 1024; // 160 MB
const TARGET_CACHE_BYTES: u64 = 120 * 1024 * 1024; // 120 MB

#[derive(Debug, Clone)]
pub struct CachedCover {
    pub bytes: Vec<u8>,
    pub mime: &'static str,
}

type InflightResult = Result<Arc<CachedCover>, String>;

static COVER_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
static FETCH_SEMAPHORE: OnceLock<Arc<Semaphore>> = OnceLock::new();
static INFLIGHT_MAP: OnceLock<Mutex<HashMap<String, broadcast::Sender<InflightResult>>>> =
    OnceLock::new();
static WRITE_COUNTER: AtomicUsize = AtomicUsize::new(0);
static LOCAL_PROXY_BASE: OnceLock<String> = OnceLock::new();

/// 返回本地封面缓存代理的基础 URL（格式：`http://127.0.0.1:<port>/c?t=<token>`）。
pub fn cover_proxy_base_url() -> Option<String> {
    LOCAL_PROXY_BASE.get().cloned()
}

/// 在仅本机可访问的 `127.0.0.1:0` 上启动极简 HTTP/1.1 封面缓存服务，
/// 彻底规避 Linux WebKitGTK 自定义 URI Scheme 异步协议在并发取消时的 WebKitWebProcess 崩溃问题。
pub fn start_local_cover_server() -> Option<String> {
    if let Some(existing) = LOCAL_PROXY_BASE.get() {
        return Some(existing.clone());
    }

    let std_listener = match std::net::TcpListener::bind("127.0.0.1:0") {
        Ok(l) => l,
        Err(e) => {
            warn!("启动本地封面缓存服务失败: {e}");
            return None;
        }
    };
    let Ok(addr) = std_listener.local_addr() else {
        return None;
    };
    if std_listener.set_nonblocking(true).is_err() {
        return None;
    }

    let mut token_bytes = [0u8; 16];
    rand::thread_rng().fill(&mut token_bytes);
    let token = hex::encode(token_bytes);
    let base_url = format!("http://127.0.0.1:{}/c?t={token}", addr.port());
    let _ = LOCAL_PROXY_BASE.set(base_url.clone());

    let expected_token = Arc::new(token);
    tauri::async_runtime::spawn(async move {
        let Ok(listener) = tokio::net::TcpListener::from_std(std_listener) else {
            warn!("转换本地封面缓存监听器失败");
            return;
        };
        info!("本地封面磁盘缓存服务已启动: http://127.0.0.1:{}", addr.port());

        loop {
            let Ok((stream, _)) = listener.accept().await else {
                continue;
            };
            let tok = Arc::clone(&expected_token);
            tokio::spawn(async move {
                handle_proxy_connection(stream, &tok).await;
            });
        }
    });

    Some(base_url)
}

async fn handle_proxy_connection(mut stream: tokio::net::TcpStream, expected_token: &str) {
    let mut buf = [0u8; 4096];
    let n = match tokio::time::timeout(Duration::from_secs(3), stream.read(&mut buf)).await {
        Ok(Ok(n)) if n > 0 => n,
        _ => return,
    };

    let req_text = String::from_utf8_lossy(&buf[..n]);
    let Some(first_line) = req_text.lines().next() else {
        return;
    };
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path_and_query = parts.next().unwrap_or("");

    if method != "GET" && method != "HEAD" {
        let _ = write_http_error(&mut stream, 405, "Method Not Allowed").await;
        return;
    }

    let full = format!("http://127.0.0.1{path_and_query}");
    let Ok(parsed) = reqwest::Url::parse(&full) else {
        let _ = write_http_error(&mut stream, 400, "Bad Request").await;
        return;
    };
    if parsed.path() != "/c" {
        let _ = write_http_error(&mut stream, 404, "Not Found").await;
        return;
    }

    let mut req_token: Option<String> = None;
    let mut target_url: Option<String> = None;
    for (k, v) in parsed.query_pairs() {
        if k == "t" {
            req_token = Some(v.into_owned());
        } else if k == "u" {
            target_url = Some(v.into_owned());
        }
    }

    if req_token.as_deref() != Some(expected_token) {
        let _ = write_http_error(&mut stream, 403, "Forbidden").await;
        return;
    }

    let Some(url) = target_url else {
        let _ = write_http_error(&mut stream, 400, "Missing u").await;
        return;
    };

    match fetch_or_load(&url).await {
        Ok(cover) => {
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: public, max-age=31536000, immutable\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n",
                cover.mime,
                cover.bytes.len()
            );
            if stream.write_all(header.as_bytes()).await.is_ok() && method == "GET" {
                let _ = stream.write_all(&cover.bytes).await;
            }
            let _ = stream.shutdown().await;
        }
        Err(_) => {
            let _ = write_http_error(&mut stream, 502, "Bad Gateway").await;
        }
    }
}

async fn write_http_error(
    stream: &mut tokio::net::TcpStream,
    code: u16,
    reason: &str,
) -> std::io::Result<()> {
    let resp = format!(
        "HTTP/1.1 {code} {reason}\r\nContent-Length: 0\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(resp.as_bytes()).await?;
    let _ = stream.shutdown().await;
    Ok(())
}

fn covers_dir() -> PathBuf {
    cache_dir().join("covers")
}

fn cover_client() -> &'static reqwest::Client {
    COVER_CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(10))
            .pool_max_idle_per_host(16)
            .tcp_nodelay(true)
            .user_agent("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 CloudLite/0.1")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    })
}

fn fetch_semaphore() -> Arc<Semaphore> {
    Arc::clone(FETCH_SEMAPHORE.get_or_init(|| Arc::new(Semaphore::new(MAX_CONCURRENT_FETCHES))))
}

fn inflight_map() -> &'static Mutex<HashMap<String, broadcast::Sender<InflightResult>>> {
    INFLIGHT_MAP.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn validate_and_normalize_url(raw_url: &str) -> Result<reqwest::Url, AppError> {
    let mut parsed = reqwest::Url::parse(raw_url.trim())
        .map_err(|_| AppError::InvalidInput("无效的封面 URL".to_string()))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(AppError::InvalidInput("不支持的 URL 协议".to_string()));
    }
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    if !host.ends_with(".music.126.net") && !host.ends_with(".126.net") {
        return Err(AppError::InvalidInput("不允许的封面域名".to_string()));
    }
    if parsed.scheme() == "http" && host.ends_with(".music.126.net") {
        let _ = parsed.set_scheme("https");
    }
    Ok(parsed)
}

pub fn detect_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() < 4 {
        return None;
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("image/jpeg");
    }
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some("image/png");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return Some("image/gif");
    }
    None
}

fn cache_key_for_url(normalized_url: &str) -> String {
    let mut hasher = Md5::new();
    hasher.update(normalized_url.as_bytes());
    hex::encode(hasher.finalize())
}

fn cache_path_for_key(key: &str) -> PathBuf {
    covers_dir().join(format!("{key}.bin"))
}

/// 优先从本地磁盘缓存毫秒级读取封面；未命中时通过共享 HTTP/2 连接池与并发去重拉取并落盘。
pub async fn fetch_or_load(raw_url: &str) -> Result<Arc<CachedCover>, AppError> {
    let parsed = validate_and_normalize_url(raw_url)?;
    let normalized = parsed.as_str().to_string();
    let key = cache_key_for_url(&normalized);
    let path = cache_path_for_key(&key);

    // 1. 本地磁盘缓存快路径
    if let Ok(bytes) = tokio::fs::read(&path).await {
        if !bytes.is_empty() && bytes.len() <= MAX_IMAGE_BYTES {
            if let Some(mime) = detect_mime(&bytes) {
                return Ok(Arc::new(CachedCover { bytes, mime }));
            }
        }
        let _ = tokio::fs::remove_file(&path).await;
    }

    // 2. 并发请求去重：若同一封面正在下载，直接订阅其结果
    let (tx_opt, mut rx_opt) = {
        let mut map = inflight_map()
            .lock()
            .map_err(|_| AppError::Protocol("封面缓存锁异常".to_string()))?;
        if let Some(existing_tx) = map.get(&key) {
            (None, Some(existing_tx.subscribe()))
        } else {
            let (tx, _) = broadcast::channel(8);
            map.insert(key.clone(), tx.clone());
            (Some(tx), None)
        }
    };

    if let Some(ref mut rx) = rx_opt {
        return match rx.recv().await {
            Ok(Ok(cover)) => Ok(cover),
            Ok(Err(msg)) => Err(AppError::Protocol(msg)),
            Err(_) => Err(AppError::Protocol("等待封面并发下载结果失败".to_string())),
        };
    }

    let tx = tx_opt.expect("inflight sender must exist");
    let fetch_res = download_and_cache(parsed, &key, &path).await;

    if let Ok(mut map) = inflight_map().lock() {
        map.remove(&key);
    }

    match fetch_res {
        Ok(cover) => {
            let _ = tx.send(Ok(Arc::clone(&cover)));
            Ok(cover)
        }
        Err(err) => {
            let _ = tx.send(Err(err.to_string()));
            Err(err)
        }
    }
}

async fn download_and_cache(
    parsed: reqwest::Url,
    key: &str,
    path: &PathBuf,
) -> Result<Arc<CachedCover>, AppError> {
    let sem = fetch_semaphore();
    let _permit = sem
        .acquire_owned()
        .await
        .map_err(|_| AppError::Protocol("获取封面并发许可失败".to_string()))?;

    // 获取许可后再复查一次磁盘，防止刚被前一批写入
    if let Ok(bytes) = tokio::fs::read(path).await {
        if !bytes.is_empty() && bytes.len() <= MAX_IMAGE_BYTES {
            if let Some(mime) = detect_mime(&bytes) {
                return Ok(Arc::new(CachedCover { bytes, mime }));
            }
        }
    }

    let mut last_err = String::new();
    let mut candidates = vec![parsed.clone()];
    if parsed.scheme() == "https" {
        let mut http_fallback = parsed.clone();
        if http_fallback.set_scheme("http").is_ok() {
            candidates.push(http_fallback);
        }
    }

    for (idx, url) in candidates.into_iter().enumerate() {
        match fetch_once(url).await {
            Ok(cover) => {
                persist_cover_async(key.to_string(), path.clone(), cover.bytes.clone());
                return Ok(Arc::new(cover));
            }
            Err(e) => {
                last_err = e.to_string();
                if idx == 0 {
                    debug!("封面 HTTPS 拉取失败，尝试回退重试: {last_err}");
                }
            }
        }
    }

    Err(AppError::Protocol(format!("拉取封面失败: {last_err}")))
}

async fn fetch_once(url: reqwest::Url) -> Result<CachedCover, AppError> {
    let resp = cover_client()
        .get(url)
        .header(reqwest::header::REFERER, "https://music.163.com/")
        .send()
        .await
        .map_err(|e| AppError::Protocol(format!("网络请求失败: {e}")))?;

    if !resp.status().is_success() {
        return Err(AppError::Protocol(format!("状态码异常: {}", resp.status())));
    }

    let header_mime = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(';').next().unwrap_or("").trim().to_ascii_lowercase());

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| AppError::Protocol(format!("读取响应失败: {e}")))?
        .to_vec();

    if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES {
        return Err(AppError::InvalidInput("封面体积超出允许范围".to_string()));
    }

    let mime = detect_mime(&bytes).or_else(|| match header_mime.as_deref() {
        Some("image/jpeg") | Some("image/jpg") => Some("image/jpeg"),
        Some("image/png") => Some("image/png"),
        Some("image/webp") => Some("image/webp"),
        Some("image/gif") => Some("image/gif"),
        _ => None,
    });

    let Some(mime) = mime else {
        return Err(AppError::InvalidInput("响应不是有效的图片格式".to_string()));
    };

    Ok(CachedCover { bytes, mime })
}

fn persist_cover_async(key: String, path: PathBuf, bytes: Vec<u8>) {
    tokio::spawn(async move {
        let dir = covers_dir();
        if tokio::fs::create_dir_all(&dir).await.is_err() {
            return;
        }
        let tmp_path = dir.join(format!("{key}.{}.tmp", std::process::id()));
        if tokio::fs::write(&tmp_path, &bytes).await.is_ok() {
            let _ = tokio::fs::rename(&tmp_path, &path).await;
        } else {
            let _ = tokio::fs::remove_file(&tmp_path).await;
        }

        let count = WRITE_COUNTER.fetch_add(1, Ordering::Relaxed) + 1;
        if count % PRUNE_EVERY_N_WRITES == 0 {
            let _ = tokio::task::spawn_blocking(prune_cover_cache_blocking).await;
        }
    });
}

fn prune_cover_cache_blocking() {
    let dir = covers_dir();
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return;
    };

    let mut files: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
    let mut total_bytes: u64 = 0;

    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("bin") {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            let len = meta.len();
            let modified = meta.modified().unwrap_or(SystemTime::UNIX_EPOCH);
            total_bytes = total_bytes.saturating_add(len);
            files.push((path, len, modified));
        }
    }

    if files.len() <= MAX_CACHE_FILES && total_bytes <= MAX_CACHE_BYTES {
        return;
    }

    // 按修改时间从旧到新清理至目标上限
    files.sort_by_key(|(_, _, mtime)| *mtime);
    let mut remaining_files = files.len();
    for (path, len, _) in files {
        if remaining_files <= MAX_CACHE_FILES && total_bytes <= TARGET_CACHE_BYTES {
            break;
        }
        if std::fs::remove_file(&path).is_ok() {
            remaining_files = remaining_files.saturating_sub(1);
            total_bytes = total_bytes.saturating_sub(len);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_validate_and_normalize_url() {
        let u = validate_and_normalize_url("http://p1.music.126.net/abc/def.jpg?param=320y320")
            .expect("网易云图片域名应通过校验");
        assert_eq!(
            u.as_str(),
            "https://p1.music.126.net/abc/def.jpg?param=320y320"
        );
        assert!(validate_and_normalize_url("https://evil.example.com/a.jpg").is_err());
        assert!(validate_and_normalize_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn test_detect_mime_signatures() {
        assert_eq!(detect_mime(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(
            detect_mime(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00]),
            Some("image/png")
        );
        assert_eq!(detect_mime(b"RIFF1234WEBPxxxx"), Some("image/webp"));
        assert_eq!(detect_mime(b"GIF89a\x01\x00"), Some("image/gif"));
        assert_eq!(detect_mime(b"<html>not an image</html>"), None);
    }
}
