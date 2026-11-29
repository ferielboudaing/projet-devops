<?php
if (!isset($page_title)) { $page_title = 'NOVA'; }
if (!isset($base)) { $base = ''; }
$home = is_logged_in() ? $base . role_folder($_SESSION['role']) . '/dashboard.php' : $base . 'index.php';
?>
<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?php echo e($page_title); ?> - NOVA</title>
<link rel="stylesheet" href="<?php echo $base; ?>assets/style.css">
</head>
<body>
<div class="topbar">
  <a class="brand" href="<?php echo e($home); ?>"><img src="<?php echo $base; ?>assets/logo.png" alt="NOVA"><span>NOVA</span></a>
  <div class="top-right">
    <?php if (is_logged_in()) { ?>
      <span class="user-label"><?php echo e($_SESSION['name']); ?> · <?php echo e($_SESSION['role']); ?></span>
      <a class="btn btn-small" href="<?php echo $base; ?>logout.php">Déconnexion</a>
    <?php } ?>
  </div>
</div>
<div class="layout">
<?php if (is_logged_in()) { ?>
<aside class="sidebar">
  <div class="side-caption">MENU PRINCIPAL</div>
  <a href="<?php echo e($home); ?>">⌂ &nbsp; Tableau de bord</a>
  <?php if ($_SESSION['role'] == 'admin') { ?>
    <a href="<?php echo $base; ?>admin/users.php">♙ &nbsp; Utilisateurs</a>
    <a href="<?php echo $base; ?>admin/classes.php">▦ &nbsp; Classes</a>
    <a href="<?php echo $base; ?>admin/subjects.php">▤ &nbsp; Matières</a>
    <a href="<?php echo $base; ?>admin/grades.php">✎ &nbsp; Gestion des notes</a>
  <?php } elseif ($_SESSION['role'] == 'enseignant') { ?>
    <a href="<?php echo $base; ?>enseignant/grades.php">✎ &nbsp; Saisir les notes</a>
  <?php } else { ?>
    <a href="<?php echo $base; ?>etudiant/results.php">▤ &nbsp; Mes résultats</a>
  <?php } ?>
  <a href="<?php echo $base; ?>logout.php">↪ &nbsp; Déconnexion</a>
  <div class="sidebar-bottom">La réussite, simplifiée.</div>
</aside>
<?php } ?>
<main class="main-content">
