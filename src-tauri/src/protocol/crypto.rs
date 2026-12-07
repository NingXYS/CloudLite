use aes::cipher::{block_padding::Pkcs7, BlockDecryptMut, BlockEncryptMut, KeyInit};
use aes::Aes128;
use md5::{Digest, Md5};
use thiserror::Error;

const EAPI_KEY: &[u8; 16] = b"e82ckenh8dichen8";
const EAPI_SEPARATOR: &str = "-36cd479b6b5-";

#[derive(Debug, Error)]
pub enum CryptoError {
    #[error("JSON 序列化失败: {0}")]
    Json(#[from] serde_json::Error),

    #[error("AES 加密失败")]
    EncryptFailed,

    #[error("AES 解密失败")]
    DecryptFailed,
}

/// 将 eapi 请求体加密为大写 Hex 的 `params` 字段
pub fn eapi_encrypt(api_path: &str, payload: &serde_json::Value) -> Result<String, CryptoError> {
    let json_str = serde_json::to_string(payload)?;
    let sign_src = format!("nobody{api_path}use{json_str}md5forencrypt");

    let mut hasher = Md5::new();
    hasher.update(sign_src.as_bytes());
    let digest = hex::encode(hasher.finalize());

    let plain = format!("{api_path}{EAPI_SEPARATOR}{json_str}{EAPI_SEPARATOR}{digest}");
    let plain_bytes = plain.as_bytes();

    // 预留一个 AES block 空间用于 PKCS#7 填充
    let mut buf = vec![0u8; plain_bytes.len() + 16];
    buf[..plain_bytes.len()].copy_from_slice(plain_bytes);

    let cipher = ecb::Encryptor::<Aes128>::new_from_slice(EAPI_KEY)
        .map_err(|_| CryptoError::EncryptFailed)?;
    let encrypted = cipher
        .encrypt_padded_mut::<Pkcs7>(&mut buf, plain_bytes.len())
        .map_err(|_| CryptoError::EncryptFailed)?;

    Ok(hex::encode_upper(encrypted))
}

/// 解密 eapi 返回的二进制密文
pub fn eapi_decrypt(ciphertext: &[u8]) -> Result<Vec<u8>, CryptoError> {
    let mut buf = ciphertext.to_vec();
    let cipher = ecb::Decryptor::<Aes128>::new_from_slice(EAPI_KEY)
        .map_err(|_| CryptoError::DecryptFailed)?;
    let decrypted = cipher
        .decrypt_padded_mut::<Pkcs7>(&mut buf)
        .map_err(|_| CryptoError::DecryptFailed)?;
    Ok(decrypted.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn test_eapi_encrypt_and_decrypt_roundtrip() {
        let path = "/api/song/enhance/player/url/v1";
        let payload = json!({
            "ids": "[2058263030]",
            "level": "lossless",
            "encodeType": "flac"
        });

        let hex_params = eapi_encrypt(path, &payload).expect("encrypt should succeed");
        assert!(!hex_params.is_empty());
        assert!(hex_params.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_lowercase()));

        let raw = hex::decode(&hex_params).expect("valid hex");
        let decrypted = eapi_decrypt(&raw).expect("decrypt should succeed");
        let text = String::from_utf8(decrypted).expect("utf8");

        let parts: Vec<&str> = text.split(EAPI_SEPARATOR).collect();
        assert_eq!(parts.len(), 3);
        assert_eq!(parts[0], path);
        let parsed: serde_json::Value = serde_json::from_str(parts[1]).unwrap();
        assert_eq!(parsed["level"], "lossless");
        assert_eq!(parts[2].len(), 32);
    }
}
