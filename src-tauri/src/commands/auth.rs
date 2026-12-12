use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Emitter, State};
use tokio::sync::RwLock;

use crate::error::AppError;
use crate::models::{AuthState, QrCreateResult, QrPollResult, QrPollStatus, UserProfile};
use crate::platform::tray::TrayController;
use crate::player::controller::PlayerController;
use crate::protocol::NcmProtocol;
use crate::storage::cache::clear_all_cache;
use crate::storage::credentials::{clear_credentials, load_credentials, save_credentials};

pub struct AppState {
    pub protocol: Arc<dyn NcmProtocol>,
    pub player: Arc<PlayerController>,
    pub current_user: Arc<RwLock<Option<UserProfile>>>,
    pub liked_ids: Arc<RwLock<HashSet<u64>>>,
    pub auth_epoch: Arc<AtomicU64>,
    pub close_to_tray: Arc<AtomicBool>,
    pub is_quitting: Arc<AtomicBool>,
    pub tray: Arc<Mutex<Option<TrayController>>>,
}

impl AppState {
    pub async fn refresh_tray(&self) {
        let snap = self.player.snapshot_meta().await;
        let is_liked = match snap.current_track.as_ref() {
            Some(t) => self.liked_ids.read().await.contains(&t.id),
            None => false,
        };
        let ctrl_opt = self.tray.lock().ok().and_then(|g| g.clone());
        if let Some(ctrl) = ctrl_opt {
            ctrl.refresh(&snap, is_liked);
        }
    }
}

pub async fn current_uid(state: &AppState) -> Result<u64, AppError> {
    if let Some(u) = state.current_user.read().await.as_ref() {
        return Ok(u.uid);
    }
    let user = state
        .protocol
        .get_account()
        .await?
        .ok_or(AppError::AuthRequired)?;
    let uid = user.uid;
    *state.current_user.write().await = Some(user);
    Ok(uid)
}

#[tauri::command]
pub async fn auth_restore(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AuthState, AppError> {
    let creds_opt = tokio::task::spawn_blocking(load_credentials)
        .await
        .map_err(|e| AppError::Storage(format!("读取登录凭证任务异常: {e}")))??;

    let Some(creds) = creds_opt else {
        return Ok(AuthState {
            authenticated: false,
            user: None,
        });
    };

    if creds.cookies.is_empty() {
        return Ok(AuthState {
            authenticated: false,
            user: None,
        });
    }

    let cookies = creds.cookies;
    let epoch = state.auth_epoch.fetch_add(1, Ordering::SeqCst) + 1;
    state.protocol.set_cookies(cookies.clone()).await;

    // 若已有缓存用户信息，毫秒级乐观放行进入主页，同时在后台静默校验 Cookie 有效性
    if let Some(cached_user) = creds.user {
        *state.current_user.write().await = Some(cached_user.clone());

        let protocol = Arc::clone(&state.protocol);
        let current_user = Arc::clone(&state.current_user);
        let auth_epoch = Arc::clone(&state.auth_epoch);
        tokio::spawn(async move {
            match protocol.get_account().await {
                Ok(Some(fresh_user)) => {
                    if auth_epoch.load(Ordering::SeqCst) != epoch {
                        return;
                    }
                    *current_user.write().await = Some(fresh_user.clone());
                    let cookies_for_save = cookies;
                    let user_for_save = fresh_user.clone();
                    let _ = tokio::task::spawn_blocking(move || {
                        save_credentials(&cookies_for_save, Some(user_for_save))
                    })
                    .await;
                    if auth_epoch.load(Ordering::SeqCst) != epoch {
                        return;
                    }
                    let _ = app.emit(
                        "auth:state-changed",
                        AuthState {
                            authenticated: true,
                            user: Some(fresh_user),
                        },
                    );
                }
                Ok(None) => {
                    if auth_epoch.load(Ordering::SeqCst) != epoch {
                        return;
                    }
                    *current_user.write().await = None;
                    protocol.clear_cookies().await;
                    let _ = tokio::task::spawn_blocking(clear_credentials).await;
                    if auth_epoch.load(Ordering::SeqCst) != epoch {
                        return;
                    }
                    let _ = app.emit(
                        "auth:state-changed",
                        AuthState {
                            authenticated: false,
                            user: None,
                        },
                    );
                }
                Err(_) => {
                    // 临时网络波动时保留本地缓存，不强踢下线
                }
            }
        });

        return Ok(AuthState {
            authenticated: true,
            user: Some(cached_user),
        });
    }

    // 首次升级无缓存用户信息时同步校验一次，并回写用户信息供后续秒开
    match state.protocol.get_account().await {
        Ok(Some(user)) => {
            if state.auth_epoch.load(Ordering::SeqCst) != epoch {
                return Ok(AuthState {
                    authenticated: false,
                    user: None,
                });
            }
            *state.current_user.write().await = Some(user.clone());
            let user_for_save = user.clone();
            let _ = tokio::task::spawn_blocking(move || {
                save_credentials(&cookies, Some(user_for_save))
            })
            .await;
            Ok(AuthState {
                authenticated: true,
                user: Some(user),
            })
        }
        Ok(None) => {
            if state.auth_epoch.load(Ordering::SeqCst) == epoch {
                *state.current_user.write().await = None;
                state.protocol.clear_cookies().await;
                let _ = tokio::task::spawn_blocking(clear_credentials).await;
            }
            Ok(AuthState {
                authenticated: false,
                user: None,
            })
        }
        Err(err) => {
            // 临时网络错误不清空本地凭证，交由用户重试或后续恢复
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn auth_qr_create(state: State<'_, AppState>) -> Result<QrCreateResult, AppError> {
    state.protocol.create_qr_key().await
}

#[tauri::command]
pub async fn auth_qr_poll(
    app: AppHandle,
    state: State<'_, AppState>,
    unikey: String,
) -> Result<QrPollResult, AppError> {
    let (res, cookies_opt) = state.protocol.poll_qr_status(&unikey).await?;
    if res.status == QrPollStatus::Authorized {
        state.auth_epoch.fetch_add(1, Ordering::SeqCst);
        *state.current_user.write().await = res.user.clone();
        let cookies_to_save = if let Some(cookies) = cookies_opt {
            Some(cookies)
        } else {
            let exported = state.protocol.export_cookies().await;
            (!exported.is_empty()).then_some(exported)
        };
        if let Some(cookies) = cookies_to_save {
            let user_for_save = res.user.clone();
            tokio::task::spawn_blocking(move || save_credentials(&cookies, user_for_save))
                .await
                .map_err(|e| AppError::Storage(format!("保存登录凭证任务异常: {e}")))??;
        }
        let _ = app.emit(
            "auth:state-changed",
            AuthState {
                authenticated: true,
                user: res.user.clone(),
            },
        );
    }
    Ok(res)
}

#[tauri::command]
pub async fn auth_logout(app: AppHandle, state: State<'_, AppState>) -> Result<(), AppError> {
    state.auth_epoch.fetch_add(1, Ordering::SeqCst);
    state.player.clear_queue().await?;
    *state.current_user.write().await = None;
    state.liked_ids.write().await.clear();
    state.refresh_tray().await;
    state.protocol.clear_cookies().await;
    tokio::task::spawn_blocking(|| {
        let res = clear_credentials();
        clear_all_cache();
        res
    })
    .await
    .map_err(|e| AppError::Storage(format!("清理登录凭证任务异常: {e}")))??;
    let _ = app.emit(
        "auth:state-changed",
        AuthState {
            authenticated: false,
            user: None,
        },
    );
    Ok(())
}

#[tauri::command]
pub async fn app_quit(app: AppHandle, state: State<'_, AppState>) -> Result<(), AppError> {
    state.is_quitting.store(true, Ordering::SeqCst);
    state.player.shutdown().await;
    app.exit(0);
    Ok(())
}
