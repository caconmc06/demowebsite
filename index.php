<?php
session_start();
if (empty($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
}
$csrf = $_SESSION['csrf'];
$page = preg_replace('/[^a-z]/', '', strtolower((string) ($_GET['page'] ?? 'dashboard')));
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>MAILFORGE STUDIO</title>
  <link rel="stylesheet" href="assets/app.css">
</head>
<body data-theme="Dark">
  <div class="app-shell">
    <aside class="sidebar">
      <div class="brand"><div class="brand-mark">@</div><span>MAILFORGE</span></div>
      <nav id="navigation"></nav>
    </aside>
    <main class="main">
      <header class="topbar">
        <div class="breadcrumb"><span>Workspace</span><b>&rsaquo;</b><span id="breadcrumb-label">Dashboard</span></div>
        <span class="badge" id="runtime-badge">PHP server</span>
      </header>
      <div class="page" id="app"></div>
    </main>
  </div>
  <div class="toast" id="toast" hidden></div>
  <script>
    window.MAILFORGE_CSRF = <?= json_encode($csrf) ?>;
    window.MAILFORGE_PAGE = <?= json_encode($page) ?>;
  </script>
  <script src="assets/app.js" defer></script>
</body>
</html>
