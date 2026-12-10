use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use rand::Rng;
use reqwest::header::{COOKIE, REFERER, USER_AGENT};
use serde_json::{json, Value};
use tokio::sync::RwLock;
use tracing::warn;

use crate::error::AppError;
use crate::protocol::crypto::{eapi_decrypt, eapi_encrypt};
use crate::protocol::net::{
    self, format_reqwest_error, ClientRole, TransportKind,
};

const PC_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 NeteaseMusicDesktop/3.1.17.204416";
const MACOS_USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) NeteaseMusicDesktop/3.1.10.5100";
const ANDROID_USER_AGENT: &str = "NeteaseMusic/8.10.05.230410162552(9001005);Dalvik/2.1.0 (Linux; U; Android 13; Pixel 7 Build/TQ2A.230505.002)";

const NCM_HOSTS: [&str; 3] = [
    "music.163.com",
    "interface.music.163.com",
    "interface3.music.163.com",
];

const CLIENTLOG_HOSTS: [&str; 2] = ["clientlog.music.163.com", "clientlog3.music.163.com"];

#[derive(Debug, Clone, Copy)]
pub enum ClientProfile {
    Pc,
    MacOs,
    Android,
}

fn is_ncm_host(host: &str) -> bool {
    NCM_HOSTS.contains(&host)
}

/// 根据最近成功记忆的健康节点顺序构造候选列表。
fn ordered_hosts_for(host: &str, preferred_idx: usize) -> Vec<&str> {
    if CLIENTLOG_HOSTS.contains(&host) {
        return CLIENTLOG_HOSTS.to_vec();
    }
    if !is_ncm_host(host) {
        return vec![host];
    }
    let start = preferred_idx % NCM_HOSTS.len();
    (0..NCM_HOSTS.len())
        .map(|offset| NCM_HOSTS[(start + offset) % NCM_HOSTS.len()])
        .collect()
}

fn build_attempt_plan<'a>(
    hosts: &[&'a str],
    transports: &[TransportKind],
) -> Vec<(&'a str, TransportKind)> {
    let mut plan = Vec::new();
    if transports.is_empty() || hosts.is_empty() {
        return plan;
    }

    let primary_kind = &transports[0];
    plan.push((hosts[0], primary_kind.clone()));
    if hosts.len() >= 2 {
        plan.push((hosts[1], primary_kind.clone()));
    }

    for (idx, fb_kind) in transports.iter().skip(1).enumerate() {
        let h = hosts[idx % hosts.len()];
        plan.push((h, fb_kind.clone()));
    }
    plan
}

#[derive(Clone)]
pub struct EapiClient {
    preferred_host_idx: Arc<AtomicUsize>,
    cookies: Arc<RwLock<HashMap<String, String>>>,
    device_id: String,
}

impl EapiClient {
    pub fn new() -> Result<Self, AppError> {
        let device_id = generate_device_id();
        Ok(Self {
            preferred_host_idx: Arc::new(AtomicUsize::new(0)),
            cookies: Arc::new(RwLock::new(HashMap::new())),
            device_id,
        })
    }

    pub async fn set_cookies(&self, new_cookies: HashMap<String, String>) {
        let mut guard = self.cookies.write().await;
        for (k, v) in new_cookies {
            guard.insert(k, v);
        }
    }

    pub async fn clear_cookies(&self) {
        self.cookies.write().await.clear();
    }

    pub async fn export_cookies(&self) -> HashMap<String, String> {
        self.cookies.read().await.clone()
    }

    pub async fn has_music_u(&self) -> bool {
        self.cookies
            .read()
            .await
            .get("MUSIC_U")
            .is_some_and(|v| !v.is_empty())
    }

    pub async fn eapi_post(
        &self,
        host: &str,
        api_path: &str,
        payload: Value,
        profile: ClientProfile,
    ) -> Result<(Value, HashMap<String, String>), AppError> {
        self.eapi_post_with_retry(host, api_path, payload, profile, true)
            .await
    }

    pub async fn eapi_post_idempotent_connect_only(
        &self,
        host: &str,
        api_path: &str,
        payload: Value,
        profile: ClientProfile,
    ) -> Result<(Value, HashMap<String, String>), AppError> {
        self.eapi_post_with_retry(host, api_path, payload, profile, false)
            .await
    }

    async fn eapi_post_with_retry(
        &self,
        host: &str,
        api_path: &str,
        mut payload: Value,
        profile: ClientProfile,
        retry_body_errors: bool,
    ) -> Result<(Value, HashMap<String, String>), AppError> {
        let cookie_map = self.cookies.read().await.clone();
        let csrf = cookie_map.get("__csrf").cloned().unwrap_or_default();
        let music_u = cookie_map.get("MUSIC_U").cloned().unwrap_or_default();

        let (os, appver, osver, ua) = match profile {
            ClientProfile::Pc => (
                "pc",
                "3.1.17.204416",
                "Microsoft-Windows-10-Professional-build-22621-64bit",
                PC_USER_AGENT,
            ),
            ClientProfile::MacOs => ("osx", "3.1.10.5100", "15.5", MACOS_USER_AGENT),
            ClientProfile::Android => ("android", "8.10.05", "13", ANDROID_USER_AGENT),
        };

        let request_id = format!(
            "{}_{:04}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis(),
            rand::thread_rng().gen_range(1000..9999)
        );

        let header_obj = json!({
            "os": os,
            "appver": appver,
            "deviceId": self.device_id,
            "requestId": request_id,
            "clientSign": "",
            "osver": osver,
            "channel": "netease",
            "MUSIC_U": music_u,
            "__csrf": csrf,
        });

        if let Some(obj) = payload.as_object_mut() {
            obj.insert("header".to_string(), Value::String(header_obj.to_string()));
            obj.insert("e_r".to_string(), Value::Bool(false));
        }

        let params = eapi_encrypt(api_path, &payload)
            .map_err(|e| AppError::Protocol(format!("eapi 加密失败: {e}")))?;

        let eapi_subpath = api_path.strip_prefix("/api/").unwrap_or(api_path);

        let mut cookie_parts: Vec<String> = cookie_map
            .iter()
            .filter(|(k, _)| {
                !matches!(
                    k.as_str(),
                    "os" | "appver" | "osver" | "channel" | "deviceId"
                )
            })
            .map(|(k, v)| format!("{k}={v}"))
            .collect();
        cookie_parts.push(format!("os={os}"));
        cookie_parts.push(format!("appver={appver}"));
        cookie_parts.push(format!("osver={osver}"));
        cookie_parts.push("channel=netease".to_string());
        cookie_parts.push(format!("deviceId={}", self.device_id));
        let cookie_header = cookie_parts.join("; ");

        let pref_idx = self.preferred_host_idx.load(Ordering::Relaxed);
        let hosts = ordered_hosts_for(host, pref_idx);
        let transports = net::ordered_transport_kinds().await;
        let attempts = build_attempt_plan(&hosts, &transports);

        let backoffs_ms = [150u64, 300u64, 500u64];
        let mut last_err: Option<AppError> = None;

        for (attempt_idx, (cur_host, kind)) in attempts.iter().enumerate() {
            // 每次重试现取当前池内最新 Client，确保上一次失败触发 reset_client 后立即生效，绝不复用旧的半开僵尸连接
            let client = net::get_client(ClientRole::Api, kind).await?;
            let url = format!("https://{cur_host}/eapi/{eapi_subpath}");

            let send_res = client
                .post(&url)
                .header(USER_AGENT, ua)
                .header(REFERER, "https://music.163.com/")
                .header(COOKIE, &cookie_header)
                .form(&[("params", params.as_str())])
                .send()
                .await;

            let resp = match send_res {
                Ok(r) => r,
                Err(e) => {
                    let detail = format_reqwest_error(&e);
                    let should_retry = e.is_connect()
                        || (retry_body_errors && (e.is_timeout() || e.is_request()));
                    warn!(
                        "EAPI 请求异常 ({api_path} via {cur_host}, via={}, attempt={}): {detail}",
                        kind.label(),
                        attempt_idx + 1
                    );
                    last_err = Some(AppError::Protocol(format!(
                        "网络请求失败 ({api_path}): {detail}"
                    )));
                    if should_retry && attempt_idx + 1 < attempts.len() {
                        if e.is_connect() || e.is_timeout() || e.is_request() {
                            net::invalidate_proxy_probe().await;
                            net::reset_client(ClientRole::Api, kind).await;
                        }
                        let delay = backoffs_ms[attempt_idx.min(backoffs_ms.len() - 1)];
                        tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
                        continue;
                    }
                    return Err(last_err.unwrap());
                }
            };

            // 记住成功连通的健康节点，后续请求优先命中
            if let Some(win_idx) = NCM_HOSTS.iter().position(|&h| h == *cur_host) {
                if win_idx != pref_idx {
                    self.preferred_host_idx.store(win_idx, Ordering::Relaxed);
                }
            }

            let mut set_cookies = HashMap::new();
            for val in resp.headers().get_all(reqwest::header::SET_COOKIE) {
                if let Ok(s) = val.to_str() {
                    if let Some((kv, _)) = s.split_once(';') {
                        if let Some((k, v)) = kv.split_once('=') {
                            let k = k.trim().to_string();
                            let v = v.trim().to_string();
                            if !k.is_empty() {
                                set_cookies.insert(k, v);
                            }
                        }
                    }
                }
            }

            let status = resp.status();
            let bytes = match resp.bytes().await {
                Ok(b) => b,
                Err(e) => {
                    let detail = format_reqwest_error(&e);
                    last_err = Some(AppError::Protocol(format!(
                        "读取响应失败 ({api_path}): {detail}"
                    )));
                    if retry_body_errors && attempt_idx + 1 < attempts.len() {
                        net::invalidate_proxy_probe().await;
                        net::reset_client(ClientRole::Api, kind).await;
                        let delay = backoffs_ms[attempt_idx.min(backoffs_ms.len() - 1)];
                        tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
                        continue;
                    }
                    return Err(last_err.unwrap());
                }
            };

            if !status.is_success() {
                return Err(AppError::Protocol(format!(
                    "接口 {api_path} 返回 HTTP {status}"
                )));
            }

            let json_val: Value = match serde_json::from_slice(&bytes) {
                Ok(v) => v,
                Err(_) => {
                    // 兼容加密响应体
                    let decrypted = eapi_decrypt(&bytes).or_else(|_| {
                        let s = std::str::from_utf8(&bytes).unwrap_or("").trim();
                        let raw = hex::decode(s).map_err(|_| {
                            crate::protocol::crypto::CryptoError::DecryptFailed
                        })?;
                        eapi_decrypt(&raw)
                    });
                    match decrypted {
                        Ok(plain) => serde_json::from_slice(&plain).map_err(|e| {
                            AppError::Protocol(format!("解析解密响应 JSON 失败 ({api_path}): {e}"))
                        })?,
                        Err(e) => {
                            return Err(AppError::Protocol(format!(
                                "解析响应失败 ({api_path}): {e}"
                            )))
                        }
                    }
                }
            };

            return Ok((json_val, set_cookies));
        }

        Err(last_err.unwrap_or_else(|| AppError::Protocol(format!("网络请求失败 ({api_path})"))))
    }
}

fn generate_device_id() -> String {
    let mut bytes = [0u8; 16];
    rand::thread_rng().fill(&mut bytes);
    hex::encode_upper(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_candidate_hosts_and_attempt_plan_stay_on_healthy_channel_first() {
        let hosts = ordered_hosts_for("interface.music.163.com", 0);
        assert_eq!(hosts[0], "music.163.com");
        assert_eq!(hosts[1], "interface.music.163.com");

        let transports = vec![
            TransportKind::DirectIpv4,
            TransportKind::Proxy("http://127.0.0.1:7890/".to_string()),
        ];

        let plan = build_attempt_plan(&hosts, &transports);
        assert_eq!(plan.len(), 3);
        assert_eq!(plan[0].0, "music.163.com");
        assert_eq!(plan[0].1.label(), "direct-v4");
        assert_eq!(plan[1].0, "interface.music.163.com");
        assert_eq!(plan[1].1.label(), "direct-v4");
        assert_eq!(plan[2].0, "music.163.com");
        assert_eq!(plan[2].1.label(), "proxy");

        let custom = ordered_hosts_for("example.com", 0);
        assert_eq!(custom, vec!["example.com"]);
    }
}
