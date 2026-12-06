# Backups

## Make a backup

```bash
./scripts/backup.sh            # writes backups/wisp-YYYYMMDD-HHMMSS.sql.gz and wisp-blobs-….tar.gz
./scripts/backup.sh /mnt/safe  # or into another directory
```

The script runs `pg_dump` inside the `postgres` container, so you don't need Postgres tools on the host. It keeps the last 14 backups in the target directory (`KEEP=30 ./scripts/backup.sh` to change that).

Run it daily with cron:

```cron
15 3 * * * cd /opt/wisp && ./scripts/backup.sh >> backups/backup.log 2>&1
```

Copy the files somewhere off the server. A backup on the same disk doesn't survive the disk.

## Restore

1. Stop the apps, keep Postgres running:
   ```bash
   docker compose stop api worker web
   ```
2. Recreate the database and load the dump:
   ```bash
   docker compose exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" --if-exists "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
   gunzip -c backups/wisp-20261204-031500.sql.gz | docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1'
   ```
3. Start everything again. Migrations bring an older backup up to date:
   ```bash
   docker compose up -d
   ```

## Your own export

Each user can also download their data as JSON from Settings → Export everything.

## Canvas images

The canvas keeps image bytes on the `blobs-data` volume (`/data/blobs` in the `api` container). `backup.sh` writes them to `wisp-blobs-YYYYMMDD-HHMMSS.tar.gz` next to the SQL dump. To restore:

```bash
gunzip -c backups/wisp-blobs-20261204-031500.tar.gz | docker compose exec -T api sh -c 'tar -C /data/blobs -xf -'
```
