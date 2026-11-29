# NOVA – Journal des modifications

Ce document résume tout ce qui a changé depuis la première version du projet .

---

## 1. Connexion sans choix du rôle

**Avant :** `login.php` affichait trois boutons radio (Administration / Enseignant / Étudiant) et la requête SQL filtrait sur `email` **et** `role`.

**Maintenant :**
- Les boutons radio sont supprimés du formulaire : on saisit seulement l'**e-mail** et le **mot de passe**.
- La requête SQL cherche uniquement par `email` (et `active = 1`). Le rôle est lu dans la base de données.
- Après authentification, l'utilisateur est redirigé directement vers son espace de travail :

| Rôle en base | Redirection |
|---|---|
| `admin` | `admin/dashboard.php` |
| `enseignant` | `enseignant/dashboard.php` |
| `etudiant` | `etudiant/dashboard.php` |

- Ajout de `session_regenerate_id(true)` à la connexion (protection contre la fixation de session).
- Message d'erreur unique : « E-mail ou mot de passe incorrect. »

---

## 2. Réorganisation des fichiers

```
projet-devops/
├── index.php, login.php, logout.php, install.php, config.php
├── reset_comptes.php          (outil temporaire, voir §6)
├── database.sql, donnees_test.sql
├── admin/
│   ├── dashboard.php          (nouveau)
│   ├── users.php              (déplacé)
│   ├── classes.php            (déplacé)
│   ├── subjects.php           (déplacé)
│   └── grades.php             (nouveau, voir ci-dessous)
├── enseignant/
│   ├── dashboard.php          (nouveau)
│   └── grades.php             (nouveau)
├── etudiant/
│   ├── dashboard.php          (nouveau)
│   └── results.php            (déplacé)
├── includes/
│   ├── header.php, footer.php (modifiés)
│   └── grades_page.php        (ancien grades.php, logique partagée)
└── assets/                    (style.css, script.js, logo.png : inchangés)
```

- L'ancien `dashboard.php` unique est remplacé par **trois tableaux de bord**, un par rôle.
- L'ancien `grades.php` est devenu `includes/grades_page.php` : la logique de saisie des notes est écrite **une seule fois**. `admin/grades.php` et `enseignant/grades.php` vérifient seulement le rôle, puis l'incluent.
- Chaque page placée dans un sous-dossier définit `$base = '../';` pour retrouver `config.php`, le CSS, le JS et le logo.

---

## 3. Fichiers modifiés

### `config.php`
- Ajout de `$base` (préfixe relatif vers la racine, vide par défaut).
- Nouvelles fonctions `role_folder()` et `redirect_by_role()`.
- `require_login()` redirige vers `login.php` avec le bon chemin.
- `require_role()` : si l'utilisateur n'a pas le bon rôle, il est renvoyé vers **son propre** tableau de bord.

### `includes/header.php`
- Tous les liens (CSS, logo, déconnexion) utilisent `$base`.
- Le menu latéral dépend du rôle :
  - **Admin :** Tableau de bord, Utilisateurs, Classes, Matières, Gestion des notes
  - **Enseignant :** Tableau de bord, Saisir les notes
  - **Étudiant :** Tableau de bord, Mes résultats

### `includes/footer.php`
- Le chemin de `script.js` utilise `$base`.

### `index.php`
- Si l'utilisateur est déjà connecté, il est redirigé selon son rôle.

### Pages déplacées (`users.php`, `classes.php`, `subjects.php`, `results.php`)
- Seuls les `require_once` et `include` ont changé (chemins avec `$base`). Leur logique est identique.

---

## 4. Base de données

- `database.sql` : structure d'origine **+ données de test** (3 classes, 1 admin, 3 enseignants, 9 étudiants, 6 matières, 80 notes ; une note d'examen est volontairement absente pour tester l'affichage).
- `donnees_test.sql` : les mêmes données seules, pour une base `nova_db` déjà créée.
- Les inserts de classes, matières et notes utilisent `INSERT IGNORE` ; les utilisateurs utilisent `ON DUPLICATE KEY UPDATE`. On peut donc réimporter sans doublons, et les mots de passe des comptes déjà présents sont mis à jour.

### Comptes de test (un mot de passe différent par compte)

| E-mail | Rôle | Mot de passe |
|---|---|---|
| `admin@nova.edu` | admin | `Admin@2026` |
| `k.benali@nova.edu` | enseignant | `Benali@2026` |
| `s.haddad@nova.edu` | enseignant | `Haddad@2026` |
| `y.mebarki@nova.edu` | enseignant | `Mebarki@2026` |
| `amine.cherif@nova.edu` | étudiant | `Cherif@2026` |
| `lina.boudiaf@nova.edu` | étudiant | `Boudiaf@2026` |
| `rayan.mansouri@nova.edu` | étudiant | `Mansouri@2026` |
| `sara.belkacem@nova.edu` | étudiant | `Belkacem@2026` |
| `nassim.ouali@nova.edu` | étudiant | `Ouali@2026` |
| `imane.hamdi@nova.edu` | étudiant | `Hamdi@2026` |
| `walid.saadi@nova.edu` | étudiant | `Saadi@2026` |
| `meriem.khelifi@nova.edu` | étudiant | `Khelifi@2026` |
| `adel.toumi@nova.edu` | étudiant | `Toumi@2026` |

---

## 5. Ce qui n'a pas changé

`logout.php`, `install.php`, `assets/` (style, script, logo), et la logique métier des utilisateurs, classes, matières, notes et résultats.

---

## 6. Outil de dépannage : `reset_comptes.php`

Il recrée trois comptes (admin, un enseignant, un étudiant) avec un hash généré par le PHP du serveur, puis vérifie que le mot de passe fonctionne. À utiliser seulement en cas de problème de connexion.

---

