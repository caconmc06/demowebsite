mod engines;
mod mail;
mod security;
mod storage;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{Manager, State};
use uuid::Uuid;

#[derive(Default)]
struct AppState {
  cancelled: Mutex<HashMap<String, bool>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SmtpProfileInput {
  id: Option<String>,
  name: String,
  host: String,
  port: u16,
  username: String,
  password: String,
  encryption: String,
  auth_method: String,
  connect_timeout_ms: u64,
  read_timeout_ms: u64,
  verify_tls: bool,
  is_default: bool,
}

fn app_data(app: tauri::AppHandle) -> Result<std::path::PathBuf, String> {
  app.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command]
fn validate_html(html: String, css: String) -> engines::html::HtmlValidation {
  engines::html::validate_html(&html, &css)
}

#[tauri::command]
fn inline_html_css(html: String, css: String) -> String {
  engines::html::inline_css(&html, &css)
}

#[tauri::command]
fn validate_amp(source: String) -> engines::amp::AmpValidation {
  engines::amp::validate_amp(&source)
}

#[tauri::command]
fn amp_boilerplate() -> String {
  engines::amp::boilerplate().to_string()
}

#[tauri::command]
fn smtp_profile_save(app: tauri::AppHandle, input: SmtpProfileInput) -> Result<storage::SmtpProfile, String> {
  let data = app_data(app.clone())?;
  let encrypted = security::encrypt_secret(&data, &input.password)?;
  let profile = storage::SmtpProfile {
    id: input.id.unwrap_or_else(|| Uuid::new_v4().to_string()),
    name: input.name,
    host: input.host,
    port: input.port,
    username: input.username,
    encrypted_password: encrypted,
    encryption: input.encryption,
    auth_method: input.auth_method,
    connect_timeout_ms: input.connect_timeout_ms,
    read_timeout_ms: input.read_timeout_ms,
    verify_tls: input.verify_tls,
    is_default: input.is_default,
  };
  let conn = storage::open(&data)?;
  storage::save_profile(&conn, &profile)?;
  Ok(profile)
}

#[tauri::command]
fn smtp_profiles(app: tauri::AppHandle) -> Result<Vec<storage::SmtpProfile>, String> {
  let data = app_data(app)?;
  let conn = storage::open(&data)?;
  storage::list_profiles(&conn)
}

#[tauri::command]
fn smtp_profile_delete(app: tauri::AppHandle, id: String) -> Result<(), String> {
  let data = app_data(app)?;
  let conn = storage::open(&data)?;
  storage::delete_profile(&conn, &id)
}

#[tauri::command]
async fn smtp_test(app: tauri::AppHandle, profile_id: String) -> Result<String, String> {
  let data = app_data(app)?;
  let conn = storage::open(&data)?;
  let profiles = storage::list_profiles(&conn)?;
  let profile = profiles.into_iter().find(|p| p.id == profile_id)
    .ok_or_else(|| "SMTP profile not found".to_string())?;
  let password = security::decrypt_secret(&data, &profile.encrypted_password)?;
  let masked_profile = profile.clone();
  let result = tokio::task::spawn_blocking(move || {
    smtp_test_sync(&masked_profile, &password)
  }).await.map_err(|e| e.to_string())??;
  Ok(result)
}

fn smtp_test_sync(profile: &storage::SmtpProfile, password: &str) -> Result<String, String> {
  use lettre::{SmtpTransport, Transport};
  use lettre::transport::smtp::authentication::Credentials;
  let creds = Credentials::new(profile.username.clone(), password.to_string());
  let tls = match profile.encryption.to_lowercase().as_str() {
    "ssl" => lettre::transport::smtp::client::Tls::Wrapper(
      lettre::transport::smtp::client::TlsParameters::new(profile.host.clone()).map_err(|e| e.to_string())?
    ),
    "starttls" => lettre::transport::smtp::client::Tls::Required(
      lettre::transport::smtp::client::TlsParameters::new(profile.host.clone()).map_err(|e| e.to_string())?
    ),
    "none" => lettre::transport::smtp::client::Tls::None,
    _ => return Err("Unsupported encryption mode".into()),
  };
  let transport = SmtpTransport::builder_dangerous(&profile.host)
    .port(profile.port).tls(tls).credentials(creds)
    .timeout(Some(std::time::Duration::from_millis(profile.connect_timeout_ms.max(1000))))
    .build();
  transport.test_connection().map(|ok| if ok {
    "SMTP connection and authentication succeeded".to_string()
  } else {
    "SMTP server responded, but test connection was rejected".to_string()
  }).map_err(|e| security::mask_sensitive(&e.to_string()))
}

#[tauri::command]
async fn send_email(app: tauri::AppHandle, input: mail::SendEmailInput) -> Result<mail::SendResult, String> {
  if input.recipients.is_empty() { return Err("At least one recipient is required".into()); }
  let data = app_data(app.clone())?;
  let conn = storage::open(&data)?;
  let profiles = storage::list_profiles(&conn)?;
  let profile = profiles.iter().find(|p| p.id == input.smtp_profile_id)
    .or_else(|| profiles.iter().find(|p| p.is_default))
    .or_else(|| profiles.first())
    .ok_or_else(|| "No SMTP profile configured".to_string())?;
  let password = security::decrypt_secret(&data, &profile.encrypted_password)?;
  let profile_send = profile.clone();
  let send_input = input.clone();
  let result = mail::send_email(&profile_send, &password, &send_input).await?;
  let record = storage::HistoryRecord {
    id: Uuid::new_v4().to_string(),
    engine: input.engine,
    subject: input.subject,
    recipients: input.recipients.join(","),
    status: if result.accepted { "accepted" } else { "rejected" }.into(),
    smtp_response: Some(result.response.clone()),
    created_at: Utc::now().to_rfc3339(),
  };
  let _ = storage::save_history(&conn, &record);
  Ok(result)
}

#[tauri::command]
fn email_history(app: tauri::AppHandle) -> Result<Vec<storage::HistoryRecord>, String> {
  let data = app_data(app)?;
  let conn = storage::open(&data)?;
  storage::list_history(&conn)
}

#[tauri::command]
fn mime_check(input: mail::SendEmailInput) -> Result<String, String> {
  mail::test_mime(&input)
}

#[tauri::command]
fn cancel_job(_state: State<'_, AppState>, job_id: String) -> Result<bool, String> {
  let mut jobs = _state.cancelled.lock().map_err(|_| "Queue state unavailable".to_string())?;
  jobs.insert(job_id, true);
  Ok(true)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .manage(AppState::default())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build(),
        )?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      validate_html, inline_html_css, validate_amp, amp_boilerplate,
      smtp_profile_save, smtp_profiles, smtp_profile_delete, smtp_test,
      send_email, email_history, mime_check, cancel_job
    ])
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
