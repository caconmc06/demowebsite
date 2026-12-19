<?php
declare(strict_types=1);

session_start();
header('Content-Type: application/json; charset=utf-8');
if (empty($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
}

function respond(mixed $value, int $status = 200): never {
    http_response_code($status);
    echo json_encode($value, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function bad_request(string $message): never {
    respond(['ok' => false, 'error' => $message], 400);
}

function uuid(): string {
    $bytes = random_bytes(16);
    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
    $hex = bin2hex($bytes);
    return substr($hex, 0, 8) . '-' . substr($hex, 8, 4) . '-' . substr($hex, 12, 4) . '-' . substr($hex, 16, 4) . '-' . substr($hex, 20);
}

function input_json(): array {
    $raw = file_get_contents('php://input');
    $data = json_decode($raw ?: '{}', true);
    if (!is_array($data)) {
        bad_request('Invalid JSON request');
    }
    return $data;
}

function require_csrf(array $input): void {
    $token = $input['csrf'] ?? ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    if (!hash_equals($_SESSION['csrf'] ?? '', (string) $token)) {
        bad_request('Invalid CSRF token');
    }
}

$dataDir = __DIR__ . '/data';
if (!is_dir($dataDir) && !mkdir($dataDir, 0700, true)) {
    respond(['ok' => false, 'error' => 'Unable to create data directory'], 500);
}

try {
    $db = new PDO('sqlite:' . $dataDir . '/mailforge.sqlite', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
} catch (Throwable $e) {
    respond(['ok' => false, 'error' => 'Unable to open database'], 500);
}

$db->exec(
    'CREATE TABLE IF NOT EXISTS smtp_profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        host TEXT NOT NULL,
        port INTEGER NOT NULL,
        username TEXT NOT NULL,
        encrypted_password TEXT NOT NULL,
        encryption TEXT NOT NULL,
        auth_method TEXT NOT NULL,
        connect_timeout_ms INTEGER NOT NULL,
        read_timeout_ms INTEGER NOT NULL,
        verify_tls INTEGER NOT NULL,
        is_default INTEGER NOT NULL
     );
     CREATE TABLE IF NOT EXISTS email_history (
        id TEXT PRIMARY KEY,
        engine TEXT NOT NULL,
        subject TEXT NOT NULL,
        recipients TEXT NOT NULL,
        status TEXT NOT NULL,
        smtp_response TEXT,
        created_at TEXT NOT NULL
     );
     CREATE TABLE IF NOT EXISTS templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        engine TEXT NOT NULL,
        html TEXT NOT NULL,
        css TEXT NOT NULL,
        amp TEXT NOT NULL,
        amp_css TEXT NOT NULL,
        updated_at TEXT NOT NULL
     );
     CREATE TABLE IF NOT EXISTS drafts (
        id TEXT PRIMARY KEY,
        engine TEXT NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
     );
     CREATE TABLE IF NOT EXISTS queue_jobs (
        id TEXT PRIMARY KEY,
        subject TEXT NOT NULL,
        recipients TEXT NOT NULL,
        status TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        payload TEXT,
        created_at TEXT NOT NULL
     );
     CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
     );'
);

function encryption_key(string $dataDir): string {
    $keyFile = $dataDir . '/.smtp-key';
    if (!is_file($keyFile)) {
        $key = random_bytes(32);
        file_put_contents($keyFile, base64_encode($key), LOCK_EX);
        chmod($keyFile, 0600);
    } else {
        $key = base64_decode((string) file_get_contents($keyFile), true);
        if (!is_string($key) || strlen($key) !== 32) {
            throw new RuntimeException('Invalid SMTP encryption key');
        }
    }
    return $key;
}

function encrypt_secret(string $plain, string $key): string {
    $nonce = random_bytes(12);
    $tag = '';
    $cipher = openssl_encrypt($plain, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $nonce, $tag);
    if ($cipher === false) {
        throw new RuntimeException('Unable to encrypt secret');
    }
    return base64_encode($nonce . $tag . $cipher);
}

function decrypt_secret(string $encoded, string $key): string {
    $raw = base64_decode($encoded, true);
    if ($raw === false || strlen($raw) < 28) {
        throw new RuntimeException('Invalid encrypted secret');
    }
    $nonce = substr($raw, 0, 12);
    $tag = substr($raw, 12, 16);
    $cipher = substr($raw, 28);
    $plain = openssl_decrypt($cipher, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $nonce, $tag);
    if ($plain === false) {
        throw new RuntimeException('Unable to decrypt secret');
    }
    return $plain;
}

function smtp_read($socket, int $timeout): array {
    stream_set_timeout($socket, $timeout);
    $lines = [];
    while (!feof($socket)) {
        $line = fgets($socket, 8192);
        if ($line === false) {
            break;
        }
        $lines[] = rtrim($line, "\r\n");
        if (strlen($line) >= 4 && ($line[3] === ' ' || ctype_digit($line[0]) === false)) {
            break;
        }
    }
    $meta = stream_get_meta_data($socket);
    if (!empty($meta['timed_out'])) {
        throw new RuntimeException('SMTP connection timed out');
    }
    $code = (int) substr($lines[0] ?? '', 0, 3);
    if ($code === 0) {
        throw new RuntimeException('SMTP server closed the connection');
    }
    return [$code, implode("\n", $lines)];
}

function smtp_command($socket, string $command, int $timeout, array $expect): array {
    if ($command !== '') {
        fwrite($socket, $command . "\r\n");
    }
    [$code, $text] = smtp_read($socket, $timeout);
    if (!in_array($code, $expect, true)) {
        throw new RuntimeException('SMTP error ' . $code . ': ' . $text);
    }
    return [$code, $text];
}

function smtp_connect(array $profile, string $password) {
    $timeout = max(1, (int) ($profile['connect_timeout_ms'] ?? 30000) / 1000);
    $readTimeout = max(1, (int) ($profile['read_timeout_ms'] ?? 30000) / 1000);
    $host = (string) $profile['host'];
    $port = (int) $profile['port'];
    $encryption = strtolower((string) $profile['encryption']);
    $verifyTls = (bool) ($profile['verify_tls'] ?? true);
    $context = stream_context_create([
        'ssl' => [
            'verify_peer' => $verifyTls,
            'verify_peer_name' => $verifyTls,
            'allow_self_signed' => !$verifyTls,
            'SNI_enabled' => true,
            'capture_peer_cert' => false,
        ],
    ]);
    $address = ($encryption === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;
    $socket = @stream_socket_client($address, $errno, $error, $timeout, STREAM_CLIENT_CONNECT, $context);
    if (!$socket) {
        throw new RuntimeException('SMTP connection failed: ' . $error);
    }
    stream_set_timeout($socket, (int) $readTimeout);
    smtp_read($socket, (int) $readTimeout);

    [$code, $ehlo] = smtp_command($socket, 'EHLO mailforge.local', (int) $readTimeout, [250]);
    if ($encryption === 'starttls') {
        smtp_command($socket, 'STARTTLS', (int) $readTimeout, [220]);
        if (!stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
            throw new RuntimeException('Unable to establish STARTTLS');
        }
        smtp_command($socket, 'EHLO mailforge.local', (int) $readTimeout, [250]);
    }

    $username = (string) $profile['username'];
    $auth = strtoupper((string) ($profile['auth_method'] ?? 'PLAIN'));
    if ($username !== '' || $password !== '') {
        if ($auth === 'LOGIN') {
            smtp_command($socket, 'AUTH LOGIN', (int) $readTimeout, [334]);
            smtp_command($socket, base64_encode($username), (int) $readTimeout, [334]);
            smtp_command($socket, base64_encode($password), (int) $readTimeout, [235]);
        } elseif ($auth === 'CRAM-MD5') {
            [, $challenge] = smtp_command($socket, 'AUTH CRAM-MD5', (int) $readTimeout, [334]);
            $challengeText = trim(substr($challenge, strpos($challenge, '334') + 4));
            $challengeText = trim(base64_decode($challengeText) ?: '');
            $digest = hash_hmac('md5', $challengeText, $password);
            smtp_command($socket, base64_encode($username . ' ' . $digest), (int) $readTimeout, [235]);
        } else {
            smtp_command($socket, 'AUTH PLAIN ' . base64_encode("\0" . $username . "\0" . $password), (int) $readTimeout, [235]);
        }
    }
    return $socket;
}

function smtp_validate_address(string $address): string {
    $address = trim($address);
    if ($address === '' || preg_match("/[\r\n]/", $address) || !filter_var($address, FILTER_VALIDATE_EMAIL)) {
        throw new RuntimeException('Invalid email address: ' . $address);
    }
    return $address;
}

function split_addresses(string $value): array {
    return array_values(array_filter(array_map('trim', explode(',', $value))));
}

function build_mime(array $input): array {
    $boundaryAlt = '=_alt_' . bin2hex(random_bytes(12));
    $boundaryMixed = '=_mixed_' . bin2hex(random_bytes(12));
    $subject = str_replace(["\r", "\n"], '', (string) ($input['subject'] ?? 'MAILFORGE test'));
    $fromName = trim((string) ($input['sender_name'] ?? 'MAILFORGE STUDIO'));
    $fromEmail = smtp_validate_address((string) ($input['sender_email'] ?? ''));
    $recipients = array_map('smtp_validate_address', split_addresses((string) ($input['recipients'] ?? '')));
    $cc = array_map('smtp_validate_address', split_addresses((string) ($input['cc'] ?? '')));
    $bcc = array_map('smtp_validate_address', split_addresses((string) ($input['bcc'] ?? '')));
    if (!$recipients) {
        throw new RuntimeException('At least one recipient is required');
    }

    $headers = [
        'From: ' . ($fromName !== '' ? $fromName . ' <' . $fromEmail . '>' : $fromEmail),
        'To: ' . implode(', ', $recipients),
        'Subject: ' . $subject,
        'MIME-Version: 1.0',
    ];
    if ($cc) {
        $headers[] = 'Cc: ' . implode(', ', $cc);
    }
    if (!empty($input['reply_to'])) {
        $reply = smtp_validate_address((string) $input['reply_to']);
        $headers[] = 'Reply-To: ' . $reply;
    }

    $plain = (string) ($input['plain_text'] ?? 'This message was sent by MAILFORGE STUDIO.');
    $html = (string) ($input['html'] ?? $plain);
    $parts = [
        '--' . $boundaryAlt,
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        chunk_split(base64_encode($plain), 76, "\r\n"),
    ];
    if (($input['engine'] ?? 'html') === 'amp' && !empty($input['amp_html'])) {
        $parts[] = '--' . $boundaryAlt;
        $parts[] = 'Content-Type: text/x-amp-html; charset=UTF-8';
        $parts[] = 'Content-Transfer-Encoding: base64';
        $parts[] = '';
        $parts[] = chunk_split(base64_encode((string) $input['amp_html']), 76, "\r\n");
    }
    $parts[] = '--' . $boundaryAlt;
    $parts[] = 'Content-Type: text/html; charset=UTF-8';
    $parts[] = 'Content-Transfer-Encoding: base64';
    $parts[] = '';
    $parts[] = chunk_split(base64_encode($html), 76, "\r\n");
    $parts[] = '--' . $boundaryAlt . '--';

    $body = implode("\r\n", $parts);
    $attachments = is_array($input['attachments'] ?? null) ? $input['attachments'] : [];
    if ($attachments) {
        $mixed = [
            'Content-Type: multipart/mixed; boundary="' . $boundaryMixed . '"',
            '',
            '--' . $boundaryMixed,
            'Content-Type: multipart/alternative; boundary="' . $boundaryAlt . '"',
            '',
            $body,
        ];
        foreach ($attachments as $attachment) {
            $filename = str_replace(["\r", "\n", '"'], '', (string) ($attachment['filename'] ?? 'attachment'));
            $mime = preg_match('/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i', (string) ($attachment['mime_type'] ?? ''))
                ? (string) $attachment['mime_type']
                : 'application/octet-stream';
            $encoded = (string) ($attachment['base64_data'] ?? '');
            $bytes = base64_decode($encoded, true);
            if ($bytes === false) {
                throw new RuntimeException('Invalid attachment data');
            }
            if (strlen($bytes) > 25 * 1024 * 1024) {
                throw new RuntimeException('Attachment exceeds 25 MB');
            }
            $mixed[] = '--' . $boundaryMixed;
            $mixed[] = 'Content-Type: ' . $mime . '; name="' . $filename . '"';
            $mixed[] = 'Content-Transfer-Encoding: base64';
            $mixed[] = 'Content-Disposition: attachment; filename="' . $filename . '"';
            $mixed[] = '';
            $mixed[] = chunk_split(base64_encode($bytes), 76, "\r\n");
        }
        $mixed[] = '--' . $boundaryMixed . '--';
        $body = implode("\r\n", $mixed);
    } else {
        $headers[] = 'Content-Type: multipart/alternative; boundary="' . $boundaryAlt . '"';
    }

    $headers[] = '';
    $headers[] = $body;
    return [
        'from' => $fromEmail,
        'recipients' => array_values(array_unique(array_merge($recipients, $cc, $bcc))),
        'message' => implode("\r\n", $headers),
    ];
}

$action = $_GET['action'] ?? '';
$input = [];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $input = input_json();
    require_csrf($input);
}

try {
    if ($action === 'state') {
        $profilesStmt = $db->query('SELECT id,name,host,port,username,encryption,auth_method,connect_timeout_ms,read_timeout_ms,verify_tls,is_default FROM smtp_profiles ORDER BY is_default DESC,name ASC');
        $profiles = $profilesStmt->fetchAll();
        foreach ($profiles as &$profile) {
            $profile['verify_tls'] = (bool) $profile['verify_tls'];
            $profile['is_default'] = (bool) $profile['is_default'];
            unset($profile['encrypted_password']);
        }
        unset($profile);
        $history = $db->query('SELECT id,engine,subject,recipients,status,smtp_response,created_at FROM email_history ORDER BY created_at DESC LIMIT 500')->fetchAll();
        $templates = $db->query('SELECT id,name,engine,html,css,amp,amp_css,updated_at FROM templates ORDER BY updated_at DESC')->fetchAll();
        $queue = $db->query('SELECT id,subject,recipients,status,attempts,created_at FROM queue_jobs ORDER BY created_at DESC')->fetchAll();
        $settingsRows = $db->query('SELECT key,value FROM settings')->fetchAll();
        $settings = [];
        foreach ($settingsRows as $row) {
            $settings[$row['key']] = $row['value'];
        }
        respond(['ok' => true, 'profiles' => $profiles, 'history' => $history, 'templates' => $templates, 'queue' => $queue, 'settings' => $settings, 'csrf' => $_SESSION['csrf']]);
    }

    if ($action === 'profile_save' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $required = ['name', 'host', 'port'];
        foreach ($required as $field) {
            if (!isset($input[$field]) || trim((string) $input[$field]) === '') bad_request('Missing ' . $field);
        }
        $id = trim((string) ($input['id'] ?? '')) ?: uuid();
        $password = (string) ($input['password'] ?? '');
        $key = encryption_key($dataDir);
        $encrypted = $password !== '' ? encrypt_secret($password, $key) : '';
        if ($encrypted === '' && $id !== '') {
            $existing = $db->prepare('SELECT encrypted_password FROM smtp_profiles WHERE id=?');
            $existing->execute([$id]);
            $encrypted = (string) ($existing->fetchColumn() ?: '');
        }
        if ($encrypted === '') bad_request('SMTP password is required');
        if (!empty($input['is_default'])) {
            $db->exec('UPDATE smtp_profiles SET is_default=0');
        }
        $stmt = $db->prepare('INSERT INTO smtp_profiles (id,name,host,port,username,encrypted_password,encryption,auth_method,connect_timeout_ms,read_timeout_ms,verify_tls,is_default)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET name=excluded.name,host=excluded.host,port=excluded.port,username=excluded.username,
                encrypted_password=excluded.encrypted_password,encryption=excluded.encryption,auth_method=excluded.auth_method,
                connect_timeout_ms=excluded.connect_timeout_ms,read_timeout_ms=excluded.read_timeout_ms,
                verify_tls=excluded.verify_tls,is_default=excluded.is_default');
        $stmt->execute([
            $id, trim((string) $input['name']), trim((string) $input['host']), (int) $input['port'],
            (string) ($input['username'] ?? ''), $encrypted, (string) ($input['encryption'] ?? 'STARTTLS'),
            (string) ($input['auth_method'] ?? 'PLAIN'), (int) ($input['connect_timeout_ms'] ?? 30000),
            (int) ($input['read_timeout_ms'] ?? 30000), empty($input['verify_tls']) ? 0 : 1,
            empty($input['is_default']) ? 0 : 1,
        ]);
        respond(['ok' => true, 'id' => $id]);
    }

    if ($action === 'profile_delete' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $stmt = $db->prepare('DELETE FROM smtp_profiles WHERE id=?');
        $stmt->execute([(string) ($input['id'] ?? '')]);
        respond(['ok' => true]);
    }

    if ($action === 'profile_test' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $stmt = $db->prepare('SELECT * FROM smtp_profiles WHERE id=?');
        $stmt->execute([(string) ($input['id'] ?? '')]);
        $profile = $stmt->fetch();
        if (!$profile) bad_request('SMTP profile not found');
        $password = decrypt_secret((string) $profile['encrypted_password'], encryption_key($dataDir));
        $socket = smtp_connect($profile, $password);
        smtp_command($socket, 'QUIT', (int) ($profile['read_timeout_ms'] ?? 30000), [221]);
        fclose($socket);
        respond(['ok' => true, 'message' => 'SMTP connection and authentication succeeded']);
    }

    if ($action === 'send' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $message = build_mime($input);
        $profile = null;
        $stmt = $db->prepare('SELECT * FROM smtp_profiles WHERE id=?');
        $stmt->execute([(string) ($input['smtp_profile_id'] ?? '')]);
        $profile = $stmt->fetch();
        if (!$profile) {
            $profile = $db->query('SELECT * FROM smtp_profiles ORDER BY is_default DESC LIMIT 1')->fetch();
        }
        if (!$profile) bad_request('No SMTP profile configured');
        $password = decrypt_secret((string) $profile['encrypted_password'], encryption_key($dataDir));
        $socket = smtp_connect($profile, $password);
        $timeout = (int) ($profile['read_timeout_ms'] ?? 30000);
        smtp_command($socket, 'MAIL FROM:<' . $message['from'] . '>', $timeout, [250]);
        foreach ($message['recipients'] as $recipient) {
            smtp_command($socket, 'RCPT TO:<' . smtp_validate_address($recipient) . '>', $timeout, [250, 251]);
        }
        smtp_command($socket, 'DATA', $timeout, [354]);
        $payload = str_replace("\n.", "\n..", str_replace("\r\n", "\n", $message['message']));
        fwrite($socket, str_replace("\n", "\r\n", $payload) . "\r\n.\r\n");
        [$code, $response] = smtp_read($socket, $timeout);
        if ($code < 200 || $code >= 300) {
            throw new RuntimeException('SMTP rejected submission: ' . $response);
        }
        smtp_command($socket, 'QUIT', $timeout, [221]);
        fclose($socket);

        $id = uuid();
        $recipients = implode(',', split_addresses((string) ($input['recipients'] ?? '')));
        $insert = $db->prepare('INSERT INTO email_history(id,engine,subject,recipients,status,smtp_response,created_at) VALUES(?,?,?,?,?,?,?)');
        $insert->execute([$id, (string) ($input['engine'] ?? 'html'), (string) ($input['subject'] ?? ''), $recipients, 'accepted', (string) $code, gmdate('c')]);
        respond(['ok' => true, 'accepted' => true, 'response' => (string) $code]);
    }

    if ($action === 'history_preview' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $id = uuid();
        $insert = $db->prepare('INSERT INTO email_history(id,engine,subject,recipients,status,smtp_response,created_at) VALUES(?,?,?,?,?,?,?)');
        $insert->execute([
            $id, (string) ($input['engine'] ?? 'html'), (string) ($input['subject'] ?? 'MAILFORGE test'),
            (string) ($input['recipients'] ?? ''), 'preview', 'Browser preview recorded',
            gmdate('c'),
        ]);
        respond(['ok' => true, 'id' => $id]);
    }

    if ($action === 'template_save' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $id = uuid();
        $stmt = $db->prepare('INSERT INTO templates(id,name,engine,html,css,amp,amp_css,updated_at) VALUES(?,?,?,?,?,?,?,?)');
        $stmt->execute([$id, trim((string) ($input['name'] ?? 'Untitled template')), (string) ($input['engine'] ?? 'html'), (string) ($input['html'] ?? ''), (string) ($input['css'] ?? ''), (string) ($input['amp'] ?? ''), (string) ($input['ampCss'] ?? ''), gmdate('c')]);
        respond(['ok' => true, 'id' => $id]);
    }

    if ($action === 'template_delete' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $stmt = $db->prepare('DELETE FROM templates WHERE id=?');
        $stmt->execute([(string) ($input['id'] ?? '')]);
        respond(['ok' => true]);
    }

    if ($action === 'draft_save' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $engine = (string) ($input['engine'] ?? 'html');
        $stmt = $db->prepare('INSERT INTO drafts(id,engine,payload,updated_at) VALUES(?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at');
        $stmt->execute([$engine, $engine, json_encode($input, JSON_UNESCAPED_SLASHES), gmdate('c')]);
        respond(['ok' => true]);
    }

    if ($action === 'draft_load' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $stmt = $db->prepare('SELECT payload FROM drafts WHERE id=?');
        $stmt->execute([(string) ($input['engine'] ?? 'html')]);
        $payload = $stmt->fetchColumn();
        respond(['ok' => true, 'draft' => $payload ? json_decode((string) $payload, true) : null]);
    }

    if ($action === 'queue_add' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $id = uuid();
        $stmt = $db->prepare('INSERT INTO queue_jobs(id,subject,recipients,status,attempts,payload,created_at) VALUES(?,?,?,?,?,?,?)');
        $stmt->execute([$id, (string) ($input['subject'] ?? 'Untitled email'), (string) ($input['recipients'] ?? ''), 'Pending', 0, json_encode($input, JSON_UNESCAPED_SLASHES), gmdate('c')]);
        respond(['ok' => true, 'id' => $id]);
    }

    if ($action === 'settings_save' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $stmt = $db->prepare('INSERT INTO settings(key,value) VALUES(?,?)
            ON CONFLICT(key) DO UPDATE SET value=excluded.value');
        foreach ($input as $key => $value) {
            if (in_array($key, ['csrf'], true)) continue;
            $stmt->execute([(string) $key, is_scalar($value) ? (string) $value : json_encode($value)]);
        }
        respond(['ok' => true]);
    }

    bad_request('Unknown API action');
} catch (Throwable $e) {
    respond(['ok' => false, 'error' => $e->getMessage()], 500);
}
