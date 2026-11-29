<?php
// À copier à la racine du projet (à côté de login.php), l'ouvrir dans le navigateur, puis le SUPPRIMER.
require_once 'config.php';
header('Content-Type: text/html; charset=utf-8');
echo '<h2>Réparation des comptes NOVA</h2>';

$comptes = array(
    array('Administrateur NOVA', 'admin@nova.edu',      'Admin@2026', 'admin'),
    array('Karim Benali',        'k.benali@nova.edu',   'Benali@2026',  'enseignant'),
    array('Amine Cherif',        'amine.cherif@nova.edu','Cherif@2026', 'etudiant'),
);

foreach ($comptes as $c) {
    $hash = password_hash($c[2], PASSWORD_DEFAULT);
    $stmt = mysqli_prepare($conn, "INSERT INTO users (name,email,password,role,active) VALUES (?,?,?,?,1)
        ON DUPLICATE KEY UPDATE password=VALUES(password), role=VALUES(role), active=1");
    if (!$stmt) { echo '<p style="color:red">Erreur SQL : ' . e(mysqli_error($conn)) . '</p>'; continue; }
    mysqli_stmt_bind_param($stmt, 'ssss', $c[0], $c[1], $hash, $c[3]);
    $ok = mysqli_stmt_execute($stmt);
    if (!$ok) { echo '<p style="color:red">Erreur pour ' . e($c[1]) . ' : ' . e(mysqli_stmt_error($stmt)) . '</p>'; }
    mysqli_stmt_close($stmt);

    // Vérification : relire le compte et tester le mot de passe
    $r = mysqli_query($conn, "SELECT password, role, active FROM users WHERE email='" . mysqli_real_escape_string($conn, $c[1]) . "'");
    $u = mysqli_fetch_assoc($r);
    $good = $u && password_verify($c[2], $u['password']);
    echo '<p>' . ($good ? '✅' : '❌') . ' ' . e($c[1]) . ' / ' . e($c[2]) . ' — rôle : ' . e($u['role']) . ', actif : ' . e($u['active']) . '</p>';
}

echo '<h3>Tous les comptes présents dans la base</h3><table border="1" cellpadding="4"><tr><th>id</th><th>email</th><th>rôle</th><th>actif</th></tr>';
$r = mysqli_query($conn, "SELECT id,email,role,active FROM users ORDER BY id");
while ($u = mysqli_fetch_assoc($r)) {
    echo '<tr><td>' . $u['id'] . '</td><td>' . e($u['email']) . '</td><td>' . e($u['role']) . '</td><td>' . $u['active'] . '</td></tr>';
}
echo '</table><p>Si tout est ✅, allez sur <a href="login.php">login.php</a> puis supprimez ce fichier.</p>';
