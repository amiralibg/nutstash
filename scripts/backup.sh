#!/usr/bin/env sh
# Back up the Nutstash database to a timestamped, gzipped SQL file.
#
#   ./scripts/backup.sh              -> backups/nutstash-YYYYMMDD-HHMMSS.sql.gz
#   ./scripts/backup.sh /mnt/safe    -> into another directory
#   KEEP=30 ./scripts/backup.sh      -> keep the newest 30 backups (default 14)
#
# Runs pg_dump inside the postgres container, so the host needs only Docker.
# Use COMPOSE_FILE to point at another compose file. Restore steps: docs/backups.md
set -eu

cd "$(dirname "$0")/.."
DEST="${1:-backups}"
KEEP="${KEEP:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="$DEST/nutstash-$STAMP.sql.gz"

mkdir -p "$DEST"
umask 077 # backups contain personal data: readable by the owner only

# Write to a temporary file first, so a failed dump never looks like a good backup.
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --clean --if-exists' \
  | gzip -9 > "$FILE.partial"
if [ ! -s "$FILE.partial" ]; then
  rm -f "$FILE.partial"
  echo "Backup failed: pg_dump wrote nothing. Is the postgres container running?" >&2
  exit 1
fi
mv "$FILE.partial" "$FILE"
echo "Backup written: $FILE ($(du -h "$FILE" | cut -f1))"

# Keep only the newest $KEEP backups in this directory.
ls -1t "$DEST"/nutstash-*.sql.gz 2>/dev/null | tail -n "+$((KEEP + 1))" | while read -r old; do
  rm -f "$old"
  echo "Removed old backup: $old"
done
