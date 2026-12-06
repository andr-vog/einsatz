#!/usr/bin/env bash
# Richtet den Update-Dienst ein, mit dem sich die App aus dem Admin
# aktualisieren lässt (Seite „Aktualisierung“). Einmal als root aufrufen, auf
# einem Server, den deploy/server-einrichten.sh eingerichtet hat (das ruft
# dieses Script selbst auf):
#
#   sudo bash /opt/einsatz/deploy/update-dienst-einrichten.sh
#
# Danach die App einmal neu starten, damit sie das Verzeichnis update/ sieht:
#
#   cd /opt/einsatz && sudo docker compose -f compose.prod.yaml up -d --wait
#
# Was es tut: legt update/status (nur root schreibt, die App liest) und
# update/auftrag (nur die App, UID 1000, schreibt) an, installiert die
# systemd-Units aus deploy/update/ und sieht einmal auf main nach. Erneut
# aufrufen ist harmlos.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UNIT_DIR="${UNIT_DIR:-/etc/systemd/system}"
APP_UID=1000

[ "$(id -u)" -eq 0 ] || { echo "bitte als root aufrufen" >&2; exit 1; }
[ -f "$APP_DIR/compose.prod.yaml" ] || { echo "$APP_DIR ist kein Einsatz-Repository" >&2; exit 1; }
git -C "$APP_DIR" -c safe.directory="$APP_DIR" remote get-url origin >/dev/null ||
  { echo "$APP_DIR hat kein origin; mit git clone anlegen" >&2; exit 1; }

echo "==> $APP_DIR/update"
install -d -m 755 -o root -g root "$APP_DIR/update" "$APP_DIR/update/status"
install -d -m 700 -o "$APP_UID" -g "$APP_UID" "$APP_DIR/update/auftrag"
chmod +x "$APP_DIR/deploy/aktualisieren.sh"

echo "==> systemd-Units"
for unit in einsatz-update.path einsatz-update.service \
  einsatz-update-pruefen.service einsatz-update-pruefen.timer; do
  sed "s#@APP_DIR@#$APP_DIR#g" "$APP_DIR/deploy/update/$unit" > "$UNIT_DIR/$unit"
  chmod 644 "$UNIT_DIR/$unit"
done
cat > /etc/logrotate.d/einsatz-update <<'LOGROTATE'
/var/log/einsatz-update.log {
  monthly
  rotate 6
  compress
  missingok
  notifempty
}
LOGROTATE

systemctl daemon-reload
systemctl enable --now einsatz-update.path einsatz-update-pruefen.timer

echo "==> Auf main nach einer neuen Version sehen"
"$APP_DIR/deploy/aktualisieren.sh" pruefen

echo "Fertig. Jetzt die App neu starten, damit sie update/ sieht:"
echo "  cd $APP_DIR && docker compose -f compose.prod.yaml up -d --wait"
