#!/bin/sh
# Daily archive of the service state and of Caddy's certificates (docs/betrieb.md, "Sichern und Wiederherstellen").
# Installed on the host as /usr/local/sbin/minitandem-backup and run by cron as the deploy user (member of the group docker).
# Keeps the newest $KEEP archives of each kind (default 1: the owner's decision of 8 December 2026, one backup; 14 before that) and
# prints a line for each archive it removes, which cron appends to backup.log. Archives are readable by the deploy user only: the
# Caddy archive holds certificate keys. Copy them to another machine as well; a backup on the same server does not survive its loss.
set -eu
DIR=${BACKUP_DIR:-$HOME/backups}
KEEP=${KEEP:-1}
case $KEEP in '' | *[!0-9]* | 0) echo "backup: KEEP must be a number from 1" >&2; exit 2 ;; esac
STAMP=$(date +%F-%H%M)
OWNER="$(id -u):$(id -g)"
mkdir -p "$DIR"
chmod 700 "$DIR"
archive() { # volume, name
  docker run --rm -v "$1":/source:ro -v "$DIR":/backup alpine \
    sh -c "umask 077 && tar czf /backup/$2 -C /source . && chown $OWNER /backup/$2"
}
archive minitandem_state "minitandem-state-$STAMP.tgz"
archive minitandem_caddy-data "minitandem-caddy-$STAMP.tgz"
for kind in state caddy; do
  ls -1 "$DIR" | grep -E "^minitandem-$kind-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{4}\.tgz$" | sort -r | tail -n +$((KEEP + 1)) |
    while IFS= read -r old; do
      echo "$(date -Is) backup removed: $old ($(wc -c < "$DIR/$old" | tr -d ' ') bytes); newest $KEEP kept"
      rm -f -- "$DIR/$old"
    done
done
echo "$(date -Is) backup ok: minitandem-state-$STAMP.tgz minitandem-caddy-$STAMP.tgz"
