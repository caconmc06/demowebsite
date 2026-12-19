use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AmpValidation {
    pub valid: bool,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
    pub components: Vec<String>,
}

const AMP_RUNTIME: &str = "https://cdn.ampproject.org/v0.js";

pub fn validate_amp(source: &str) -> AmpValidation {
    let mut errors = Vec::new();
    let mut warnings = Vec::new();
    let lower = source.to_lowercase();
    if !lower.contains("<!doctype html>") { errors.push("AMP email must include <!doctype html>".into()); }
    if !lower.contains("<html \u{26}#x26;") && !Regex::new(r"<html[^>]*\u{26}#x26;amp4email").unwrap().is_match(source) {
        // Regex-free AMP4EMAIL root check
        if !lower.contains("amp4email") { errors.push("Missing <html amp4email> attribute".into()); }
    }
    if !lower.contains("<head>") || !lower.contains("</head>") { errors.push("AMP document must contain a head section".into()); }
    if !lower.contains(AMP_RUNTIME) { errors.push("Missing AMP runtime script".into()); }
    if !lower.contains("body") { errors.push("AMP document must contain a body".into()); }
    if lower.contains("<script") && !Regex::new(r#"<script[^>]*src=["']https://cdn\.ampproject\.org/v0(?:/[^"']*)?\.js["'][^>]*>"#).unwrap().is_match(source) {
        errors.push("Only the allowed AMP runtime script may be used".into());
    }
    if Regex::new(r"<style\s+amp-custom").unwrap().is_match(source) && !source.contains("</style>") {
        errors.push("amp-custom style block is not closed".into());
    }
    let mut components = Vec::new();
    for name in ["amp-carousel","amp-accordion","amp-form","amp-list","amp-img","amp-bind","amp-selector"] {
        if lower.contains(name) && !components.contains(&name.to_string()) { components.push(name.to_string()); }
    }
    for component in &components {
        if !lower.contains(&format!("'{}'", component)) && !lower.contains(&format!("\"{}\"", component)) {
            warnings.push(format!("Ensure the {} component script is declared in <head>", component));
        }
    }
    if source.len() > 100_000 { warnings.push("AMP messages should stay below common 100 KB size limits".into()); }
    AmpValidation { valid: errors.is_empty(), errors, warnings, components }
}

pub fn boilerplate() -> &'static str {
    r#"<!doctype html>
<html amp4email>
<head>
  <meta charset="utf-8">
  <script async src="https://cdn.ampproject.org/v0.js"></script>
  <style amp4email-boilerplate>body{visibility:hidden}</style>
  <style amp-custom>
  </style>
</head>
<body>
</body>
</html>"#
}
