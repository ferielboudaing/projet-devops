<?php
$base = '../'; require_once $base.'config.php'; require_role(array('etudiant'));
$page_title = 'Tableau de bord';
include $base.'includes/header.php';
?>
<div class="page-heading"><div><span class="eyebrow">ESPACE ÉTUDIANT</span><h1>Bonjour, <?php echo e($_SESSION['name']); ?> 👋</h1><p>Bienvenue sur votre tableau de bord NOVA.</p></div></div>
<div class="panel"><h2>Mon parcours</h2><p>Consultez vos notes et vos résultats enregistrés par vos enseignants.</p><a class="btn" href="results.php">Consulter mes résultats →</a></div>
<?php include $base.'includes/footer.php'; ?>
