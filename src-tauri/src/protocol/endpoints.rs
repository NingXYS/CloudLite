use std::collections::HashMap;
use std::sync::Arc;

use async_trait::async_trait;
use chrono::{Duration, FixedOffset, Utc};
use serde_json::{json, Value};
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

use crate::error::AppError;
use crate::models::{
    CommentUser, CommentsPage, DailyRecommendResult, LyricData, PlaylistDetail, PlaylistSummary,
    QrCreateResult, QrPollResult, QrPollStatus, QualityLevel, RecommendedTrack, RepliedComment,
    SearchResult, SongComment, StreamInfo, Track, UserProfile,
};
use crate::protocol::client::{ClientProfile, EapiClient};
use crate::protocol::lyric::parse_lrc_bundle;
use crate::protocol::NcmProtocol;

const MAIN_HOST: &str = "interface.music.163.com";
const STREAM_HOST: &str = "interface3.music.163.com";

pub struct NeteaseProtocol {
    client: EapiClient,
}

impl NeteaseProtocol {
    pub fn new() -> Result<Self, AppError> {
        Ok(Self {
            client: EapiClient::new()?,
        })
    }
}

#[async_trait]
impl NcmProtocol for NeteaseProtocol {
    async fn set_cookies(&self, cookies: HashMap<String, String>) {
        self.client.set_cookies(cookies).await;
    }

    async fn clear_cookies(&self) {
        self.client.clear_cookies().await;
    }

    async fn export_cookies(&self) -> HashMap<String, String> {
        self.client.export_cookies().await
    }

    async fn has_session(&self) -> bool {
        self.client.has_music_u().await
    }

    async fn create_qr_key(&self) -> Result<QrCreateResult, AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/login/qrcode/unikey",
                json!({ "type": 1 }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        let unikey = val["unikey"]
            .as_str()
            .unwrap_or_default()
            .to_string();

        if code != 200 || unikey.is_empty() {
            return Err(AppError::Protocol(format!(
                "生成登录二维码失败: code={code}"
            )));
        }

        Ok(QrCreateResult {
            qr_url: format!("https://music.163.com/login?codekey={unikey}"),
            unikey,
        })
    }

    async fn poll_qr_status(
        &self,
        unikey: &str,
    ) -> Result<(QrPollResult, Option<HashMap<String, String>>), AppError> {
        let (val, set_cookies) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/login/qrcode/client/login",
                json!({ "key": unikey, "type": 1 }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        match code {
            800 => Ok((
                QrPollResult {
                    status: QrPollStatus::Expired,
                    nickname: None,
                    avatar_url: None,
                    user: None,
                },
                None,
            )),
            801 => Ok((
                QrPollResult {
                    status: QrPollStatus::Waiting,
                    nickname: None,
                    avatar_url: None,
                    user: None,
                },
                None,
            )),
            802 => Ok((
                QrPollResult {
                    status: QrPollStatus::Scanned,
                    nickname: val["nickname"].as_str().map(ToString::to_string),
                    avatar_url: val["avatarUrl"].as_str().map(ToString::to_string),
                    user: None,
                },
                None,
            )),
            803 => {
                let mut merged = set_cookies;
                if let Some(cookie_str) = val["cookie"].as_str() {
                    for part in cookie_str.split(';') {
                        let trimmed = part.trim();
                        if let Some((k, v)) = trimmed.split_once('=') {
                            let k = k.trim();
                            if matches!(k, "MUSIC_U" | "__csrf" | "NMTID") && !v.trim().is_empty() {
                                merged.insert(k.to_string(), v.trim().to_string());
                            }
                        }
                    }
                }
                self.client.set_cookies(merged.clone()).await;
                let user = self.get_account().await?;
                Ok((
                    QrPollResult {
                        status: QrPollStatus::Authorized,
                        nickname: user.as_ref().map(|u| u.nickname.clone()),
                        avatar_url: user.as_ref().map(|u| u.avatar_url.clone()),
                        user,
                    },
                    Some(merged),
                ))
            }
            _ => Err(AppError::Protocol(format!("二维码状态异常: code={code}"))),
        }
    }

    async fn get_account(&self) -> Result<Option<UserProfile>, AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/nuser/account/get",
                json!({}),
                ClientProfile::Pc,
            )
            .await?;

        let profile = &val["profile"];
        if profile.is_null() {
            return Ok(None);
        }

        let uid = profile["userId"]
            .as_u64()
            .or_else(|| val["account"]["id"].as_u64())
            .unwrap_or(0);
        if uid == 0 {
            return Ok(None);
        }

        Ok(Some(UserProfile {
            uid,
            nickname: profile["nickname"]
                .as_str()
                .unwrap_or("网易云用户")
                .to_string(),
            avatar_url: profile["avatarUrl"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
            vip_type: val["account"]["vipType"].as_i64().unwrap_or(0),
        }))
    }

    async fn get_user_playlists(&self, uid: u64) -> Result<Vec<PlaylistSummary>, AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/user/playlist",
                json!({
                    "uid": uid,
                    "limit": 1000,
                    "offset": 0,
                    "includeVideo": true
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            return Err(AppError::Protocol(format!("获取歌单失败: code={code}")));
        }

        let list = val["playlist"]
            .as_array()
            .cloned()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|item| {
                let id = item["id"].as_u64()?;
                let creator_id = item["creator"]["userId"].as_u64().unwrap_or(0);
                let special_type = item["specialType"].as_i64().unwrap_or(0);
                Some(PlaylistSummary {
                    id,
                    name: item["name"].as_str().unwrap_or("未命名歌单").to_string(),
                    cover_url: item["coverImgUrl"]
                        .as_str()
                        .unwrap_or_default()
                        .to_string(),
                    track_count: item["trackCount"].as_u64().unwrap_or(0),
                    is_liked: special_type == 5,
                    subscribed: creator_id != uid,
                    creator_name: item["creator"]["nickname"]
                        .as_str()
                        .unwrap_or_default()
                        .to_string(),
                })
            })
            .collect();

        Ok(list)
    }

    async fn get_playlist_detail(&self, playlist_id: u64) -> Result<PlaylistDetail, AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/v6/playlist/detail",
                json!({
                    "id": playlist_id,
                    "n": 100000,
                    "s": 0
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            return Err(AppError::Protocol(format!(
                "获取歌单详情失败: code={code}"
            )));
        }

        let pl = &val["playlist"];
        let summary = PlaylistSummary {
            id: pl["id"].as_u64().unwrap_or(playlist_id),
            name: pl["name"].as_str().unwrap_or("未命名歌单").to_string(),
            cover_url: pl["coverImgUrl"].as_str().unwrap_or_default().to_string(),
            track_count: pl["trackCount"].as_u64().unwrap_or(0),
            is_liked: pl["specialType"].as_i64().unwrap_or(0) == 5,
            subscribed: pl["subscribed"].as_bool().unwrap_or(false),
            creator_name: pl["creator"]["nickname"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
        };

        let track_ids: Vec<u64> = pl["trackIds"]
            .as_array()
            .map(|arr| arr.iter().filter_map(|x| x["id"].as_u64()).collect())
            .unwrap_or_default();

        let chunks: Vec<Vec<u64>> = track_ids.chunks(400).map(|c| c.to_vec()).collect();
        let semaphore = Arc::new(Semaphore::new(4));
        let mut join_set = JoinSet::new();

        for (idx, chunk) in chunks.into_iter().enumerate() {
            let client = self.client.clone();
            let sem = Arc::clone(&semaphore);
            join_set.spawn(async move {
                let _permit = sem
                    .acquire()
                    .await
                    .map_err(|e| AppError::Protocol(format!("并发信号量异常: {e}")))?;
                let c_param: Vec<Value> = chunk.iter().map(|id| json!({ "id": id })).collect();
                let c_str = serde_json::to_string(&c_param).unwrap_or_else(|_| "[]".to_string());
                let (song_val, _) = client
                    .eapi_post(
                        MAIN_HOST,
                        "/api/v3/song/detail",
                        json!({ "c": c_str }),
                        ClientProfile::Pc,
                    )
                    .await?;

                let mut priv_map: HashMap<u64, &Value> = HashMap::new();
                if let Some(privs) = song_val["privileges"].as_array() {
                    for p in privs {
                        if let Some(id) = p["id"].as_u64() {
                            priv_map.insert(id, p);
                        }
                    }
                }

                let mut part = Vec::with_capacity(chunk.len());
                if let Some(songs) = song_val["songs"].as_array() {
                    for s in songs {
                        let id = s["id"].as_u64().unwrap_or(0);
                        let priv_opt = priv_map.get(&id).copied();
                        part.push(parse_track(s, priv_opt));
                    }
                }
                Ok::<(usize, Vec<Track>), AppError>((idx, part))
            });
        }

        let mut ordered_parts: Vec<(usize, Vec<Track>)> = Vec::new();
        while let Some(res) = join_set.join_next().await {
            let part = res.map_err(|e| AppError::Protocol(format!("拉取歌单任务异常: {e}")))??;
            ordered_parts.push(part);
        }
        ordered_parts.sort_by_key(|(idx, _)| *idx);

        let tracks: Vec<Track> = ordered_parts.into_iter().flat_map(|(_, p)| p).collect();

        Ok(PlaylistDetail {
            summary,
            tracks,
            updated_at: Utc::now().timestamp(),
        })
    }

    async fn search_tracks(
        &self,
        keyword: &str,
        limit: u32,
        offset: u32,
    ) -> Result<SearchResult, AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/cloudsearch/pc",
                json!({
                    "s": keyword,
                    "type": 1,
                    "limit": limit,
                    "offset": offset,
                    "total": true
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            return Err(AppError::Protocol(format!("搜索失败: code={code}")));
        }

        let result = &val["result"];
        let total = result["songCount"].as_u64().unwrap_or(0);
        let tracks = result["songs"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|s| parse_track(s, s.get("privilege")))
                    .collect()
            })
            .unwrap_or_default();

        Ok(SearchResult { tracks, total })
    }

    async fn get_song_url(
        &self,
        song_id: u64,
        level: QualityLevel,
    ) -> Result<Option<StreamInfo>, AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                STREAM_HOST,
                "/api/song/enhance/player/url/v1",
                json!({
                    "ids": format!("[{song_id}]"),
                    "level": level.as_str(),
                    "encodeType": "flac"
                }),
                ClientProfile::Android,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            return Err(AppError::Protocol(format!(
                "获取歌曲播放链接失败: code={code}"
            )));
        }

        let item = match val["data"].as_array().and_then(|a| a.first()) {
            Some(v) => v,
            None => return Ok(None),
        };

        let url = item["url"].as_str().unwrap_or_default().to_string();
        if url.is_empty() {
            return Ok(None);
        }

        let trial = &item["freeTrialInfo"];
        let is_trial = !trial.is_null();

        Ok(Some(StreamInfo {
            song_id,
            url,
            level: QualityLevel::from_api_str(item["level"].as_str().unwrap_or("standard")),
            format: item["type"].as_str().unwrap_or("mp3").to_lowercase(),
            bitrate_kbps: (item["br"].as_u64().unwrap_or(0) / 1000) as u32,
            size_bytes: item["size"].as_u64().unwrap_or(0),
            duration_ms: item["time"].as_u64().unwrap_or(0),
            is_trial,
            trial_start_ms: trial["start"].as_u64(),
            trial_end_ms: trial["end"].as_u64(),
        }))
    }

    async fn get_daily_recommend(&self) -> Result<DailyRecommendResult, AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/v3/discovery/recommend/songs",
                json!({}),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            return Err(AppError::Protocol(format!(
                "获取每日推荐失败: code={code}"
            )));
        }

        let data = &val["data"];
        let mut reason_map: HashMap<u64, String> = HashMap::new();
        if let Some(reasons) = data["recommendReasons"].as_array() {
            for r in reasons {
                if let (Some(id), Some(reason)) = (r["songId"].as_u64(), r["reason"].as_str()) {
                    if !reason.trim().is_empty() {
                        reason_map.insert(id, reason.trim().to_string());
                    }
                }
            }
        }

        let tracks = data["dailySongs"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .map(|s| {
                        let track = parse_track(s, s.get("privilege"));
                        let reason = reason_map.get(&track.id).cloned().or_else(|| {
                            s["reason"]
                                .as_str()
                                .map(str::trim)
                                .filter(|r| !r.is_empty())
                                .map(ToString::to_string)
                        });
                        RecommendedTrack { track, reason }
                    })
                    .collect()
            })
            .unwrap_or_default();

        Ok(DailyRecommendResult {
            day_key: current_recommend_day_key(),
            tracks,
            updated_at: Utc::now().timestamp(),
        })
    }

    async fn get_song_lyric(&self, song_id: u64) -> Result<LyricData, AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/song/lyric",
                json!({
                    "id": song_id,
                    "cp": false,
                    "lv": -1,
                    "tv": -1,
                    "rv": -1,
                    "kv": -1
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            return Err(AppError::Protocol(format!("获取歌词失败: code={code}")));
        }

        let nolyric = val["nolyric"].as_bool().unwrap_or(false);
        let raw_lrc = val["lrc"]["lyric"].as_str().unwrap_or_default();
        let raw_tlyric = val["tlyric"]["lyric"].as_str();
        let raw_romalrc = val["romalrc"]["lyric"].as_str();

        Ok(parse_lrc_bundle(
            song_id,
            raw_lrc,
            raw_tlyric,
            raw_romalrc,
            nolyric,
        ))
    }

    async fn get_liked_song_ids(&self, uid: u64) -> Result<Vec<u64>, AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/song/like/get",
                json!({ "uid": uid }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            return Err(AppError::Protocol(format!(
                "获取喜欢列表失败: code={code}"
            )));
        }

        let ids = val["ids"]
            .as_array()
            .map(|arr| arr.iter().filter_map(|v| v.as_u64()).collect())
            .unwrap_or_default();
        Ok(ids)
    }

    async fn set_song_like(&self, song_id: u64, like: bool) -> Result<(), AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/radio/like",
                json!({
                    "alg": "itembased",
                    "trackId": song_id,
                    "like": like,
                    "time": "3"
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            let msg = val["msg"]
                .as_str()
                .or_else(|| val["message"].as_str())
                .unwrap_or("操作失败");
            return Err(AppError::Protocol(format!(
                "喜欢操作失败 (code={code}): {msg}"
            )));
        }
        Ok(())
    }

    async fn manipulate_playlist_tracks(
        &self,
        playlist_id: u64,
        track_ids: &[u64],
        add: bool,
    ) -> Result<(), AppError> {
        if track_ids.is_empty() {
            return Ok(());
        }
        let ids_str = serde_json::to_string(track_ids).unwrap_or_else(|_| "[]".to_string());
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/playlist/manipulate/tracks",
                json!({
                    "op": if add { "add" } else { "del" },
                    "pid": playlist_id,
                    "trackIds": ids_str,
                    "imme": "true"
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"]
            .as_i64()
            .or_else(|| val["body"]["code"].as_i64())
            .unwrap_or(-1);
        if code != 200 {
            if add && code == 502 {
                return Err(AppError::Protocol("歌曲已在该歌单中".to_string()));
            }
            let msg = val["message"]
                .as_str()
                .or_else(|| val["msg"].as_str())
                .or_else(|| val["body"]["message"].as_str())
                .unwrap_or("操作失败");
            return Err(AppError::Protocol(format!(
                "歌单歌曲操作失败 (code={code}): {msg}"
            )));
        }
        Ok(())
    }

    async fn update_playlist_track_order(
        &self,
        playlist_id: u64,
        track_ids: &[u64],
    ) -> Result<(), AppError> {
        let ids_str = serde_json::to_string(track_ids).unwrap_or_else(|_| "[]".to_string());
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/playlist/manipulate/tracks",
                json!({
                    "pid": playlist_id,
                    "trackIds": ids_str,
                    "op": "update",
                    "imme": "true"
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            let msg = val["message"]
                .as_str()
                .or_else(|| val["msg"].as_str())
                .unwrap_or("更新排序失败");
            return Err(AppError::Protocol(format!(
                "更新歌单排序失败 (code={code}): {msg}"
            )));
        }
        Ok(())
    }

    async fn create_playlist(&self, name: &str, privacy: bool) -> Result<PlaylistSummary, AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/playlist/create",
                json!({
                    "name": name,
                    "privacy": if privacy { "10" } else { "0" },
                    "type": "NORMAL"
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            let msg = val["message"]
                .as_str()
                .or_else(|| val["msg"].as_str())
                .unwrap_or("创建歌单失败");
            return Err(AppError::Protocol(format!(
                "创建歌单失败 (code={code}): {msg}"
            )));
        }

        let pl = &val["playlist"];
        let id = pl["id"].as_u64().or_else(|| val["id"].as_u64()).unwrap_or(0);
        if id == 0 {
            return Err(AppError::Protocol("创建歌单失败：未返回歌单 ID".to_string()));
        }

        Ok(PlaylistSummary {
            id,
            name: pl["name"].as_str().unwrap_or(name).to_string(),
            cover_url: pl["coverImgUrl"].as_str().unwrap_or_default().to_string(),
            track_count: pl["trackCount"].as_u64().unwrap_or(0),
            is_liked: false,
            subscribed: false,
            creator_name: pl["creator"]["nickname"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
        })
    }

    async fn rename_playlist(&self, playlist_id: u64, name: &str) -> Result<(), AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/playlist/update/name",
                json!({
                    "id": playlist_id,
                    "name": name
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            let msg = val["message"]
                .as_str()
                .or_else(|| val["msg"].as_str())
                .unwrap_or("重命名失败");
            return Err(AppError::Protocol(format!(
                "重命名歌单失败 (code={code}): {msg}"
            )));
        }
        Ok(())
    }

    async fn delete_playlist(&self, playlist_id: u64) -> Result<(), AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/playlist/remove",
                json!({
                    "ids": format!("[{playlist_id}]")
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            let msg = val["message"]
                .as_str()
                .or_else(|| val["msg"].as_str())
                .unwrap_or("删除歌单失败");
            return Err(AppError::Protocol(format!(
                "删除歌单失败 (code={code}): {msg}"
            )));
        }
        Ok(())
    }

    async fn get_song_comments(
        &self,
        song_id: u64,
        limit: u32,
        offset: u32,
        before_time: i64,
    ) -> Result<CommentsPage, AppError> {
        let rid = format!("R_SO_4_{song_id}");
        let path = format!("/api/v1/resource/comments/{rid}");
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                &path,
                json!({
                    "rid": rid,
                    "limit": limit,
                    "offset": offset,
                    "beforeTime": before_time
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            return Err(AppError::Protocol(format!("获取评论失败: code={code}")));
        }

        let hot_comments = val["hotComments"]
            .as_array()
            .map(|arr| arr.iter().filter_map(parse_comment).collect())
            .unwrap_or_default();
        let comments = val["comments"]
            .as_array()
            .map(|arr| arr.iter().filter_map(parse_comment).collect())
            .unwrap_or_default();

        Ok(CommentsPage {
            song_id,
            total: val["total"].as_u64().unwrap_or(0),
            has_more: val["more"].as_bool().unwrap_or(false),
            hot_comments,
            comments,
        })
    }

    async fn post_song_comment(
        &self,
        song_id: u64,
        content: &str,
    ) -> Result<Option<SongComment>, AppError> {
        let (val, _) = self
            .client
            .eapi_post_idempotent_connect_only(
                MAIN_HOST,
                "/api/resource/comments/add",
                json!({
                    "threadId": format!("R_SO_4_{song_id}"),
                    "content": content
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            let msg = val["msg"]
                .as_str()
                .or_else(|| val["message"].as_str())
                .unwrap_or("发表评论失败");
            return Err(AppError::Protocol(format!(
                "发表评论失败 (code={code}): {msg}"
            )));
        }

        Ok(parse_comment(&val["comment"]))
    }

    async fn reply_song_comment(
        &self,
        song_id: u64,
        comment_id: u64,
        content: &str,
    ) -> Result<Option<SongComment>, AppError> {
        let (val, _) = self
            .client
            .eapi_post_idempotent_connect_only(
                MAIN_HOST,
                "/api/v1/resource/comments/reply",
                json!({
                    "threadId": format!("R_SO_4_{song_id}"),
                    "commentId": comment_id,
                    "content": content
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            let msg = val["msg"]
                .as_str()
                .or_else(|| val["message"].as_str())
                .unwrap_or("回复评论失败");
            return Err(AppError::Protocol(format!(
                "回复评论失败 (code={code}): {msg}"
            )));
        }

        Ok(parse_comment(&val["comment"]))
    }

    async fn delete_song_comment(&self, song_id: u64, comment_id: u64) -> Result<(), AppError> {
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                "/api/resource/comments/delete",
                json!({
                    "threadId": format!("R_SO_4_{song_id}"),
                    "commentId": comment_id
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            let msg = val["msg"]
                .as_str()
                .or_else(|| val["message"].as_str())
                .unwrap_or("删除评论失败");
            return Err(AppError::Protocol(format!(
                "删除评论失败 (code={code}): {msg}"
            )));
        }
        Ok(())
    }

    async fn like_song_comment(
        &self,
        song_id: u64,
        comment_id: u64,
        like: bool,
    ) -> Result<(), AppError> {
        let path = if like {
            "/api/v1/comment/like"
        } else {
            "/api/v1/comment/unlike"
        };
        let (val, _) = self
            .client
            .eapi_post(
                MAIN_HOST,
                path,
                json!({
                    "threadId": format!("R_SO_4_{song_id}"),
                    "commentId": comment_id
                }),
                ClientProfile::Pc,
            )
            .await?;

        let code = val["code"].as_i64().unwrap_or(-1);
        if code != 200 {
            let msg = val["msg"]
                .as_str()
                .or_else(|| val["message"].as_str())
                .unwrap_or("评论点赞失败");
            return Err(AppError::Protocol(format!(
                "评论点赞失败 (code={code}): {msg}"
            )));
        }
        Ok(())
    }
}

/// 按北京时间（UTC+8）每日 06:00 刷新边界计算推荐日键（YYYY-MM-DD）
pub fn current_recommend_day_key() -> String {
    let cst = FixedOffset::east_opt(8 * 3600).unwrap();
    let shifted = Utc::now().with_timezone(&cst) - Duration::hours(6);
    shifted.format("%Y-%m-%d").to_string()
}

fn parse_track(s: &Value, priv_val: Option<&Value>) -> Track {
    let id = s["id"].as_u64().unwrap_or(0);
    let artists = s["ar"]
        .as_array()
        .or_else(|| s["artists"].as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|a| a["name"].as_str().map(ToString::to_string))
                .collect()
        })
        .unwrap_or_default();

    let album_obj = if !s["al"].is_null() {
        &s["al"]
    } else {
        &s["album"]
    };

    let fee = s["fee"].as_i64().unwrap_or(0);
    let st = priv_val.and_then(|p| p["st"].as_i64()).unwrap_or(0);
    let max_quality = priv_val
        .and_then(|p| p["maxBrLevel"].as_str())
        .map(ToString::to_string);

    Track {
        id,
        name: s["name"].as_str().unwrap_or("未知歌曲").to_string(),
        artists,
        album: album_obj["name"].as_str().unwrap_or_default().to_string(),
        cover_url: album_obj["picUrl"]
            .as_str()
            .unwrap_or_default()
            .to_string(),
        duration_ms: s["dt"]
            .as_u64()
            .or_else(|| s["duration"].as_u64())
            .unwrap_or(0),
        fee,
        available: st >= 0,
        max_quality,
    }
}

fn parse_comment_user(val: &Value) -> CommentUser {
    CommentUser {
        uid: val["userId"].as_u64().unwrap_or(0),
        nickname: val["nickname"].as_str().unwrap_or("网易云用户").to_string(),
        avatar_url: val["avatarUrl"].as_str().unwrap_or_default().to_string(),
    }
}

fn parse_comment(item: &Value) -> Option<SongComment> {
    let comment_id = item["commentId"].as_u64()?;
    let ip_location = item["ipLocation"]["location"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let be_replied = item["beReplied"]
        .as_array()
        .and_then(|arr| arr.first())
        .and_then(|r| {
            let status = r["status"].as_i64().unwrap_or(0);
            let content_opt = r["content"].as_str();
            let deleted = status < 0 || content_opt.is_none();
            Some(RepliedComment {
                comment_id: r["beRepliedCommentId"]
                    .as_u64()
                    .or_else(|| r["commentId"].as_u64())
                    .unwrap_or(0),
                content: content_opt.unwrap_or("该评论已删除").to_string(),
                user: parse_comment_user(&r["user"]),
                deleted,
            })
        });

    Some(SongComment {
        comment_id,
        content: item["content"].as_str().unwrap_or_default().to_string(),
        time_ms: item["time"].as_i64().unwrap_or(0),
        time_str: item["timeStr"].as_str().unwrap_or_default().to_string(),
        liked_count: item["likedCount"].as_u64().unwrap_or(0),
        liked: item["liked"].as_bool().unwrap_or(false),
        ip_location,
        user: parse_comment_user(&item["user"]),
        be_replied,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_recommend_day_key_format() {
        let key = current_recommend_day_key();
        assert_eq!(key.len(), 10);
        assert_eq!(&key[4..5], "-");
        assert_eq!(&key[7..8], "-");
    }

    #[test]
    fn test_parse_comment_variants() {
        let normal = json!({
            "commentId": 1001,
            "content": "好听！",
            "time": 1700000000000i64,
            "timeStr": "2023-11-14",
            "likedCount": 42,
            "liked": true,
            "ipLocation": { "location": "浙江" },
            "user": { "userId": 88, "nickname": "Alice", "avatarUrl": "https://p1.music.126.net/a.jpg" },
            "beReplied": []
        });
        let c1 = parse_comment(&normal).expect("should parse normal comment");
        assert_eq!(c1.comment_id, 1001);
        assert_eq!(c1.liked_count, 42);
        assert!(c1.liked);
        assert_eq!(c1.ip_location.as_deref(), Some("浙江"));
        assert!(c1.be_replied.is_none());

        let with_reply = json!({
            "commentId": 1002,
            "content": "同意",
            "time": 1700000001000i64,
            "timeStr": "刚刚",
            "likedCount": 0,
            "liked": false,
            "ipLocation": { "location": "" },
            "user": { "userId": 99, "nickname": "Bob", "avatarUrl": "" },
            "beReplied": [{
                "beRepliedCommentId": 1001,
                "content": null,
                "status": -5,
                "user": { "userId": 88, "nickname": "Alice", "avatarUrl": "" }
            }]
        });
        let c2 = parse_comment(&with_reply).expect("should parse reply comment");
        assert!(c2.ip_location.is_none());
        let rep = c2.be_replied.expect("should have be_replied");
        assert!(rep.deleted);
        assert_eq!(rep.comment_id, 1001);
    }
}
