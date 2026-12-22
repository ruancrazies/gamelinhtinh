#!/bin/sh
# Database backups. `loop` (the backup service) or `once`; `restore <file> <new database>` unpacks one beside the live data.
set -eu

backup() {
  file="/backups/hubcity-$(date -u +%Y%m%dT%H%M%SZ).dump"
  # Written under another name first, so a half-finished file is never mistaken for a backup.
  # Chained with && because `set -e` does nothing inside `backup || ...` below.
  pg_dump --format=custom --file="$file.partial" &&
    pg_restore --list "$file.partial" >/dev/null &&
    mv "$file.partial" "$file" || return 1
  find /backups -name 'hubcity-*.dump' -mtime "+${KEEP_DAYS:-14}" -delete
  find /backups -name '*.partial' -mmin +720 -delete
  echo "backup written: $file ($(du -h "$file" | cut -f1))"
}

case "${1:-once}" in
  once) backup ;;
  loop)
    while :; do
      backup || echo "BACKUP FAILED" >&2
      sleep "${EVERY_SECONDS:-21600}"
    done
    ;;
  restore)
    [ "$3" != "$PGDATABASE" ] || { echo "refusing to restore over the live database" >&2; exit 1; }
    createdb "$3"
    pg_restore --exit-on-error --no-owner --dbname="$3" "$2"
    echo "restored $2 into database $3"
    ;;
  *) echo "usage: backup.sh once|loop|restore <file> <new database>" >&2; exit 2 ;;
esac
