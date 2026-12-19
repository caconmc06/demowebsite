use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SmtpProfile {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub encrypted_password: String,
    pub encryption: String,
    pub auth_method: String,
    pub connect_timeout_ms: u64,
    pub read_timeout_ms: u64,
    pub verify_tls: bool,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DraftRecord {
    pub id: String,
    pub engine: String,
    pub subject: String,
    pub from_name: String,
    pub from_email: String,
    pub recipients: String,
    pub cc: String,
    pub bcc: String,
    pub reply_to: String,
    pub html: String,
    pub css: String,
    pub amp_html: String,
    pub amp_css: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryRecord {
    pub id: String,
    pub engine: String,
    pub subject: String,
    pub recipients: String,
    pub status: String,
    pub smtp_response: Option<String>,
    pub created_at: String,
}

pub fn database_path(app_data: &Path) -> PathBuf {
    app_data.join("mailforge.sqlite3")
}

pub fn open(app_data: &Path) -> Result<Connection, String> {
    std::fs::create_dir_all(app_data).map_err(|e| e.to_string())?;
    let conn = Connection::open(database_path(app_data)).map_err(|e| e.to_string())?;
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = WAL;
         CREATE TABLE IF NOT EXISTS smtp_profiles (
           id TEXT PRIMARY KEY, name TEXT NOT NULL, host TEXT NOT NULL, port INTEGER NOT NULL,
           username TEXT NOT NULL, encrypted_password TEXT NOT NULL, encryption TEXT NOT NULL,
           auth_method TEXT NOT NULL, connect_timeout_ms INTEGER NOT NULL, read_timeout_ms INTEGER NOT NULL,
           verify_tls INTEGER NOT NULL, is_default INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS drafts (
           id TEXT PRIMARY KEY, engine TEXT NOT NULL, subject TEXT NOT NULL, from_name TEXT NOT NULL,
           from_email TEXT NOT NULL, recipients TEXT NOT NULL, cc TEXT NOT NULL, bcc TEXT NOT NULL,
           reply_to TEXT NOT NULL, html TEXT NOT NULL, css TEXT NOT NULL,
           amp_html TEXT NOT NULL, amp_css TEXT NOT NULL, updated_at TEXT NOT NULL
         );"
    ).map_err(|e| e.to_string())?;
    // Separate execute avoids a typo in any one CREATE statement preventing the rest.
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS email_history (
           id TEXT PRIMARY KEY, engine TEXT NOT NULL, subject TEXT NOT NULL, recipients TEXT NOT NULL,
           status TEXT NOT NULL, smtp_response TEXT, created_at TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS queue_jobs (
           id TEXT PRIMARY KEY, status TEXT NOT NULL, payload TEXT NOT NULL,
           attempts INTEGER NOT NULL DEFAULT 0, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
         );"
    ).map_err(|e| e.to_string())?;
    Ok(conn)
}

pub fn save_profile(conn: &Connection, profile: &SmtpProfile) -> Result<(), String> {
    if profile.is_default {
        conn.execute("UPDATE smtp_profiles SET is_default = 0", []).map_err(|e| e.to_string())?;
    }
    conn.execute(
        "INSERT INTO smtp_profiles (id,name,host,port,username,encrypted_password,encryption,auth_method,connect_timeout_ms,read_timeout_ms,verify_tls,is_default)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)
         ON CONFLICT(id) DO UPDATE SET name=?2,host=?3,port=?4,username=?5,encrypted_password=?6,encryption=?7,
         auth_method=?8,connect_timeout_ms=?9,read_timeout_ms=?10,verify_tls=?11,is_default=?12",
        params![profile.id,profile.name,profile.host,profile.port,profile.username,profile.encrypted_password,
                profile.encryption,profile.auth_method,profile.connect_timeout_ms,profile.read_timeout_ms,
                profile.verify_tls as i32,profile.is_default as i32],
    ).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_profiles(conn: &Connection) -> Result<Vec<SmtpProfile>, String> {
    let mut stmt = conn.prepare(
        "SELECT id,name,host,port,username,encrypted_password,encryption,auth_method,connect_timeout_ms,read_timeout_ms,verify_tls,is_default
         FROM smtp_profiles ORDER BY is_default DESC, name ASC"
    ).map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |r| Ok(SmtpProfile {
        id:r.get(0)?, name:r.get(1)?, host:r.get(2)?, port:r.get(3)?, username:r.get(4)?,
        encrypted_password:r.get(5)?, encryption:r.get(6)?, auth_method:r.get(7)?,
        connect_timeout_ms:r.get(8)?, read_timeout_ms:r.get(9)?, verify_tls:r.get::<_,i32>(10)? != 0,
        is_default:r.get::<_,i32>(11)? != 0,
    })).map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

pub fn delete_profile(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("DELETE FROM smtp_profiles WHERE id=?1", params![id]).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn save_history(conn: &Connection, record: &HistoryRecord) -> Result<(), String> {
    conn.execute(
        "INSERT INTO email_history(id,engine,subject,recipients,status,smtp_response,created_at)
         VALUES(?1,?2,?3,?4,?5,?6,?7)",
        params![record.id,record.engine,record.subject,record.recipients,record.status,record.smtp_response,record.created_at],
    ).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_history(conn: &Connection) -> Result<Vec<HistoryRecord>, String> {
    let mut stmt = conn.prepare(
        "SELECT id,engine,subject,recipients,status,smtp_response,created_at
         FROM email_history ORDER BY created_at DESC LIMIT 500"
    ).map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |r| Ok(HistoryRecord {
        id:r.get(0)?, engine:r.get(1)?, subject:r.get(2)?, recipients:r.get(3)?,
        status:r.get(4)?, smtp_response:r.get(5)?, created_at:r.get(6)?,
    })).map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}
