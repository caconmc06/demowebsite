use lettre::{Message, Transport, SmtpTransport, message::{header::ContentType, MultiPart, SinglePart, Attachment}};
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AttachmentInput {
    pub filename: String,
    pub mime_type: String,
    pub base64_data: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SendEmailInput {
    pub engine: String,
    pub smtp_profile_id: String,
    pub sender_name: String,
    pub sender_email: String,
    pub recipients: Vec<String>,
    pub cc: Vec<String>,
    pub bcc: Vec<String>,
    pub reply_to: Option<String>,
    pub subject: String,
    pub plain_text: String,
    pub html: Option<String>,
    pub amp_html: Option<String>,
    pub attachments: Vec<AttachmentInput>,
    pub custom_headers: std::collections::HashMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SendResult {
    pub accepted: bool,
    pub response: String,
    pub message_id: Option<String>,
}

fn validate_address(address: &str) -> Result<lettre::Address, String> {
    if address.chars().any(|c| c == '\r' || c == '\n') {
        return Err("Header injection characters are not allowed".into());
    }
    address.parse::<lettre::Address>().map_err(|_| format!("Invalid recipient address: {address}"))
}

fn transport_for(profile: &crate::storage::SmtpProfile, password: &str) -> Result<SmtpTransport, String> {
    let creds = lettre::transport::smtp::authentication::Credentials::new(
        profile.username.clone(),
        password.to_string(),
    );
    let tls = match profile.encryption.to_lowercase().as_str() {
        "ssl" => lettre::transport::smtp::client::Tls::Wrapper(
            lettre::transport::smtp::client::TlsParameters::new(profile.host.clone())
                .map_err(|e| e.to_string())?,
        ),
        "starttls" => lettre::transport::smtp::client::Tls::Required(
            lettre::transport::smtp::client::TlsParameters::new(profile.host.clone())
                .map_err(|e| e.to_string())?,
        ),
        "none" => lettre::transport::smtp::client::Tls::None,
        _ => return Err("Unsupported SMTP encryption mode".into()),
    };
    Ok(SmtpTransport::builder_dangerous(&profile.host)
        .port(profile.port)
        .tls(tls)
        .credentials(creds)
        .timeout(Some(Duration::from_millis(profile.connect_timeout_ms.max(1000))))
        .build())
}

pub async fn send_email(
    profile: &crate::storage::SmtpProfile,
    password: &str,
    input: &SendEmailInput,
) -> Result<SendResult, String> {
    let sender = validate_address(&input.sender_email)?;
    let mut builder = Message::builder()
        .from(format!("{} <{}>", input.sender_name, sender).parse().map_err(|e| format!("{e}"))?)
        .subject(input.subject.clone());

    for recipient in &input.recipients {
        builder = builder.to(validate_address(recipient)?.to_string().parse().map_err(|e| format!("{e}"))?);
    }
    for cc in &input.cc {
        builder = builder.cc(validate_address(cc)?.to_string().parse().map_err(|e| format!("{e}"))?);
    }
    for bcc in &input.bcc {
        builder = builder.bcc(validate_address(bcc)?.to_string().parse().map_err(|e| format!("{e}"))?);
    }
    if let Some(reply) = &input.reply_to {
        builder = builder.reply_to(validate_address(reply)?.to_string().parse().map_err(|e| format!("{e}"))?);
    }
    for (name, value) in &input.custom_headers {
        if name.chars().any(|c| c == ':' || c == '\r' || c == '\n') {
            return Err("Invalid custom header name".into());
        }
        if value.contains('\r') || value.contains('\n') {
            return Err("Header injection characters are not allowed".into());
        }
        builder = builder.header(lettre::message::header::CustomHeader::new(name.clone(), value.clone()));
    }

    let plain = SinglePart::plain(input.plain_text.clone());
    let alternative = if input.engine == "amp" {
        let amp = SinglePart::builder()
            .header(ContentType::parse("text/x-amp-html").map_err(|e| e.to_string())?)
            .body(input.amp_html.clone().unwrap_or_default());
        let html = SinglePart::builder()
            .header(ContentType::parse("text/html; charset=utf-8").map_err(|e| e.to_string())?)
            .body(input.html.clone().unwrap_or_else(|| input.plain_text.clone()));
        MultiPart::alternative().singlepart(plain).singlepart(amp).singlepart(html)
    } else {
        let html = SinglePart::builder()
            .header(ContentType::parse("text/html; charset=utf-8").map_err(|e| e.to_string())?)
            .body(input.html.clone().unwrap_or_else(|| input.plain_text.clone()));
        MultiPart::alternative().singlepart(plain).singlepart(html)
    };

    let mut attachments = Vec::<Attachment>::new();
    for item in &input.attachments {
        let bytes = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, &item.base64_data)
            .map_err(|_| "Invalid attachment Base64 data")?;
        if bytes.len() > 25 * 1024 * 1024 { return Err("Attachment exceeds 25 MB".into()); }
        let content_type = item.mime_type.parse::<ContentType>().unwrap_or(ContentType::TEXT_PLAIN);
        attachments.push(Attachment::new(item.filename.clone()).body(bytes, content_type));
    }
    let multipart = if attachments.is_empty() {
        alternative
    } else {
        let mut mixed = MultiPart::mixed().multipart(alternative);
        for attachment in attachments { mixed = mixed.singlepart(attachment.into()); }
        mixed
    };
    let message = builder.multipart(multipart).map_err(|e| e.to_string())?;
    let transport = transport_for(profile, password)?;
    let response = transport.send(&message).map_err(|e| {
        let masked = crate::security::mask_sensitive(&e.to_string());
        format!("SMTP delivery failed: {masked}")
    })?;
    Ok(SendResult {
        accepted: !response.is_negative(),
        response: response.code().to_string(),
        message_id: message.message_id().map(|v| v.to_string()),
    })
}

pub fn test_mime(input: &SendEmailInput) -> Result<String, String> {
    let count = if input.attachments.is_empty() { 0 } else { input.attachments.len() };
    Ok(format!(
        "MIME structure: multipart/{}; engine={}; attachments={}; plain=text/plain; amp={}; html=text/html",
        if count > 0 { "mixed" } else { "alternative" },
        input.engine,
        count,
        if input.engine == "amp" { "text/x-amp-html" } else { "not present" }
    ))
}
