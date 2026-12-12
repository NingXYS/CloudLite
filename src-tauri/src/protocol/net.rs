use std::collections::HashMap;
use std::error::Error as StdError;
use std::net::{IpAddr, Ipv4Addr};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use reqwest::Client;
use tokio::sync::{Mutex, RwLock};
use tracing::{debug, info};

use crate::error::AppError;

const PROBE_CACHE_TTL: Duration = Duration::from_secs(20);
const TOPOLOGY_CHECK_TTL: Duration = Duration::from_millis(1500);
const PROXY_TCP_PROBE_TIMEOUT: Duration = Duration::from_millis(180);
const CLOUDLITE_UA: &str =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 CloudLite/0.1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ClientRole {
    Api,
    Cover,
    AudioStream,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum TransportKind {
    Proxy(String),
    DirectIpv4,
    DirectDefault,
}

impl TransportKind {
    pub fn label(&self) -> &'static str {
        match self {
            TransportKind::Proxy(_) => "proxy",
            TransportKind::DirectIpv4 => "direct-v4",
            TransportKind::DirectDefault => "direct",
        }
    }
}

struct CachedProbe {
    checked_at: Instant,
    live_proxy: Option<String>,
}

struct CachedTopology {
    checked_at: Instant,
    fingerprint: String,
}

static PROBE_CACHE: OnceLock<RwLock<Option<CachedProbe>>> = OnceLock::new();
static PROBE_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static TOPOLOGY_CACHE: OnceLock<RwLock<Option<CachedTopology>>> = OnceLock::new();
static TOPOLOGY_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static CLIENT_POOL: OnceLock<RwLock<HashMap<(ClientRole, TransportKind), Client>>> =
    OnceLock::new();
#[cfg(target_os = "linux")]
static GSETTINGS_AVAILABLE: AtomicBool = AtomicBool::new(true);

fn probe_cache() -> &'static RwLock<Option<CachedProbe>> {
    PROBE_CACHE.get_or_init(|| RwLock::new(None))
}

fn probe_lock() -> &'static Mutex<()> {
    PROBE_LOCK.get_or_init(|| Mutex::new(()))
}

fn topology_cache() -> &'static RwLock<Option<CachedTopology>> {
    TOPOLOGY_CACHE.get_or_init(|| RwLock::new(None))
}

fn topology_lock() -> &'static Mutex<()> {
    TOPOLOGY_LOCK.get_or_init(|| Mutex::new(()))
}

fn client_pool() -> &'static RwLock<HashMap<(ClientRole, TransportKind), Client>> {
    CLIENT_POOL.get_or_init(|| RwLock::new(HashMap::new()))
}

#[cfg(target_os = "linux")]
fn read_network_topology_fingerprint() -> String {
    let mut ifaces: Vec<String> = std::fs::read_dir("/sys/class/net")
        .ok()
        .map(|rd| {
            rd.flatten()
                .filter_map(|e| e.file_name().into_string().ok())
                .collect()
        })
        .unwrap_or_default();
    ifaces.sort();

    // 仅提取路由表的接口名、目标网段与网关（过滤掉动态变化字段），快速感知 TUN/默认路由切换
    let mut routes: Vec<String> = std::fs::read_to_string("/proc/net/route")
        .ok()
        .map(|content| {
            content
                .lines()
                .skip(1)
                .filter_map(|line| {
                    let mut cols = line.split_whitespace();
                    let iface = cols.next()?;
                    let dest = cols.next()?;
                    let gw = cols.next()?;
                    let flags = cols.next()?;
                    Some(format!("{iface}:{dest}:{gw}:{flags}"))
                })
                .collect()
        })
        .unwrap_or_default();
    routes.sort();

    format!("{}|{}", ifaces.join(","), routes.join(";"))
}

#[cfg(not(target_os = "linux"))]
fn read_network_topology_fingerprint() -> String {
    String::new()
}

/// 轻量检测系统网卡与路由拓扑（如 FlClash TUN 启停或 Wi-Fi 重连）；
/// 一旦发生变化立即清空整个 HTTP 连接池与代理缓存，彻底杜绝 VPN 关闭后复用半开僵尸 HTTP/2 连接卡死超时。
pub async fn sync_network_topology(force: bool) -> bool {
    if !force {
        let guard = topology_cache().read().await;
        if let Some(ref cached) = *guard {
            if cached.checked_at.elapsed() < TOPOLOGY_CHECK_TTL {
                return false;
            }
        }
    }

    let _singleflight = topology_lock().lock().await;
    if !force {
        let guard = topology_cache().read().await;
        if let Some(ref cached) = *guard {
            if cached.checked_at.elapsed() < TOPOLOGY_CHECK_TTL {
                return false;
            }
        }
    }

    let fp = tokio::task::spawn_blocking(read_network_topology_fingerprint)
        .await
        .unwrap_or_default();
    let changed = {
        let mut guard = topology_cache().write().await;
        let was_different = guard
            .as_ref()
            .is_some_and(|prev| !prev.fingerprint.is_empty() && prev.fingerprint != fp);
        *guard = Some(CachedTopology {
            checked_at: Instant::now(),
            fingerprint: fp,
        });
        was_different
    };

    if changed {
        info!("检测到系统网卡/VPN 路由拓扑变化，已立即重置所有 HTTP 连接池");
        client_pool().write().await.clear();
        *probe_cache().write().await = None;
    }
    changed
}

pub fn format_reqwest_error(err: &reqwest::Error) -> String {
    let mut parts = vec![err.to_string()];
    let mut cur = err.source();
    while let Some(src) = cur {
        let s = src.to_string();
        if !s.is_empty() && !parts.iter().any(|p| p.contains(&s)) {
            parts.push(s);
        }
        cur = src.source();
    }
    parts.join(" -> ")
}

fn normalize_http_proxy_uri(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_matches('\'').trim_matches('"').trim();
    if trimmed.is_empty() {
        return None;
    }
    let with_scheme = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("http://{trimmed}")
    };
    let parsed = reqwest::Url::parse(&with_scheme).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    let host = parsed.host_str()?;
    let port = parsed.port_or_known_default()?;
    if host.is_empty() || port == 0 {
        return None;
    }
    Some(parsed.to_string())
}

fn env_proxy_candidates() -> Vec<String> {
    let mut out = Vec::new();
    for key in [
        "HTTPS_PROXY",
        "https_proxy",
        "HTTP_PROXY",
        "http_proxy",
        "ALL_PROXY",
        "all_proxy",
    ] {
        if let Ok(val) = std::env::var(key) {
            if let Some(norm) = normalize_http_proxy_uri(&val) {
                if !out.contains(&norm) {
                    out.push(norm);
                }
            }
        }
    }
    out
}

#[cfg(target_os = "linux")]
fn parse_gnome_proxy_recursive(stdout: &str) -> Vec<String> {
    let mut mode = String::new();
    let mut https_host = String::new();
    let mut https_port: u16 = 0;
    let mut http_host = String::new();
    let mut http_port: u16 = 0;

    for line in stdout.lines() {
        let mut parts = line.splitn(3, ' ');
        let Some(schema) = parts.next() else { continue };
        let Some(key) = parts.next() else { continue };
        let Some(val) = parts.next() else { continue };
        let val = val.trim();
        match (schema, key) {
            ("org.gnome.system.proxy", "mode") => {
                mode = val.trim_matches('\'').to_string();
            }
            ("org.gnome.system.proxy.https", "host") => {
                https_host = val.trim_matches('\'').trim().to_string();
            }
            ("org.gnome.system.proxy.https", "port") => {
                https_port = val.parse::<u16>().unwrap_or(0);
            }
            ("org.gnome.system.proxy.http", "host") => {
                http_host = val.trim_matches('\'').trim().to_string();
            }
            ("org.gnome.system.proxy.http", "port") => {
                http_port = val.parse::<u16>().unwrap_or(0);
            }
            _ => {}
        }
    }

    if mode != "manual" {
        return Vec::new();
    }

    let mut out = Vec::new();
    for (host, port) in [(https_host, https_port), (http_host, http_port)] {
        if !host.is_empty() && port > 0 {
            if let Some(norm) = normalize_http_proxy_uri(&format!("http://{host}:{port}")) {
                if !out.contains(&norm) {
                    out.push(norm);
                }
            }
        }
    }
    out
}

#[cfg(target_os = "linux")]
fn gnome_proxy_candidates_blocking() -> Vec<String> {
    if !GSETTINGS_AVAILABLE.load(Ordering::Relaxed) {
        return Vec::new();
    }
    // 一次子进程调用读取完整代理子树，替代原先最多 5 次连续 fork/exec
    let out = match std::process::Command::new("gsettings")
        .args(["list-recursively", "org.gnome.system.proxy"])
        .output()
    {
        Ok(o) => o,
        Err(e) => {
            if e.kind() == std::io::ErrorKind::NotFound {
                GSETTINGS_AVAILABLE.store(false, Ordering::Relaxed);
            }
            return Vec::new();
        }
    };
    if !out.status.success() {
        return Vec::new();
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    parse_gnome_proxy_recursive(&stdout)
}

#[cfg(not(target_os = "linux"))]
fn gnome_proxy_candidates_blocking() -> Vec<String> {
    Vec::new()
}

async fn is_proxy_tcp_reachable(proxy_url: &str) -> bool {
    let Ok(parsed) = reqwest::Url::parse(proxy_url) else {
        return false;
    };
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let Some(port) = parsed.port_or_known_default() else {
        return false;
    };
    matches!(
        tokio::time::timeout(
            PROXY_TCP_PROBE_TIMEOUT,
            tokio::net::TcpStream::connect((host, port)),
        )
        .await,
        Ok(Ok(_))
    )
}

async fn probe_live_proxy_now() -> Option<String> {
    // 1. 先探测环境变量中的代理（零外部进程开销）
    let env_candidates = env_proxy_candidates();
    for url in &env_candidates {
        if is_proxy_tcp_reachable(url).await {
            debug!("检测到可用环境变量代理: {url}");
            return Some(url.clone());
        }
    }

    // 2. 若环境变量未设置或代理端口已关闭，再探测桌面系统代理（例如 FlClash 动态开关 GNOME 代理）
    let gnome_candidates = tokio::task::spawn_blocking(gnome_proxy_candidates_blocking)
        .await
        .unwrap_or_default();
    for url in gnome_candidates {
        if env_candidates.contains(&url) {
            continue;
        }
        if is_proxy_tcp_reachable(&url).await {
            debug!("检测到可用系统代理 (gsettings): {url}");
            return Some(url);
        }
    }

    None
}

/// 返回当前真正可连通（端口存活）的系统/环境代理地址；结果缓存 20 秒并做单飞去重，避免并发请求触发惊群。
pub async fn live_proxy_url() -> Option<String> {
    {
        let guard = probe_cache().read().await;
        if let Some(ref cached) = *guard {
            if cached.checked_at.elapsed() < PROBE_CACHE_TTL {
                return cached.live_proxy.clone();
            }
        }
    }

    let _singleflight = probe_lock().lock().await;
    {
        let guard = probe_cache().read().await;
        if let Some(ref cached) = *guard {
            if cached.checked_at.elapsed() < PROBE_CACHE_TTL {
                return cached.live_proxy.clone();
            }
        }
    }

    let live = probe_live_proxy_now().await;
    let mut guard = probe_cache().write().await;
    *guard = Some(CachedProbe {
        checked_at: Instant::now(),
        live_proxy: live.clone(),
    });
    live
}

/// 当出现连接失败或超时时立即作废代理存活缓存，并强制复查一次网络拓扑，确保切换 VPN 后下一次重试立刻切到新通道。
pub async fn invalidate_proxy_probe() {
    let mut guard = probe_cache().write().await;
    *guard = None;
    drop(guard);
    sync_network_topology(true).await;
}

pub fn build_client(role: ClientRole, kind: &TransportKind) -> Result<Client, AppError> {
    let mut builder = match role {
        ClientRole::Api => Client::builder()
            .connect_timeout(Duration::from_secs(3))
            .read_timeout(Duration::from_secs(6))
            .timeout(Duration::from_secs(10))
            .pool_idle_timeout(Duration::from_secs(30))
            .pool_max_idle_per_host(6)
            .tcp_nodelay(true)
            .tcp_keepalive(Duration::from_secs(10))
            .tcp_keepalive_interval(Some(Duration::from_secs(5))),
        ClientRole::Cover => Client::builder()
            .connect_timeout(Duration::from_secs(3))
            .read_timeout(Duration::from_secs(8))
            .timeout(Duration::from_secs(10))
            .pool_idle_timeout(Duration::from_secs(30))
            .pool_max_idle_per_host(6)
            .tcp_nodelay(true)
            .tcp_keepalive(Duration::from_secs(10))
            .tcp_keepalive_interval(Some(Duration::from_secs(5)))
            .user_agent(CLOUDLITE_UA),
        ClientRole::AudioStream => Client::builder()
            // 音频流不做整包总超时，避免长曲目/Hi-Res FLAC 下载中途被掐断；仅设置较短建连超时以便快速切通道
            .connect_timeout(Duration::from_secs(3))
            .read_timeout(Duration::from_secs(15))
            .pool_idle_timeout(Duration::from_secs(20))
            .pool_max_idle_per_host(4)
            .tcp_nodelay(true)
            .tcp_keepalive(Duration::from_secs(10))
            .tcp_keepalive_interval(Some(Duration::from_secs(5)))
            .user_agent(CLOUDLITE_UA),
    };

    builder = match kind {
        TransportKind::Proxy(proxy_url) => {
            let proxy = reqwest::Proxy::all(proxy_url)
                .map_err(|e| AppError::Protocol(format!("无效的代理地址 ({proxy_url}): {e}")))?;
            builder.no_proxy().proxy(proxy)
        }
        TransportKind::DirectIpv4 => builder
            .no_proxy()
            .local_address(Some(IpAddr::V4(Ipv4Addr::UNSPECIFIED))),
        TransportKind::DirectDefault => builder.no_proxy(),
    };

    builder
        .build()
        .map_err(|e| AppError::Protocol(format!("初始化 HTTP 客户端失败: {e}")))
}

pub async fn get_client(role: ClientRole, kind: &TransportKind) -> Result<Client, AppError> {
    let key = (role, kind.clone());
    {
        let pool = client_pool().read().await;
        if let Some(existing) = pool.get(&key) {
            return Ok(existing.clone());
        }
    }
    let fresh = build_client(role, kind)?;
    let mut pool = client_pool().write().await;
    // 切换代理地址时清理同 role 下旧的 Proxy Client，避免长期运行积累僵尸连接池
    if matches!(kind, TransportKind::Proxy(_)) {
        pool.retain(|(r, k), _| !(*r == role && matches!(k, TransportKind::Proxy(_)) && k != kind));
    }
    pool.insert(key, fresh.clone());
    Ok(fresh)
}

pub async fn reset_client(role: ClientRole, kind: &TransportKind) {
    if let Ok(fresh) = build_client(role, kind) {
        let mut pool = client_pool().write().await;
        pool.insert((role, kind.clone()), fresh);
    }
}

/// 按当前网络环境返回优先级排序的通道类型列表（先同步网络拓扑，避免复用 VPN 关闭前的死连接）：
/// - 网易云接口与音频 CDN 为国内服务，始终优先走 IPv4 直连（关闭 VPN、仅开 TUN、仅开系统代理或双开下均最稳定），
///   避免仅开系统代理时被 HTTP 代理规则误送海外节点或引发 403/502；
/// - 若直连失败（如纯代理内网环境），再依次兜底默认直连与当前存活的系统/环境代理。
pub async fn ordered_transport_kinds() -> Vec<TransportKind> {
    sync_network_topology(false).await;
    match live_proxy_url().await {
        Some(proxy_url) => vec![
            TransportKind::DirectIpv4,
            TransportKind::DirectDefault,
            TransportKind::Proxy(proxy_url),
        ],
        None => vec![TransportKind::DirectIpv4, TransportKind::DirectDefault],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_http_proxy_uri() {
        assert_eq!(
            normalize_http_proxy_uri("127.0.0.1:7890").as_deref(),
            Some("http://127.0.0.1:7890/")
        );
        assert_eq!(
            normalize_http_proxy_uri("http://127.0.0.1:7890").as_deref(),
            Some("http://127.0.0.1:7890/")
        );
        assert_eq!(normalize_http_proxy_uri("socks5://127.0.0.1:7890"), None);
        assert_eq!(normalize_http_proxy_uri(""), None);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn test_parse_gnome_proxy_recursive() {
        let manual_out = "\
org.gnome.system.proxy mode 'manual'
org.gnome.system.proxy.http host '127.0.0.1'
org.gnome.system.proxy.http port 7890
org.gnome.system.proxy.https host '127.0.0.1'
org.gnome.system.proxy.https port 7891
";
        let res = parse_gnome_proxy_recursive(manual_out);
        assert_eq!(
            res,
            vec![
                "http://127.0.0.1:7891/".to_string(),
                "http://127.0.0.1:7890/".to_string(),
            ]
        );

        let none_out = "\
org.gnome.system.proxy mode 'none'
org.gnome.system.proxy.http host '127.0.0.1'
org.gnome.system.proxy.http port 7890
";
        assert!(parse_gnome_proxy_recursive(none_out).is_empty());
    }
}
