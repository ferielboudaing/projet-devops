#!/usr/bin/env bash
# Restauration d'une sauvegarde. Usage : ./scripts/restore.sh backups/nova-XXXX.sql.gz
set -euo pipefail
cd "$(dirname "$0")/.."
[ $# -eq 1 ] && [ -f "$1" ] || { echo "Usage : $0 <fichier.sql.gz>"; exit 1; }
read -r -p "Cette opération REMPLACE les données actuelles. Continuer ? (oui/non) " rep
[ "$rep" = "oui" ] || exit 1
gunzip -c "$1" | docker compose exec -T db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"'
echo "Restauration terminée."
