use aes_gcm::{Aes256Gcm, Key, KeyInit, Nonce};
use aes_gcm::aead::{Aead, OsRng};
use aes_gcm::aead::rand_core::RngCore;
use base64::{engine::general_purpose::STANDARD, Engine};
use std::fs;
use std::path::{Path, PathBuf};

pub fn key_path(app_data: &Path) -> PathBuf {
    app_data.join(".mailforge.key")
}

fn load_key(app_data: &Path) -> Result<[u8; 32], String> {
    fs::create_dir_all(app_data).map_err(|e| e.to_string())?;
    let path = key_path(app_data);
    if path.exists() {
        let raw = fs::read(&path).map_err(|e| e.to_string())?;
        let mut key = [0u8; 32];
        if raw.len() != 32 { return Err("Invalid credential key".into()); }
        key.copy_from_slice(&raw);
        return Ok(key);
    }
    let mut key = [0u8; 32];
    OsRng.fill_bytes(&mut key);
    fs::write(&path, key).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string())?;
    }
    Ok(key)
}

pub fn encrypt_secret(app_data: &Path, plaintext: &str) -> Result<String, String> {
    let key = load_key(app_data)?;
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key));
    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let ciphertext = cipher.encrypt(Nonce::from_slice(&nonce_bytes), plaintext.as_bytes())
        .map_err(|_| "Failed to encrypt credential")?;
    Ok(format!("{}{}",
        STANDARD.encode(nonce_bytes),
        STANDARD.encode(ciphertext)
    ))
}

pub fn decrypt_secret(app_data: &Path, encoded: &str) -> Result<String, String> {
    if encoded.len() < 16 { return Err("Invalid encrypted credential".into()); }
    let key = load_key(app_data)?;
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&key));
    // 16-byte Base64 nonce prefix (12 bytes = 16 chars)
    let nonce_bytes = STANDARD.decode(&encoded[..16]).map_err(|_| "Invalid credential encoding")?;
    let ciphertext = STANDARD.decode(&encoded[16..]).map_err(|_| "Invalid credential encoding")?;
    let plaintext = cipher.decrypt(Nonce::from_slice(&nonce_bytes), ciphertext.as_ref())
        .map_err(|_| "Failed to decrypt credential")?;
    String::from_utf8(plaintext).map_err(|_| "Invalid credential data".into())
}

pub fn mask_sensitive(input: &str) -> String {
    let mut out = input.to_string();
    for key in ["password", "pass", "credential", "authorization"] {
        let re = regex::Regex::new(&format!(r"(?i)({key}\s*[=:]\s*)[^\s,&]+")).ok();
        if let Some(re) = re {
            out = re.replace_all(&out, "${1}[REDACTED]").to_string();
        }
    }
    out
}
