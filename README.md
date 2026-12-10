# Nova — Gestion des notes des étudiants

Application web de gestion des notes selon le système **LMD** (Université de Béjaïa — module DevOps, thème « Gestion des notes des étudiants »).
Équipe : Chibout Dalina, Bouda Feriel, Abbout Maria.

## Fonctionnalités

| Besoin du sujet | Dans Nova |
|---|---|
| Structure pédagogique | Filières, niveaux, semestres, UE, modules, coefficients, crédits, poids CC/TD/TP/examen |
| Saisie des notes | Grille par module (CC, TD, TP, examen, rattrapage) ou import CSV avec rapport d'erreurs ligne par ligne |
| Moteur de calcul | Moyennes module → UE → semestre → année, seuil, compensation, rattrapage, crédits (paramétrables par semestre) |
| Verrouillage | Par module ou semestre ; déverrouillage avec motif obligatoire, tracé dans le journal |
| Relevés | PDF individuels, export CSV (Excel) des résultats par groupe |
| Espace étudiant | Notes publiées, moyennes, crédits, historique par semestre |
| Réclamations | Dépôt, suivi, réponse motivée (enseignant du module ou scolarité) |
| Statistiques | Moyennes, médiane, distribution, taux de validation par module |
| Rôles | admin, scolarité, responsable de filière, jury, enseignant, étudiant |

### Règles de calcul (`src/engine/calcul.js`)
- Moyenne de module = moyenne pondérée des composantes utilisées (poids > 0). Rattrapage : remplace l'examen (ou meilleure des deux).
- Moyenne d'UE et de semestre = moyennes pondérées par les coefficients ; arrondi à 2 décimales à chaque niveau.
- UE acquise si moyenne ≥ seuil, ou **par compensation** si la moyenne du semestre ≥ seuil.
- Crédits : une UE acquise donne tous ses crédits, sinon seulement les modules ≥ seuil.
- Les règles exactes doivent être confirmées d'après les textes du département (le moteur est paramétrable).

## Lancer le projet

### Option A — Docker (recommandé, c'est la démo « machine vierge »)
```bash
cp .env.example .env      # puis remplir les mots de passe et JWT_SECRET
docker compose up -d --build
```
Ouvrir http://localhost:3000. Avec `AUTO_SEED=true`, des données **fictives** sont créées au premier démarrage.
Comptes de démonstration (mot de passe = `SEED_PASSWORD` de votre `.env`) :
`admin@nova.test`, `scolarite@nova.test`, `responsable@nova.test`, `jury@nova.test`, `prof.algo@nova.test`, `prof.math@nova.test`, `prof.bd@nova.test`, `etudiant1@nova.test`.

### Option B — Sans Docker, avec XAMPP (développement Windows)
1. Installer [Node.js 20+](https://nodejs.org). Démarrer **MySQL** dans XAMPP (Apache n'est pas nécessaire).
2. Dans le dossier du projet :
```bash
npm install
set DB_USER=root & set DB_PASSWORD= & set SEED_PASSWORD=MotDePasseDemo1 & set AUTO_SEED=true     # PowerShell : $env:DB_USER="root" ...
npm start
```
3. Ouvrir http://localhost:3000. La base `nova` et ses tables sont créées automatiquement (migrations). Si une ancienne base `nova` existe, supprimez-la d'abord dans phpMyAdmin (`DROP DATABASE nova;`).

## Tests, qualité, API
```bash
npm run lint        # analyse du code (ESLint)
npm test            # tests unitaires du moteur + tests d'intégration API (base nova_test, ignorés si MySQL absent)
```
Documentation interactive de l'API (OpenAPI/Swagger) : http://localhost:3000/api/docs

## Architecture
```
Navigateur (SPA JS natif) ──► Express (API REST + fichiers statiques) ──► MySQL 8
                                 │   ├─ src/routes/*.js   (montées automatiquement sous /api)
                                 │   ├─ src/engine/       (calcul LMD : fonctions pures testées)
                                 │   └─ src/services/     (résultats, PDF, CSV, audit)
                                 └─ /api/health  /metrics  /api/docs
```

## DevOps
- **Git** : branches `feature/*`, pull requests relues par un autre membre, issues, historique de commits (voir `docs/REPARTITION.md`).
- **CI** (`.github/workflows/ci.yml`) : à chaque push/PR → lint, tests (avec service MySQL), audit des dépendances, construction de l'image Docker.
- **CD** (`.github/workflows/deploy.yml`) : après CI verte sur `main` → image publiée sur GHCR (tag = SHA du commit) → déploiement SSH → vérification `/api/health`. **Retour arrière** : relancer le workflow avec le tag d'une version précédente.
- **Conteneurs** : image multi-étapes, utilisateur non-root, `HEALTHCHECK`; Compose attend que MySQL soit prêt.
- **Migrations** versionnées (`migrations/*.sql`) appliquées au démarrage, table `schema_migrations`.
- **Secrets** : uniquement via variables d'environnement / GitHub Secrets (`.env` ignoré par git). Secrets du déploiement : `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`.
- **Observabilité** : journaux JSON, `GET /api/health`, métriques Prometheus (`/metrics` : durée des requêtes, notes enregistrées, échecs de connexion) ; `docker compose --profile monitoring up -d` lance Prometheus (http://localhost:9090).
- **Sécurité** : mots de passe hachés (bcrypt), JWT, vérification du compte actif à chaque requête, contrôle des rôles par route, requêtes SQL paramétrées, validation des entrées, limitation des tentatives de connexion, en-têtes Helmet, protection contre l'injection de formules dans les exports CSV, journal d'audit.
- **Sauvegarde / restauration** : `./scripts/backup.sh` et `./scripts/restore.sh` (à tester avant la démo !).
- **Données** : seed entièrement fictif ; aucune vraie note dans le dépôt.

## Serveur de déploiement (préparation unique)
Copier `docker-compose.yml`, `prometheus.yml`, `scripts/` et un `.env` dans `/opt/nova`, installer Docker, puis renseigner les secrets GitHub.
