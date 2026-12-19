# MAILFORGE PHP

MAILFORGE is a pure PHP, HTML, CSS and JavaScript email composer.

## Requirements

- PHP 8.2 or newer
- PHP extensions: `mbstring`, `openssl`, `pdo_sqlite`, `sqlite3`
- Apache with `mod_rewrite` and `mod_headers` for clean URLs, or PHP's built-in server

## Run locally

```bash
php -S 127.0.0.1:8080 -t .
```

Open `http://127.0.0.1:8080/`.

## Features

- HTML and AMP email composers
- Live preview
- HTML/CSS/AMP import and export
- Drafts, templates, queue and submission history
- SQLite storage
- SMTP profiles and AES-256-GCM credential encryption
- TLS verification and PLAIN, LOGIN or CRAM-MD5 authentication
- CSRF protection and security headers
- Clean routes and custom error pages

## GitHub hosting

GitHub Pages supports static files only and cannot execute PHP or SQLite.
Use a PHP-capable host such as a VPS, shared hosting, Render, Railway or a container platform.

The GitHub Actions workflow in `.github/workflows/php.yml` validates PHP syntax and starts the application with PHP's built-in server.
