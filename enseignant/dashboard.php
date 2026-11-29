<?php
$base = '../'; require_once $base.'config.php'; require_role(array('enseignant'));
$page_title = 'Tableau de bord';
include $base.'includes/header.php';
?>
<div class="page-heading"><div><span class="eyebrow">ESPACE ENSEIGNANT</span><h1>Bonjour, <?php echo e($_SESSION['name']); ?> 👋</h1><p>Bienvenue sur votre tableau de bord NOVA.</p></div></div>
<div class="panel"><h2>Espace enseignant</h2><p>Vous pouvez saisir les notes des étudiants dans les matières disponibles.</p><a class="btn" href="grades.php">Accéder à la saisie des notes →</a></div>
<?php include $base.'includes/footer.php'; ?>
