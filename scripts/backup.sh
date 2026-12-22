#!/usr/bin/env bash

# Sauvegarde compressée de la base de données avec Docker Compose.
# Usage : ./scripts/backup.sh
# Planification conseillée : tous les jours à 2 h avec cron.
# 0 2 * * * cd /opt/nova && ./scripts/backup.sh

# Arrêter le script si une commande échoue ou si une variable n'est pas définie.
set -euo pipefail

# Se placer à la racine du projet.
cd "$(dirname "$0")/.."

# Créer le dossier des sauvegardes s'il n'existe pas.
mkdir -p backups

# Générer un nom de fichier contenant la date et l'heure.
FICHIER="backups/nova-$(date +%Y%m%d-%H%M%S).sql.gz"

# Exporter la base de données MySQL et compresser directement la sauvegarde.
docker compose exec -T db sh -c 'mysqldump --single-transaction --routines -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' | gzip > "$FICHIER"

# Afficher le chemin de la sauvegarde créée.
echo "Sauvegarde créée : $FICHIER"

# Conserver les 14 dernières sauvegardes et supprimer les plus anciennes.
ls -1t backups/nova-*.sql.gz | tail -n +15 | xargs -r rm --