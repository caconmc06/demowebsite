<?php
$code = (int) ($_GET['code'] ?? http_response_code());
if (!in_array($code, [400,403,404,500,503], true)) {
    $code = 404;
}
http_response_code($code);
$titles = [
    400 => 'Bad Request',
    403 => 'Access Forbidden',
    404 => 'Page Not Found',
    500 => 'Server Error',
    503 => 'Service Unavailable',
];
$messages = [
    400 => 'The request could not be understood.',
    403 => 'You do not have permission to access this resource.',
    404 => 'The page or resource you requested does not exist.',
    500 => 'An unexpected server error occurred.',
    503 => 'The service is temporarily unavailable.',
];
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title><?= $code ?> - <?= htmlspecialchars($titles[$code], ENT_QUOTES, 'UTF-8') ?></title>
  <link rel="stylesheet" href="/assets/app.css">
</head>
<body>
  <main style="min-height:100vh;display:grid;place-items:center;padding:24px">
    <section class="card" style="max-width:520px;width:100%;text-align:center">
      <div class="metric-value" style="color:#38bdf8"><?= $code ?></div>
      <h1 class="title"><?= htmlspecialchars($titles[$code], ENT_QUOTES, 'UTF-8') ?></h1>
      <p class="subtitle"><?= htmlspecialchars($messages[$code], ENT_QUOTES, 'UTF-8') ?></p>
      <a class="btn-primary btn" href="/">Return to dashboard</a>
    </section>
  </main>
</body>
</html>
