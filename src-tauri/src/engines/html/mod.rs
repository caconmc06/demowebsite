use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HtmlValidation {
    pub valid: bool,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
}

pub fn validate_html(html: &str, css: &str) -> HtmlValidation {
    let mut errors = Vec::new();
    let mut warnings = Vec::new();
    if html.trim().is_empty() { errors.push("HTML content is empty".into()); }
    if html.contains("<script") { errors.push("Script elements are not allowed in email previews".into()); }
    if html.contains("@import") { warnings.push("CSS @import is commonly unsupported by email clients".into()); }
    if css.contains("position:") { warnings.push("CSS position properties have limited email-client support".into()); }
    if !html.to_lowercase().contains("<table") { warnings.push("Table-based layout is recommended for broad compatibility".into()); }
    let stack = Regex::new(r"</([a-zA-Z][a-zA-Z0-9]*)>").unwrap();
    for cap in stack.captures_iter(html) {
        let tag = &cap[1];
        if !html.to_lowercase().contains(&format!("<{}", tag.to_lowercase())) {
            errors.push(format!("Closing tag </{}> has no matching opening tag", tag));
        }
    }
    HtmlValidation { valid: errors.is_empty(), errors, warnings }
}

pub fn inline_css(html: &str, css: &str) -> String {
    if css.trim().is_empty() { return html.to_string(); }
    let style_tag = format!("<style data-mailforge-inline=\"source\">{}</style>", css);
    if html.to_lowercase().contains("</head>") {
        html.replacen("</head>", &format!("{}</head>", style_tag), 1)
    } else if html.to_lowercase().contains("<body") {
        html.replacen(">", &format!(">{}", style_tag), 1)
    } else {
        format!("{}{}", style_tag, html)
    }
}
