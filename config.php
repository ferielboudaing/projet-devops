<?php
// Configuration de NOVA - compatible PHP 5.5
session_start();

// $base = préfixe relatif vers la racine du projet ('' à la racine, '../' dans admin/, enseignant/, etudiant/)
if (!isset($base)) { $base = ''; }

define('DB_HOST', 'localhost');
define('DB_NAME', 'nova_db');
define('DB_USER', 'root');
define('DB_PASS', '');

$conn = mysqli_connect(DB_HOST, DB_USER, DB_PASS, DB_NAME);
if (!$conn) {
    die('Erreur de connexion MySQL : ' . mysqli_connect_error());
}
mysqli_set_charset($conn, 'utf8');

function e($value) {
    return htmlspecialchars($value, ENT_QUOTES, 'UTF-8');
}
function is_logged_in() {
    return isset($_SESSION['user_id']);
}
function role_folder($role) {
    // Les dossiers portent le même nom que les rôles : admin, enseignant, etudiant
    if (in_array($role, array('admin', 'enseignant', 'etudiant'))) { return $role; }
    return '';
}
function redirect_by_role($role) {
    global $base;
    $folder = role_folder($role);
    if ($folder == '') { header('Location: ' . $base . 'login.php'); exit; }
    header('Location: ' . $base . $folder . '/dashboard.php');
    exit;
}
function require_login() {
    global $base;
    if (!is_logged_in()) {
        header('Location: ' . $base . 'login.php');
        exit;
    }
}
function require_role($roles) {
    require_login();
    if (!in_array($_SESSION['role'], $roles)) {
        redirect_by_role($_SESSION['role']);
    }
}
?>
