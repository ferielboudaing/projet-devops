# Nova — Gestion des notes des étudiants

Application web de gestion des notes selon le système **LMD** (Université de Béjaïa — module DevOps, thème « Gestion des notes des étudiants »).

**Équipe :** Chibout Dalina, Bouda Feriel, Abbout Maria.

## Fonctionnalités

| Besoin du sujet | Dans Nova |
|---|---|
| Structure pédagogique | Filières, niveaux, semestres, UE, modules, coefficients, crédits et poids CC/TD/TP/examen |
| Saisie des notes | Grille par module ou import CSV avec rapport d'erreurs |
| Moteur de calcul | Moyennes module, UE, semestre et année, compensation, rattrapage et crédits |
| Verrouillage | Par module ou semestre, avec motif obligatoire pour le déverrouillage |
| Relevés | PDF individuels et export CSV des résultats |
| Espace étudiant | Notes publiées, moyennes, crédits et historique |
| Réclamations | Dépôt, suivi et réponse motivée |
| Statistiques | Moyennes, médiane, distribution et taux de validation |
| Rôles | Admin, scolarité, responsable de filière, jury, enseignant et étudiant |

## Installation et lancement

### Prérequis

- Docker Desktop (ou Docker + Docker Compose) installé et démarré.
- Aucune configuration supplémentaire n'est nécessaire : les variables d'environnement de démonstration sont déjà définies dans `docker-compose.demo.yml`.

### 1. Télécharger le projet

```bash
git clone https://github.com/ferielboudaing/projet-devops.git
cd projet-devops
```

### 2. Lancer l'application

```bash
docker compose -f docker-compose.demo.yml up -d
```

### 3. Accéder à l'application

Attendre environ **30 secondes** pour permettre la création de la base MySQL et des données de démonstration.

Ouvrir ensuite :

http://localhost:3000

### 4. Comptes de démonstration

Mot de passe identique pour tous les comptes : **Demo2026nova**

| Adresse e-mail | Rôle |
|---|---|
| admin@nova.test | Administrateur |
| scolarite@nova.test | Scolarité |
| responsable@nova.test | Responsable de filière |
| jury@nova.test | Jury |
| prof.algo@nova.test | Enseignant |
| etudiant1@nova.test | Étudiant |

### 5. Arrêter l'application

Pour arrêter et supprimer les conteneurs ainsi que les données de démonstration :

```bash
docker compose -f docker-compose.demo.yml down -v
```

**Remarque :** cette commande supprime également les volumes associés, donc les données de la base de démonstration.

### Variables d'environnement

Les variables suivantes sont déjà configurées dans `docker-compose.demo.yml`. Aucune modification n'est nécessaire pour lancer la démonstration.

| Variable | Valeur |
|---|---|
| DB_HOST | db |
| DB_NAME | nova |
| DB_USER | nova |
| DB_PASSWORD | nova-demo-pass |
| JWT_SECRET | cle-de-demonstration-nova-2026-non-secrete |
| AUTO_SEED | true |
| SEED_PASSWORD | Demo2026nova |

Ces valeurs sont fictives et réservées à la démonstration.

## Tests, qualité et API

```bash
npm run lint
npm test
```

- **ESLint :** analyse statique du code.
- **Tests unitaires :** vérification du moteur de calcul LMD.
- **Tests d'intégration :** vérification des API avec MySQL.

Documentation interactive de l'API (Swagger) :

http://localhost:3000/api/docs

## Architecture

```text
Navigateur (SPA JS natif)
          |
          v
     Express
   (API REST)
          |
    +-----+------+
    |            |
 Routes       Services
    |            |
    |       Calcul LMD
    |       PDF / CSV
    |       Audit
    |            |
    +-----+------+
          |
          v
       MySQL 8
```

## DevOps

- **Git :** gestion du code avec des branches `feature/*`, des pull requests, des issues et un historique des commits.
- **CI (Intégration continue) :** workflow GitHub Actions exécutant automatiquement le lint, les tests, l'audit des dépendances et la construction de l'image Docker.
- **CD (Déploiement continu) :** après une CI réussie sur `main`, publication de l'image Docker sur GHCR, déploiement sur le serveur via SSH et vérification de l'API `/api/health`.
- **Docker :** application conteneurisée avec une image multi-étapes, un utilisateur non-root et un contrôle de santé (`HEALTHCHECK`).
- **Docker Compose :** orchestration des services et attente de la disponibilité de MySQL.
- **Migrations :** gestion de l'évolution de la base de données avec des fichiers SQL versionnés.
- **Secrets :** utilisation de variables d'environnement et de GitHub Secrets.
- **Observabilité :** journaux JSON, endpoint `/api/health` et métriques Prometheus disponibles sur `/metrics`.
- **Monitoring :** lancement de Prometheus avec le profil `monitoring` :
  ```bash
  docker compose --profile monitoring up -d
  ```
  Accès : http://localhost:9090
- **Sécurité :** mots de passe hachés avec bcrypt, authentification JWT, contrôle des rôles, validation des entrées, requêtes SQL paramétrées et journal d'audit.
- **Sauvegarde et restauration :** scripts disponibles dans le dossier `scripts/` (`backup.sh` et `restore.sh`).

## Données de démonstration

Les données générées automatiquement sont entièrement fictives. Aucune véritable note d'étudiant n'est présente dans le dépôt.

## Serveur de déploiement

Le déploiement en production nécessite un serveur disposant de Docker et Docker Compose.

Les informations de connexion sont configurées dans les GitHub Secrets :

- `DEPLOY_HOST`
- `DEPLOY_USER`
- `DEPLOY_SSH_KEY`

Le workflow CD utilise ces informations pour déployer automatiquement l'application sur le serveur après validation de la CI.
Test de pull request par Maria
