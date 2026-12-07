use std::collections::HashMap;
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use rand::Rng;
use reqwest::header::{COOKIE, REFERER, USER_AGENT};
use reqwest::Client;
use serde_json::{json, Value};
use tokio::sync::RwLock;

use crate::error::AppError;
use crate::protocol::crypto::{eapi_decrypt, eapi_encrypt};

const PC_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 NeteaseMusicDesktop/3.1.17.204416";
const ANDROID_USER_AGENT: &str = "NeteaseMusic/8.10.05.230410162552(9001005);Dalvik/2.1.0 (Linux; U; Android 13; Pixel 7 Build/TQ2A.230505.002)";

#[derive(Debug, Clone, Copy)]
pub enum ClientProfile {
    Pc,
    Android,
}

fn build_http_client() -> Result<Client, AppError> {
    Client::builder()
        .connect_timeout(std::time::Duration::from_secs(6))
        .timeout(std::time::Duration::from_secs(15))
        .pool_idle_timeout(std::time::Duration::from_secs(30))
        .pool_max_idle_per_host(4)
        .tcp_keepalive(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| AppError::Protocol(format!("初始化 HTTP 客户端失败: {e}")))
}

#[derive(Clone)]
pub struct EapiClient {
    http: Arc<RwLock<Client>>,
    cookies: Arc<RwLock<HashMap<String, String>>>,
    device_id: String,
}

impl EapiClient {
    pub fn new() -> Result<Self, AppError> {
        let http = build_http_client()?;
        let device_id = generate_device_id();
        Ok(Self {
            http: Arc::new(RwLock::new(http)),
            cookies: Arc::new(RwLock::new(HashMap::new())),
            device_id,
        })
    }

    async fn reset_http_client(&self) {
        if let Ok(fresh) = build_http_client() {
            *self.http.write().await = fresh;
        }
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

        let (os, appver, ua) = match profile {
            ClientProfile::Pc => ("pc", "3.1.17.204416", PC_USER_AGENT),
            ClientProfile::Android => ("android", "8.10.05", ANDROID_USER_AGENT),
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
            "osver": match profile {
                ClientProfile::Pc => "Microsoft-Windows-10-Professional-build-22621-64bit",
                ClientProfile::Android => "13",
            },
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
        let url = format!("https://{host}/eapi/{eapi_subpath}");

        let mut cookie_parts: Vec<String> = cookie_map
            .iter()
            .map(|(k, v)| format!("{k}={v}"))
            .collect();
        cookie_parts.push(format!("os={os}"));
        cookie_parts.push(format!("appver={appver}"));
        cookie_parts.push(format!("deviceId={}", self.device_id));
        let cookie_header = cookie_parts.join("; ");

        let backoffs_ms = [300u64, 900u64];
        let mut last_err: Option<AppError> = None;

        for attempt in 0..=backoffs_ms.len() {
            let client = self.http.read().await.clone();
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
                    let should_retry = e.is_connect()
                        || (retry_body_errors && (e.is_timeout() || e.is_request()));
                    last_err = Some(AppError::Protocol(format!("网络请求失败 ({api_path}): {e}")));
                    if should_retry && attempt < backoffs_ms.len() {
                        self.reset_http_client().await;
                        tokio::time::sleep(std::time::Duration::from_millis(backoffs_ms[attempt])).await;
                        continue;
                    }
                    return Err(last_err.unwrap());
                }
            };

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
                    last_err = Some(AppError::Protocol(format!("读取响应失败 ({api_path}): {e}")));
                    if retry_body_errors && attempt < backoffs_ms.len() {
                        self.reset_http_client().await;
                        tokio::time::sleep(std::time::Duration::from_millis(backoffs_ms[attempt])).await;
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
