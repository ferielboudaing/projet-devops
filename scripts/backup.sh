#!/usr/bin/env bash
# Sauvegarde compressée de la base (Docker Compose). Usage : ./scripts/backup.sh
# Planification conseillée (cron, tous les jours à 2 h) : 0 2 * * * cd /opt/nova && ./scripts/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
FICHIER="backups/nova-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T db sh -c 'mysqldump --single-transaction --routines -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' | gzip > "$FICHIER"
echo "Sauvegarde créée : $FICHIER"
# Conserve les 14 dernières sauvegardes
ls -1t backups/nova-*.sql.gz | tail -n +15 | xargs -r rm --
