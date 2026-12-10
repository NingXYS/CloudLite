#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn ensure_loopback_no_proxy() {
    for key in ["NO_PROXY", "no_proxy"] {
        let existing = std::env::var(key).unwrap_or_default();
        let mut items: Vec<String> = existing
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        for required in ["127.0.0.1", "localhost", "::1"] {
            if !items.iter().any(|item| item.eq_ignore_ascii_case(required)) {
                items.push(required.to_string());
            }
        }
        std::env::set_var(key, items.join(","));
    }
}

fn main() {
    // 确保 WebKitGTK 与 GStreamer 绝不把 127.0.0.1 本地封面/音频流代理转发到外部/FlClash 代理端口
    ensure_loopback_no_proxy();

    cloudlite_lib::run();
}
