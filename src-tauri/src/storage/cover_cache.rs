use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime};

use md5::{Digest, Md5};
use rand::Rng;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::{broadcast, Semaphore};
use tracing::{debug, info, warn};

use crate::error::AppError;
use crate::protocol::net::{self, format_reqwest_error, ClientRole};
use crate::storage::cache_dir;

const MAX_IMAGE_BYTES: usize = 2 * 1024 * 1024; // 2 MB
const MAX_CONCURRENT_FETCHES: usize = 6;
const MAX_PROXY_CONNECTIONS: usize = 64;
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

static FETCH_SEMAPHORE: OnceLock<Arc<Semaphore>> = OnceLock::new();
static PROXY_CONN_SEMAPHORE: OnceLock<Arc<Semaphore>> = OnceLock::new();
static INFLIGHT_MAP: OnceLock<Mutex<HashMap<String, broadcast::Sender<InflightResult>>>> =
    OnceLock::new();
static WRITE_COUNTER: AtomicUsize = AtomicUsize::new(0);
static TMP_SEQ: AtomicUsize = AtomicUsize::new(0);
static PRUNE_IN_PROGRESS: AtomicBool = AtomicBool::new(false);
static LOCAL_PROXY_BASE: OnceLock<String> = OnceLock::new();
static LOCAL_AUDIO_PROXY_BASE: OnceLock<String> = OnceLock::new();

/// 返回本地封面缓存代理的基础 URL（格式：`http://127.0.0.1:<port>/c?t=<token>`）。
pub fn cover_proxy_base_url() -> Option<String> {
    LOCAL_PROXY_BASE.get().cloned()
}

/// 将远程 HTTP/HTTPS 音频流包装为本地 loopback 流代理 URL，
/// 统一复用 Rust 侧的存活代理探测、VPN 开关热切换与 IPv4 直连兜底，
/// 彻底规避 GStreamer souphttpsrc 命中关闭 VPN 后残留失效系统代理（ECONNREFUSED）的问题。
pub fn audio_proxy_url(target_url: &str) -> Option<String> {
    let base = LOCAL_AUDIO_PROXY_BASE.get()?;
    let mut u = reqwest::Url::parse(base).ok()?;
    u.query_pairs_mut().append_pair("u", target_url);
    Some(u.to_string())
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
    let audio_base_url = format!("http://127.0.0.1:{}/a?t={token}", addr.port());
    let _ = LOCAL_PROXY_BASE.set(base_url.clone());
    let _ = LOCAL_AUDIO_PROXY_BASE.set(audio_base_url);

    let expected_token = Arc::new(token);
    tauri::async_runtime::spawn(async move {
        let Ok(listener) = tokio::net::TcpListener::from_std(std_listener) else {
            warn!("转换本地封面缓存监听器失败");
            return;
        };
        info!("本地封面磁盘缓存服务已启动: http://127.0.0.1:{}", addr.port());

        let conn_sem = Arc::clone(
            PROXY_CONN_SEMAPHORE.get_or_init(|| Arc::new(Semaphore::new(MAX_PROXY_CONNECTIONS))),
        );
        loop {
            let Ok(permit) = conn_sem.clone().acquire_owned().await else {
                break;
            };
            let Ok((stream, _)) = listener.accept().await else {
                drop(permit);
                continue;
            };
            let _ = stream.set_nodelay(true);
            let tok = Arc::clone(&expected_token);
            tokio::spawn(async move {
                let _permit = permit;
                handle_proxy_connection(stream, &tok).await;
            });
        }
    });

    Some(base_url)
}

async fn read_http_request_head(stream: &mut tokio::net::TcpStream) -> Option<String> {
    let mut data = Vec::with_capacity(1024);
    let mut chunk = [0u8; 2048];
    let deadline = tokio::time::Instant::now() + Duration::from_secs(3);
    while data.len() < 8192 {
        let now = tokio::time::Instant::now();
        if now >= deadline {
            break;
        }
        let n = match tokio::time::timeout(deadline - now, stream.read(&mut chunk)).await {
            Ok(Ok(n)) if n > 0 => n,
            _ => break,
        };
        data.extend_from_slice(&chunk[..n]);
        if data.windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
    }
    if data.is_empty() {
        None
    } else {
        Some(String::from_utf8_lossy(&data).into_owned())
    }
}

async fn handle_proxy_connection(mut stream: tokio::net::TcpStream, expected_token: &str) {
    let Some(req_text) = read_http_request_head(&mut stream).await else {
        return;
    };
    let mut lines = req_text.lines();
    let Some(first_line) = lines.next() else {
        return;
    };
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path_and_query = parts.next().unwrap_or("");

    let mut range_header: Option<String> = None;
    for line in lines {
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("range") {
                let v = value.trim();
                if !v.is_empty() {
                    range_header = Some(v.to_string());
                }
            }
        }
    }

    if method != "GET" && method != "HEAD" {
        let _ = write_http_error(&mut stream, 405, "Method Not Allowed").await;
        return;
    }

    let full = format!("http://127.0.0.1{path_and_query}");
    let Ok(parsed) = reqwest::Url::parse(&full) else {
        let _ = write_http_error(&mut stream, 400, "Bad Request").await;
        return;
    };
    let path = parsed.path();
    if path != "/c" && path != "/a" {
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

    if path == "/a" {
        handle_audio_proxy_stream(stream, method, &url, range_header.as_deref()).await;
        return;
    }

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
        Err(e) => {
            warn!("本地封面代理拉取失败 ({url}): {e}");
            let _ = write_http_error(&mut stream, 502, "Bad Gateway").await;
        }
    }
}

fn is_forbidden_ipv4(v4: Ipv4Addr) -> bool {
    v4.is_loopback()
        || v4.is_private()
        || v4.is_link_local()
        || v4.is_unspecified()
        || v4.is_broadcast()
        || v4.is_documentation()
}

fn is_forbidden_ipv6(v6: Ipv6Addr) -> bool {
    let seg0 = v6.segments()[0];
    let is_unique_local = (seg0 & 0xfe00) == 0xfc00;
    let is_unicast_link_local = (seg0 & 0xffc0) == 0xfe80;
    v6.is_loopback()
        || v6.is_unspecified()
        || is_unique_local
        || is_unicast_link_local
        || v6.to_ipv4_mapped().is_some_and(is_forbidden_ipv4)
}

fn is_allowed_audio_url(raw_url: &str) -> Result<reqwest::Url, AppError> {
    let parsed = reqwest::Url::parse(raw_url.trim())
        .map_err(|_| AppError::InvalidInput("无效的音频流 URL".to_string()))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(AppError::InvalidInput("不支持的音频流协议".to_string()));
    }
    let raw_host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    let host = raw_host
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(&raw_host);
    if host.is_empty() || host == "localhost" || host.ends_with(".local") {
        return Err(AppError::InvalidInput("不允许的音频流目标".to_string()));
    }
    if let Ok(ip) = host.parse::<IpAddr>() {
        let forbidden = match ip {
            IpAddr::V4(v4) => is_forbidden_ipv4(v4),
            IpAddr::V6(v6) => is_forbidden_ipv6(v6),
        };
        if forbidden {
            return Err(AppError::InvalidInput("不允许的音频流目标".to_string()));
        }
    }
    Ok(parsed)
}

/// 当本地 GStreamer 客户端主动断开连接时返回，用于在切歌/seek 时立即中断上游慢请求或读取阻塞。
async fn wait_client_closed(stream: &tokio::net::TcpStream) {
    let mut buf = [0u8; 1];
    loop {
        match stream.peek(&mut buf).await {
            Ok(0) | Err(_) => return,
            Ok(_) => {
                // 客户端未关闭且缓冲区有残留可读数据时避免忙等
                std::future::pending::<()>().await;
            }
        }
    }
}

async fn handle_audio_proxy_stream(
    mut stream: tokio::net::TcpStream,
    method: &str,
    raw_url: &str,
    range_header: Option<&str>,
) {
    let parsed = match is_allowed_audio_url(raw_url) {
        Ok(u) => u,
        Err(e) => {
            warn!("拒绝非法音频流代理请求: {e}");
            let _ = write_http_error(&mut stream, 400, "Bad Request").await;
            return;
        }
    };

    let transport_kinds = net::ordered_transport_kinds().await;
    let mut url_variants = vec![parsed.clone()];
    let mut alt = parsed.clone();
    let alt_scheme = if parsed.scheme() == "http" {
        "https"
    } else {
        "http"
    };
    if alt.set_scheme(alt_scheme).is_ok() {
        url_variants.push(alt);
    }

    let mut upstream_resp: Option<reqwest::Response> = None;
    let mut fallback_error_resp: Option<reqwest::Response> = None;
    let mut last_err = String::new();

    'outer: for (t_idx, kind) in transport_kinds.iter().enumerate() {
        for (u_idx, candidate_url) in url_variants.iter().enumerate() {
            // 主通道首次命中 VPN 关闭瞬间残留的死连接时，重置连接池后再立即重试 1 次
            let max_tries = if t_idx == 0 && u_idx == 0 { 2 } else { 1 };
            for try_idx in 0..max_tries {
                let Ok(client) = net::get_client(ClientRole::AudioStream, kind).await else {
                    break;
                };
                let mut req = if method == "HEAD" {
                    client.head(candidate_url.clone())
                } else {
                    client.get(candidate_url.clone())
                };
                req = req
                    .header(reqwest::header::REFERER, "https://music.163.com/")
                    .header(reqwest::header::ACCEPT_ENCODING, "identity");
                if let Some(range) = range_header {
                    req = req.header(reqwest::header::RANGE, range);
                }

                let send_res = tokio::select! {
                    biased;
                    _ = wait_client_closed(&stream) => {
                        return;
                    }
                    res = req.send() => res,
                };
                match send_res {
                    Ok(resp) => {
                        if resp.status().is_success() {
                            upstream_resp = Some(resp);
                            break 'outer;
                        }
                        let status = resp.status();
                        last_err =
                            format!("HTTP {status} ({}, {})", candidate_url.scheme(), kind.label());
                        debug!(
                            "音频流代理上游返回非成功状态码 (host={}, via={}): {status}",
                            parsed.host_str().unwrap_or("unknown"),
                            kind.label()
                        );
                        if fallback_error_resp.is_none() {
                            fallback_error_resp = Some(resp);
                        }
                        if matches!(status.as_u16(), 404 | 410) {
                            break 'outer;
                        }
                        break;
                    }
                    Err(e) => {
                        last_err = format!("{} ({})", format_reqwest_error(&e), kind.label());
                        if e.is_connect() || e.is_timeout() || e.is_request() {
                            net::invalidate_proxy_probe().await;
                            net::reset_client(ClientRole::AudioStream, kind).await;
                            if try_idx + 1 < max_tries {
                                tokio::select! {
                                    biased;
                                    _ = wait_client_closed(&stream) => return,
                                    _ = tokio::time::sleep(Duration::from_millis(120)) => {}
                                }
                                continue;
                            }
                        }
                        break;
                    }
                }
            }
        }
    }

    let Some(mut resp) = upstream_resp.or(fallback_error_resp) else {
        warn!(
            "音频流代理拉取失败 (host={}): {last_err}",
            parsed.host_str().unwrap_or("unknown")
        );
        let _ = write_http_error(&mut stream, 502, "Bad Gateway").await;
        return;
    };

    let status = resp.status();
    let reason = status.canonical_reason().unwrap_or("OK");
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream");
    let content_length = resp
        .headers()
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let content_range = resp
        .headers()
        .get(reqwest::header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let accept_ranges = resp
        .headers()
        .get(reqwest::header::ACCEPT_RANGES)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("bytes");

    let mut head = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nAccept-Ranges: {}\r\nConnection: close\r\n",
        status.as_u16(),
        reason,
        content_type,
        accept_ranges
    );
    if let Some(len) = content_length {
        head.push_str(&format!("Content-Length: {len}\r\n"));
    }
    if let Some(range) = content_range {
        head.push_str(&format!("Content-Range: {range}\r\n"));
    }
    head.push_str("\r\n");

    if stream.write_all(head.as_bytes()).await.is_err() {
        return;
    }

    if method == "GET" {
        loop {
            let chunk_res = tokio::select! {
                biased;
                _ = wait_client_closed(&stream) => {
                    // GStreamer 主动取消/切歌/seek 关闭连接，立即中止上游读取
                    break;
                }
                res = resp.chunk() => res,
            };
            match chunk_res {
                Ok(Some(chunk)) => {
                    if stream.write_all(&chunk).await.is_err() {
                        break;
                    }
                }
                Ok(None) => break,
                Err(e) => {
                    debug!("音频流代理读取上游分块中断: {}", format_reqwest_error(&e));
                    break;
                }
            }
        }
    }
    let _ = stream.shutdown().await;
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

enum InflightSlot {
    Leader(InflightGuard),
    Follower(broadcast::Receiver<InflightResult>),
}

struct InflightGuard {
    key: String,
    tx: broadcast::Sender<InflightResult>,
    completed: bool,
}

impl InflightGuard {
    fn finish(mut self, result: InflightResult) {
        self.completed = true;
        if let Ok(mut map) = inflight_map().lock() {
            map.remove(&self.key);
        }
        let _ = self.tx.send(result);
    }
}

impl Drop for InflightGuard {
    fn drop(&mut self) {
        if !self.completed {
            if let Ok(mut map) = inflight_map().lock() {
                map.remove(&self.key);
            }
            let _ = self.tx.send(Err("封面下载任务已取消".to_string()));
        }
    }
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

    // 2. 并发请求去重：若同一封面正在下载，直接订阅其结果；Leader 持有 RAII Guard 防止取消泄漏
    let slot = {
        let mut map = inflight_map()
            .lock()
            .map_err(|_| AppError::Protocol("封面缓存锁异常".to_string()))?;
        if let Some(existing_tx) = map.get(&key) {
            InflightSlot::Follower(existing_tx.subscribe())
        } else {
            let (tx, _) = broadcast::channel(8);
            map.insert(key.clone(), tx.clone());
            InflightSlot::Leader(InflightGuard {
                key: key.clone(),
                tx,
                completed: false,
            })
        }
    };

    match slot {
        InflightSlot::Follower(mut rx) => match rx.recv().await {
            Ok(Ok(cover)) => Ok(cover),
            Ok(Err(msg)) => Err(AppError::Protocol(msg)),
            Err(_) => Err(AppError::Protocol("等待封面并发下载结果失败".to_string())),
        },
        InflightSlot::Leader(guard) => {
            let fetch_res = download_and_cache(parsed, &key, &path).await;
            match fetch_res {
                Ok(cover) => {
                    guard.finish(Ok(Arc::clone(&cover)));
                    Ok(cover)
                }
                Err(err) => {
                    guard.finish(Err(err.to_string()));
                    Err(err)
                }
            }
        }
    }
}

async fn download_and_cache(
    parsed: reqwest::Url,
    key: &str,
    path: &Path,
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
                let cover = Arc::new(cover);
                persist_cover_async(key.to_string(), path.to_path_buf(), Arc::clone(&cover));
                return Ok(cover);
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
    let transport_kinds = net::ordered_transport_kinds().await;
    let mut resp_opt: Option<reqwest::Response> = None;
    let mut last_err = String::new();

    for kind in &transport_kinds {
        let Ok(client) = net::get_client(ClientRole::Cover, kind).await else {
            continue;
        };
        match client
            .get(url.clone())
            .header(reqwest::header::REFERER, "https://music.163.com/")
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => {
                resp_opt = Some(r);
                break;
            }
            Ok(r) => {
                last_err = format!("状态码异常: {} ({})", r.status(), kind.label());
            }
            Err(e) => {
                last_err = format!("{} ({})", format_reqwest_error(&e), kind.label());
                if e.is_connect() || e.is_timeout() || e.is_request() {
                    net::invalidate_proxy_probe().await;
                    net::reset_client(ClientRole::Cover, kind).await;
                }
            }
        }
    }

    let mut resp =
        resp_opt.ok_or_else(|| AppError::Protocol(format!("网络请求失败: {last_err}")))?;

    if !resp.status().is_success() {
        return Err(AppError::Protocol(format!("状态码异常: {}", resp.status())));
    }

    if let Some(len) = resp.content_length() {
        if len == 0 || len > MAX_IMAGE_BYTES as u64 {
            return Err(AppError::InvalidInput("封面体积超出允许范围".to_string()));
        }
    }

    let header_mime = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(';').next().unwrap_or("").trim().to_ascii_lowercase());

    let initial_cap = resp
        .content_length()
        .map(|n| (n as usize).min(MAX_IMAGE_BYTES))
        .unwrap_or(16 * 1024);
    let mut bytes = Vec::with_capacity(initial_cap);
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| AppError::Protocol(format!("读取响应失败: {e}")))?
    {
        if bytes.len().saturating_add(chunk.len()) > MAX_IMAGE_BYTES {
            return Err(AppError::InvalidInput("封面体积超出允许范围".to_string()));
        }
        bytes.extend_from_slice(&chunk);
    }

    if bytes.is_empty() {
        return Err(AppError::InvalidInput("封面体积超出允许范围".to_string()));
    }

    let mime = detect_mime(&bytes).or(match header_mime.as_deref() {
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

fn persist_cover_async(key: String, path: PathBuf, cover: Arc<CachedCover>) {
    tokio::spawn(async move {
        let dir = covers_dir();
        if tokio::fs::create_dir_all(&dir).await.is_err() {
            return;
        }
        let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let tmp_path = dir.join(format!("{key}.{}.{seq}.tmp", std::process::id()));
        if tokio::fs::write(&tmp_path, &cover.bytes).await.is_ok() {
            if tokio::fs::rename(&tmp_path, &path).await.is_err() {
                let _ = tokio::fs::remove_file(&tmp_path).await;
            }
        } else {
            let _ = tokio::fs::remove_file(&tmp_path).await;
        }

        let count = WRITE_COUNTER.fetch_add(1, Ordering::Relaxed) + 1;
        if count.is_multiple_of(PRUNE_EVERY_N_WRITES)
            && PRUNE_IN_PROGRESS
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::Relaxed)
                .is_ok()
        {
            let _ = tokio::task::spawn_blocking(|| {
                prune_cover_cache_blocking();
                PRUNE_IN_PROGRESS.store(false, Ordering::SeqCst);
            })
            .await;
        }
    });
}

fn prune_cover_cache_blocking() {
    let dir = covers_dir();
    let Ok(entries) = std::fs::read_dir(&dir) else {
        return;
    };

    let now = SystemTime::now();
    let mut files: Vec<(PathBuf, u64, SystemTime)> = Vec::new();
    let mut total_bytes: u64 = 0;

    for entry in entries.flatten() {
        let path = entry.path();
        let ext = path.extension().and_then(|e| e.to_str());
        if ext == Some("tmp") {
            if let Ok(meta) = entry.metadata() {
                let is_stale = meta
                    .modified()
                    .ok()
                    .and_then(|m| now.duration_since(m).ok())
                    .is_some_and(|age| age > Duration::from_secs(300));
                if is_stale {
                    let _ = std::fs::remove_file(&path);
                }
            }
            continue;
        }
        if ext != Some("bin") {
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

    #[test]
    fn test_is_allowed_audio_url() {
        assert!(is_allowed_audio_url("http://m8.music.126.net/20261210/demo.flac").is_ok());
        assert!(is_allowed_audio_url("https://m703.music.126.net/20261210/demo.mp3").is_ok());
        assert!(is_allowed_audio_url("http://127.0.0.1:8080/secret").is_err());
        assert!(is_allowed_audio_url("http://localhost:1420/").is_err());
        assert!(is_allowed_audio_url("http://192.168.1.1/test.mp3").is_err());
        assert!(is_allowed_audio_url("http://[::1]:8080/secret").is_err());
        assert!(is_allowed_audio_url("http://[::ffff:127.0.0.1]/secret").is_err());
        assert!(is_allowed_audio_url("http://[fd00::1]/secret").is_err());
        assert!(is_allowed_audio_url("http://[fe80::1]/secret").is_err());
        assert!(is_allowed_audio_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn test_inflight_guard_drop_cleans_map() {
        let key = "test_drop_key_unique".to_string();
        let (tx, mut rx) = broadcast::channel(4);
        {
            inflight_map().lock().unwrap().insert(key.clone(), tx.clone());
            let _guard = InflightGuard {
                key: key.clone(),
                tx,
                completed: false,
            };
            assert!(inflight_map().lock().unwrap().contains_key(&key));
        }
        assert!(!inflight_map().lock().unwrap().contains_key(&key));
        assert!(rx.try_recv().is_ok_and(|res| res.is_err()));
    }
}
