<?php
require_once 'config.php';
if (is_logged_in()) { redirect_by_role($_SESSION['role']); }
$error = '';
if ($_SERVER['REQUEST_METHOD'] == 'POST') {
    $email = trim($_POST['email']);
    $password = $_POST['password'];
    $stmt = mysqli_prepare($conn, "SELECT id, name, email, password, role FROM users WHERE email = ? AND active = 1 LIMIT 1");
    mysqli_stmt_bind_param($stmt, "s", $email);
    mysqli_stmt_execute($stmt);
    mysqli_stmt_bind_result($stmt, $id, $name, $db_email, $hash, $db_role);
    if (mysqli_stmt_fetch($stmt) && password_verify($password, $hash)) {
        mysqli_stmt_close($stmt);
        session_regenerate_id(true);
        $_SESSION['user_id'] = $id;
        $_SESSION['name'] = $name;
        $_SESSION['email'] = $db_email;
        $_SESSION['role'] = $db_role;
        // Le rôle vient de la base : redirection directe vers l'espace de travail
        redirect_by_role($db_role);
    } else {
        $error = 'E-mail ou mot de passe incorrect.';
    }
    mysqli_stmt_close($stmt);
}
$page_title = 'Connexion';
include 'includes/header.php';
?>
<div class="login-wrap">
  <div class="login-intro">
    <div class="login-mark">✦</div>
    <h1>Bienvenue dans<br>votre espace de<br>réussite.</h1>
    <p>Pilotez les parcours, suivez les progrès et révélez le potentiel de chaque étudiant.</p>
    <div class="login-note">◈ Connexion sécurisée &nbsp;&nbsp; Support NOVA</div>
  </div>
  <div class="login-form-area">
    <form class="login-form" method="post" action="login.php">
      <span class="eyebrow">ESPACE PERSONNEL</span>
      <h2>Ravi de vous revoir</h2>
      <p>Connectez-vous pour accéder à votre espace NOVA.</p>
      <?php if ($error != '') { ?><div class="alert"><?php echo e($error); ?></div><?php } ?>
      <label>Adresse e-mail</label>
      <input type="email" name="email" placeholder="exemple@nova.edu" required>
      <label>Mot de passe</label>
      <input type="password" name="password" placeholder="Votre mot de passe" required>
      <button class="btn btn-full" type="submit">Se connecter →</button>
      <a class="back-link" href="index.php">← Retour à l'accueil</a>
    </form>
  </div>
</div>
<?php include 'includes/footer.php'; ?>