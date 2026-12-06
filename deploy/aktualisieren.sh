#!/usr/bin/env bash
# Update-Dienst für Einsatz: aktualisiert die App auf den neuesten Stand von
# main, beauftragt aus dem Admin (Seite „Aktualisierung“) oder von Hand. Läuft
# als root auf dem Host, nie in einem Container: Die App selbst bekommt
# keinen Zugriff auf Docker, sie legt nur einen Auftrag ab.
#
#   aktualisieren.sh pruefen     auf main nach einer neuen Version sehen
#                                (stündlich per einsatz-update-pruefen.timer)
#   aktualisieren.sh auftrag     den Auftrag der App ausführen
#                                (einsatz-update.path, sobald einer da ist)
#   aktualisieren.sh jetzt       von Hand auf den neuesten Stand von main
#
# Ein Update: Stand von main holen, nur vorwärts (fast-forward) und ohne
# lokale Änderungen; neues Image bauen, während die alte Version läuft;
# Datenbank sichern; neu starten und warten, bis die App gesund ist. Scheitern
# Bauen oder Sicherung, läuft die alte Version einfach weiter. Scheitert der
# Start, kehrt der Dienst zu Code und Image der alten Version zurück; die
# Sicherung von vorhin steht im Protokoll.
#
# Das Verzeichnis update/ neben compose.prod.yaml teilt der Dienst mit der App:
#   update/status/   schreibt nur der Dienst (root), die App liest es
#   update/auftrag/  schreibt nur die App (UID 1000); der Dienst liest daraus
#                    nur eine kurze Zeile und prüft sie selbst.
#
# Steht in /etc/einsatz/ueberwachung.env eine Ping-URL HC_UPDATE (siehe
# deploy/ueberwachen.sh), meldet der Dienst dorthin: nach jedem stündlichen
# Blick auf main, ob das letzte Update gelang, und ein gescheitertes Update
# sofort. Hängt ein Update oder läuft der Timer nicht, bleibt die Meldung aus.
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
STATUS_DIR="$APP_DIR/update/status"
ORDER_DIR="$APP_DIR/update/auftrag"
LOCK_FILE="${LOCK_FILE:-/run/einsatz-update.lock}"
HISTORY_LOG="${HISTORY_LOG:-/var/log/einsatz-update.log}"
MONITOR_CONF="${MONITOR_CONF:-/etc/einsatz/ueberwachung.env}"
BRANCH="main"
COMPOSE=(docker compose -f compose.prod.yaml)

declare -A STATE=()

now() { date --iso-8601=seconds; }
git_() { git -C "$APP_DIR" -c safe.directory="$APP_DIR" "$@"; }

# Liest update/status/stand, ohne ihn auszuführen: Schlüssel=Wert je Zeile.
load_state() {
  local key value
  STATE=()
  [ -f "$STATUS_DIR/stand" ] || return 0
  while IFS='=' read -r key value; do
    [[ "$key" =~ ^[a-z_]+$ ]] && STATE["$key"]="$value"
  done < "$STATUS_DIR/stand"
}

# Setzt Werte (schluessel=wert …) und schreibt den Stand atomar.
set_state() {
  local pair key
  for pair in "$@"; do
    key="${pair%%=*}"
    STATE["$key"]="$(printf '%s' "${pair#*=}" | tr '\n\r' '  ')"
  done
  local tmp
  tmp="$(mktemp "$STATUS_DIR/.stand.XXXXXX")"
  for key in dienst geprueft ausgecheckt neueste lauf lauf_beginn lauf_ende lauf_ziel lauf_meldung; do
    [ -n "${STATE[$key]:-}" ] && printf '%s=%s\n' "$key" "${STATE[$key]}" >> "$tmp"
  done
  chmod 644 "$tmp"
  mv -f "$tmp" "$STATUS_DIR/stand"
}

# Meldet an healthchecks.io: report [fail] TEXT. Ohne HC_UPDATE oder wenn
# healthchecks.io nicht antwortet, geschieht nichts; ein Update hält das nie auf.
report() {
  local url suffix=""
  [ -r "$MONITOR_CONF" ] || return 0
  url="$(sed -n 's/^HC_UPDATE=//p' "$MONITOR_CONF" | tail -n 1)"
  [[ "$url" =~ ^https?://[A-Za-z0-9./_:-]+$ ]] || return 0
  if [ "$1" = fail ]; then
    suffix=/fail
    shift
  fi
  curl -fsS -m 10 --retry 2 -o /dev/null --data-raw "$1" "$url$suffix" || true
}

# Commit, aus dem das laufende Image gebaut ist (leer, wenn unbekannt).
image_version() {
  docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' einsatz/app:latest 2>/dev/null |
    sed -n 's/^EINSATZ_VERSION=//p'
}

# Das Image von vor dem Update wieder zum aktuellen machen.
restore_image() {
  docker image inspect einsatz/app:vorher >/dev/null 2>&1 &&
    docker image tag einsatz/app:vorher einsatz/app:latest
  return 0
}

# Holt main und schreibt, welche Commits neu sind.
check() {
  git_ fetch --quiet origin "$BRANCH" || return 1
  local head latest tmp
  head="$(git_ rev-parse HEAD)" || return 1
  latest="$(git_ rev-parse "origin/$BRANCH")" || return 1
  tmp="$(mktemp "$STATUS_DIR/.neu.XXXXXX")"
  git_ log --max-count=100 --format='%H%x09%cI%x09%s' "$head..$latest" > "$tmp" || return 1
  chmod 644 "$tmp"
  mv -f "$tmp" "$STATUS_DIR/neu.tsv"
  set_state dienst=1 "geprueft=$(now)" "ausgecheckt=$head" "neueste=$latest"
}

fail() {
  echo "FEHLER: $1"
  set_state lauf=fehler "lauf_ende=$(now)" "lauf_meldung=$1"
  report fail "Update gescheitert: $1"
  exit 1
}

# Das eigentliche Update auf $1, mit Protokoll in update/status/protokoll.log.
update_to() {
  local target="$1" old backup
  set_state lauf=laeuft "lauf_beginn=$(now)" lauf_ende= "lauf_ziel=$target" "lauf_meldung=läuft"
  : > "$STATUS_DIR/protokoll.log"
  chmod 644 "$STATUS_DIR/protokoll.log"
  exec > >(tee -a "$STATUS_DIR/protokoll.log" "$HISTORY_LOG") 2>&1
  cd "$APP_DIR"

  echo "==> $(now): Update auf $target"
  check
  [ "$target" = "${STATE[neueste]}" ] ||
    fail "$target ist nicht mehr der neueste Stand von $BRANCH. Bitte neu prüfen."
  old="$(git_ rev-parse HEAD)"
  if [ "$old" = "$target" ] && [ "$(image_version)" = "$target" ]; then
    echo "Bereits auf dem neuesten Stand."
    set_state lauf=ok "lauf_ende=$(now)" "lauf_meldung=Bereits auf dem neuesten Stand"
    return 0
  fi
  git_ merge-base --is-ancestor "$old" "$target" ||
    fail "Der Stand auf dem Server ist nicht in $BRANCH enthalten; bitte von Hand prüfen."
  git_ diff --quiet HEAD -- ||
    fail "Auf dem Server gibt es lokale Änderungen in $APP_DIR; bitte von Hand prüfen (git status)."

  echo "==> Neu:"
  git_ log --format='  %h %s' "$old..$target"

  echo "==> Code auf $target"
  git_ merge --ff-only --quiet "$target" || fail "git merge fehlgeschlagen, nichts geändert."

  # Gebaut wird, während die alte Version weiterläuft; erst danach die
  # Sicherung, damit sie so nah wie möglich vor dem Neustart liegt.
  echo "==> Image bauen"
  docker image inspect einsatz/app:latest >/dev/null 2>&1 &&
    docker image tag einsatz/app:latest einsatz/app:vorher
  if ! EINSATZ_VERSION="$target" "${COMPOSE[@]}" build; then
    git_ reset --quiet --hard "$old"
    restore_image
    fail "Bauen fehlgeschlagen; die bisherige Version ($(git_ rev-parse --short "$old")) läuft weiter."
  fi

  echo "==> Sicherung der Datenbank"
  if ! "${COMPOSE[@]}" run --rm -T backup; then
    git_ reset --quiet --hard "$old"
    restore_image
    fail "Sicherung fehlgeschlagen; nicht aktualisiert, die bisherige Version läuft weiter."
  fi

  echo "==> Neu starten (Migration, dann App)"
  if ! "${COMPOSE[@]}" up -d --wait; then
    echo "==> Start fehlgeschlagen, zurück auf $old"
    "${COMPOSE[@]}" logs --tail=50 migrate app || true
    git_ reset --quiet --hard "$old"
    restore_image
    "${COMPOSE[@]}" up -d --wait || true
    check || true
    fail "Start fehlgeschlagen; zurück auf $(git_ rev-parse --short "$old"). Lief die Migration schon, hilft nur die Sicherung von eben (siehe Protokoll)."
  fi

  docker image rm einsatz/app:vorher >/dev/null 2>&1 || true
  docker image prune -f >/dev/null || true
  docker builder prune -f --filter until=168h >/dev/null || true
  check || true
  set_state lauf=ok "lauf_ende=$(now)" "lauf_meldung=Aktualisiert auf $(git_ rev-parse --short "$target")"
  report "Aktualisiert auf $(git_ rev-parse --short "$target")"
  echo "==> $(now): Fertig"
}

# Liest den Auftrag der App, nimmt ihn aus dem Verzeichnis und führt ihn aus.
# Was dort liegt, hat die App geschrieben: nur eine reguläre Datei, nur die
# erste Zeile, nur die bekannten Formen.
run_order() {
  local line="" file="$ORDER_DIR/auftrag"
  if [ -f "$file" ] && [ ! -L "$file" ]; then
    line="$(head -c 200 "$file" | head -n 1)"
  fi
  find "$ORDER_DIR" -mindepth 1 -delete
  case "$line" in
    pruefen) check ;;
    "aktualisieren "*)
      local target="${line#aktualisieren }"
      [[ "$target" =~ ^[0-9a-f]{40}$ ]] || { echo "Unbekannter Auftrag" >&2; return 1; }
      update_to "$target"
      ;;
    "") ;;
    *) echo "Unbekannter Auftrag" >&2; return 1 ;;
  esac
}

main() {
  [ "$(id -u)" -eq 0 ] || { echo "bitte als root aufrufen" >&2; exit 1; }
  [ -d "$STATUS_DIR" ] && [ -d "$ORDER_DIR" ] ||
    { echo "$APP_DIR/update fehlt; zuerst deploy/update-dienst-einrichten.sh" >&2; exit 1; }
  exec 9> "$LOCK_FILE"
  load_state
  case "${1:-}" in
    pruefen)
      # Läuft gerade ein Update, prüft es selbst.
      flock -n 9 || exit 0
      # Ein Update, das ohne Ende stehen blieb (Neustart des Servers), ist
      # abgebrochen: Hält niemand die Sperre, läuft keins.
      [ "${STATE[lauf]:-}" = laeuft ] &&
        set_state lauf=fehler "lauf_ende=$(now)" "lauf_meldung=Abgebrochen (Dienst oder Server neu gestartet)"
      if ! check; then
        report fail "Blick auf main gescheitert (git fetch); siehe journalctl -u einsatz-update-pruefen"
        exit 1
      fi
      # Solange das letzte Update gescheitert ist, bleibt der Check rot; grün
      # wird er erst mit einem gelungenen Update.
      if [ "${STATE[lauf]:-}" = fehler ]; then
        report fail "Letztes Update gescheitert (${STATE[lauf_ende]:-}): ${STATE[lauf_meldung]:-}"
      else
        report "Geprüft; ausgecheckt ${STATE[ausgecheckt]:0:7}, neueste ${STATE[neueste]:0:7}"
      fi
      ;;
    auftrag)
      flock -w 3600 9
      run_order
      ;;
    jetzt)
      flock -w 60 9
      check
      update_to "${STATE[neueste]}"
      ;;
    *)
      sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'
      exit 2
      ;;
  esac
}

# Erst ganz einlesen, dann ausführen: Das Update tauscht diese Datei aus,
# während sie läuft.
main "$@"
exit
