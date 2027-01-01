#!/usr/bin/env bash
# Externe Sicherung auf eine Hetzner Storage Box mit restic, als root auf dem
# Server. Zwei getrennte restic-Repositories mit je eigenem Passwort:
#
#   einsatz-sicherungen  das Volume einsatz_backups (die stündlichen,
#                        verschlüsselten Sicherungen von Datenbank und Uploads)
#   einsatz-schluessel   das Volume einsatz_patient-keys (die Schlüssel der
#                        Patientenprotokolle, je Rahmeneinsatz einer)
#
# Läuft Traccar auf dem Server (deploy/traccar.sh), kommt dessen Datenbank als
# pg_dump mit ins Repository einsatz-sicherungen (Tag traccar).
#
# Aufbewahrt werden 30 Tage. Die Schlüssel bewusst nicht länger: Ein nach
# 10 Jahren vernichteter Schlüssel ist erst weg, wenn er in keiner Sicherung
# mehr steckt (siehe README, „Patientenprotokoll: Schlüssel“).
#
# Aufrufe:
#   extern-sichern.sh einrichten --storagebox u123456 [--host NAME]
#        Einmal: SSH-Schlüssel für die Storage Box erzeugen und dort
#        hinterlegen (fragt einmal das Passwort der Storage Box), beide
#        Repositories anlegen, cron einrichten, erste Sicherung.
#   extern-sichern.sh sichern     beide Volumes sichern (stündlich per cron)
#   extern-sichern.sh pruefen     Rücksicherungstest: Repositories prüfen,
#        neueste Sicherung und Schlüssel in ein Wegwerf-Verzeichnis holen und
#        mit AUTH_ENCRYPTION_KEY öffnen. Einmal im Monat und vor Updates.
#   extern-sichern.sh status      letzte erfolgreiche Sicherung, Snapshots
#   extern-sichern.sh cron        nur cron einrichten (nach einer
#        Wiederherstellung auf einem neuen Server, siehe README)
#   extern-sichern.sh healthchecks SICHERN-URL PRUEFEN-URL
#        Ping-URLs von healthchecks.io (oder einer eigenen Instanz) für die
#        stündliche Sicherung und den monatlichen Rücksicherungstest; meldet
#        Start, Erfolg und Fehler samt dem Ende der Ausgabe. "" schaltet aus.
#
# Voraussetzung in der Hetzner-Konsole (Storage Box → Einstellungen):
# „SSH-Support“ an. „Externe Erreichbarkeit“ bleibt aus: Der Server steht
# selbst bei Hetzner und kommt auch ohne sie an die Storage Box.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONF_DIR="${EINSATZ_CONF_DIR:-/etc/einsatz}"
CONF="$CONF_DIR/extern-sichern.env"
STATE_DIR="${EINSATZ_STATE_DIR:-/var/lib/einsatz}"
OK_FILE="$STATE_DIR/extern-sichern.ok"
SECRETS_FILE="${SECRETS_FILE:-/root/einsatz-storagebox-geheimnisse.txt}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-einsatz}"
TRACCAR_DIR="${TRACCAR_DIR:-/opt/traccar}"
TRACCAR_DUMP_DIR="${TRACCAR_SICHERUNG_DIR:-/var/lib/einsatz/traccar}"
KEEP="30d"

say() { printf '\n==> %s\n' "$*"; }
die() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }
usage() { sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; }

[ "$(id -u)" -eq 0 ] || die "bitte als root aufrufen (sudo)"
command -v restic >/dev/null || die "restic fehlt: apt-get install restic"

# Das Verzeichnis eines Volumes der App auf dem Host. SICHERUNGEN_DIR und
# SCHLUESSEL_DIR ersetzen es (zum Testen ohne Docker).
volume_dir() {
  local override="$1" volume="${COMPOSE_PROJECT}_$2"
  if [ -n "$override" ]; then
    echo "$override"
    return
  fi
  docker volume inspect -f '{{.Mountpoint}}' "$volume" 2>/dev/null ||
    die "Volume $volume fehlt: App einmal starten (docker compose -f compose.prod.yaml up -d)"
}

load_conf() {
  [ -f "$CONF" ] || die "$CONF fehlt: zuerst $0 einrichten --storagebox u…"
  # shellcheck disable=SC1090
  . "$CONF"
  export RESTIC_CACHE_DIR="${RESTIC_CACHE_DIR:-/var/cache/restic}"
}

# restic auf eines der beiden Repositories: repo sicherungen|schluessel …
repo() {
  local which="$1"
  shift
  local url password
  case "$which" in
    sicherungen) url="$REPO_SICHERUNGEN"; password="$CONF_DIR/restic-sicherungen.passwort" ;;
    schluessel) url="$REPO_SCHLUESSEL"; password="$CONF_DIR/restic-schluessel.passwort" ;;
  esac
  local opts=(-r "$url" --password-file "$password")
  if [[ "$url" == sftp:* ]]; then
    opts+=(-o "sftp.command=ssh -F $CONF_DIR/storagebox-ssh.conf einsatz-storagebox -s sftp")
  fi
  restic "${opts[@]}" "$@"
}

# ------------------------------------------------------------ einrichten ---

cmd_einrichten() {
  local box="" host="" local_base=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --storagebox) box="${2:?}"; shift 2 ;;
      --host) host="${2:?}"; shift 2 ;;
      # Nur zum Testen: Repositories in einem lokalen Verzeichnis statt auf
      # der Storage Box.
      --lokal) local_base="${2:?}"; shift 2 ;;
      *) die "unbekannte Option $1" ;;
    esac
  done
  [ -f "$CONF" ] && die "$CONF gibt es schon; neu einrichten: Datei löschen und erneut aufrufen"
  install -d -m 700 "$CONF_DIR" "$STATE_DIR"

  local sicherungen schluessel
  if [ -n "$local_base" ]; then
    sicherungen="$local_base/einsatz-sicherungen"
    schluessel="$local_base/einsatz-schluessel"
  else
    [[ "$box" =~ ^u[0-9]+(-sub[0-9]+)?$ ]] || die "--storagebox: Benutzer der Storage Box, etwa u123456"
    host="${host:-${box%%-sub*}.your-storagebox.de}"
    [[ "$host" =~ ^[a-z0-9.-]+$ ]] || die "--host: kein gültiger Name"
    setup_ssh "$box" "$host"
    sicherungen="sftp:einsatz-storagebox:einsatz-sicherungen"
    schluessel="sftp:einsatz-storagebox:einsatz-schluessel"
  fi

  say "Passwörter der beiden Repositories"
  umask 077
  for name in sicherungen schluessel; do
    [ -f "$CONF_DIR/restic-$name.passwort" ] || openssl rand -base64 32 > "$CONF_DIR/restic-$name.passwort"
  done
  cat > "$CONF" <<EOF
# Erzeugt von deploy/extern-sichern.sh einrichten
STORAGEBOX=$box
STORAGEBOX_HOST=$host
REPO_SICHERUNGEN=$sicherungen
REPO_SCHLUESSEL=$schluessel
EOF
  {
    echo "Externe Sicherung von Einsatz, erzeugt $(date '+%Y-%m-%d %H:%M')"
    echo "In den Passwort-Manager übernehmen, dann diese Datei löschen."
    echo "Ohne diese Passwörter lässt sich nach einem Ausfall des Servers nichts"
    echo "zurückholen. Dazu gehören AUTH_ENCRYPTION_KEY aus /opt/einsatz/.env"
    echo "und das Passwort der Storage Box."
    echo
    echo "Repository Sicherungen: ${sicherungen/einsatz-storagebox/$box@$host}"
    echo "  Passwort: $(cat "$CONF_DIR/restic-sicherungen.passwort")"
    echo "Repository Schlüssel:   ${schluessel/einsatz-storagebox/$box@$host}"
    echo "  Passwort: $(cat "$CONF_DIR/restic-schluessel.passwort")"
    echo "  (Storage Box über SFTP auf Port 23)"
  } > "$SECRETS_FILE"
  umask 022
  load_conf

  say "Repositories anlegen"
  local existing=0
  for name in sicherungen schluessel; do
    if repo "$name" cat config >/dev/null 2>&1; then
      echo "$name: vorhandenes Repository gefunden"
      existing=1
    else
      repo "$name" init
    fi
  done
  if [ "$existing" -eq 1 ]; then
    # Neuer Server nach einem Ausfall: Eine Sicherung der noch leeren Volumes
    # wäre ab jetzt „latest“. Erst zurückholen, dann cron einschalten.
    say "Vorhandene Sicherungen: nichts gesichert, kein cron"
    echo "Zuerst zurückholen (README, „Nach einem Ausfall des Servers“), dann:"
    echo "  $0 cron"
    return
  fi
  install_cron
  cmd_sichern
  say "Fertig"
  echo "Passwörter aus $SECRETS_FILE in den Passwort-Manager, Datei löschen."
  echo "Dann einmal den Rücksicherungstest: $0 pruefen"
}

install_cron() {
  say "cron: stündlich sichern (:47), am 1. jedes Monats um 4:23 prüfen"
  cat > /etc/cron.d/einsatz-extern-sichern <<EOF
# Externe Sicherung auf die Storage Box, siehe deploy/extern-sichern.sh.
47 * * * * root $APP_DIR/deploy/extern-sichern.sh sichern >> /var/log/einsatz-extern-sichern.log 2>&1
# Rücksicherungstest einmal im Monat.
23 4 1 * * root $APP_DIR/deploy/extern-sichern.sh pruefen >> /var/log/einsatz-extern-sichern.log 2>&1
EOF
  cat > /etc/logrotate.d/einsatz-extern-sichern <<'EOF'
/var/log/einsatz-extern-sichern.log {
  monthly
  rotate 6
  compress
  missingok
  notifempty
}
EOF
}

setup_ssh() {
  local box="$1" host="$2" key="$CONF_DIR/storagebox-id_ed25519"
  say "SSH-Zugang zur Storage Box $box@$host (Port 23)"
  # Ohne Passphrase, denn cron sichert unbeaufsichtigt. Der Schlüssel öffnet
  # nur die Storage Box; die Sicherungen darauf sind verschlüsselt.
  [ -f "$key" ] || ssh-keygen -q -t ed25519 -N "" -C "einsatz-sicherung@$(hostname)" -f "$key"
  ssh-keyscan -p 23 -t ed25519 "$host" 2>/dev/null > "$CONF_DIR/storagebox-known_hosts"
  [ -s "$CONF_DIR/storagebox-known_hosts" ] ||
    die "$host:23 antwortet nicht. In der Hetzner-Konsole „SSH-Support“ einschalten. Steht der Server nicht bei Hetzner, auch „Externe Erreichbarkeit“."
  cat > "$CONF_DIR/storagebox-ssh.conf" <<EOF
Host einsatz-storagebox
  HostName $host
  User $box
  Port 23
  IdentityFile $key
  IdentitiesOnly yes
  UserKnownHostsFile $CONF_DIR/storagebox-known_hosts
  StrictHostKeyChecking yes
  ServerAliveInterval 30
EOF
  if ssh -F "$CONF_DIR/storagebox-ssh.conf" -o BatchMode=yes einsatz-storagebox ls >/dev/null 2>&1; then
    echo "Schlüssel ist auf der Storage Box schon hinterlegt."
    return
  fi
  echo "Jetzt fragt die Storage Box einmal nach ihrem Passwort (Hetzner-Konsole)."
  # install-ssh-key ergänzt authorized_keys, statt es zu ersetzen.
  ssh -F "$CONF_DIR/storagebox-ssh.conf" -o PubkeyAuthentication=no einsatz-storagebox install-ssh-key < "$key.pub" ||
    die "Schlüssel nicht hinterlegt. Von Hand: $key.pub in der Hetzner-Konsole bei der Storage Box eintragen, dann erneut aufrufen (vorher $CONF löschen, falls vorhanden)."
  ssh -F "$CONF_DIR/storagebox-ssh.conf" -o BatchMode=yes einsatz-storagebox ls >/dev/null ||
    die "Anmeldung mit dem Schlüssel klappt nicht."
}

# --------------------------------------------------------------- sichern ---

traccar_here() { [ -f "$TRACCAR_DIR/compose.yaml" ]; }

# Nie zwei restic-Läufe gleichzeitig: `check` sperrt das Repository.
lock() {
  exec 9> "$STATE_DIR/lock"
  flock "$@" 9 || die "eine andere externe Sicherung oder Prüfung läuft gerade"
}

cmd_sichern() {
  load_conf
  lock -n
  local backups keys
  backups="$(volume_dir "${SICHERUNGEN_DIR:-}" backups)"
  keys="$(volume_dir "${SCHLUESSEL_DIR:-}" patient-keys)"

  echo "--- $(date '+%Y-%m-%d %H:%M:%S') externe Sicherung"
  # Feste --host-Angabe: Snapshots bleiben auch nach einem Umzug auf einen
  # neuen Server eine Reihe. Abgebrochene Sicherungen der App (….unfertig)
  # und halbfertige Schlüsseldateien (.….tmp) gehören nicht dazu.
  repo sicherungen backup --host einsatz --tag einsatz --exclude '*.unfertig' "$backups"
  repo schluessel backup --host einsatz --tag einsatz --exclude '.*.tmp' "$keys"
  if traccar_here; then
    bash "$APP_DIR/deploy/traccar.sh" sichern
    repo sicherungen backup --host einsatz --tag traccar --exclude '.*.tmp' "$TRACCAR_DUMP_DIR"
  fi

  # Einmal am Tag aufräumen: alles älter als 30 Tage weg, auch aus dem
  # Speicher der Storage Box.
  if [ "$(date +%H)" = "03" ] || [ "${AUFRAEUMEN:-}" = 1 ]; then
    for name in sicherungen schluessel; do
      repo "$name" forget --host einsatz --keep-within "$KEEP" --prune
    done
  fi
  date '+%Y-%m-%d %H:%M:%S' > "$OK_FILE"
  echo "--- fertig"
}

# Die externe Sicherung kann durchlaufen, obwohl die Sicherung der App seit
# Stunden scheitert; dann schiebt sie nur alte Stände weg. Darum gilt der
# Lauf aus cron nur, wenn die neueste Sicherung der App höchstens 2 h alt ist.
sichern_aus_cron() {
  cmd_sichern
  local backups
  backups="$(volume_dir "${SICHERUNGEN_DIR:-}" backups)"
  [ -n "$(find "$backups" -mindepth 1 -maxdepth 1 -type d -name 'einsatz-*' ! -name '*.unfertig' -mmin -120 -print -quit)" ] ||
    die "die neueste Sicherung der App ist älter als 2 Stunden; siehe /var/log/einsatz-backup.log"
}

# ----------------------------------------------------------- healthchecks ---

cmd_healthchecks() {
  [ $# -eq 2 ] || die "Aufruf: $0 healthchecks SICHERN-URL PRUEFEN-URL (\"\" schaltet einen aus)"
  load_conf
  local url
  for url in "$1" "$2"; do
    [ -z "$url" ] || [[ "$url" =~ ^https://[A-Za-z0-9./_:-]+$ ]] || die "keine https-URL: $url"
  done
  sed -i '/^HC_SICHERN=/d; /^HC_PRUEFEN=/d' "$CONF"
  printf 'HC_SICHERN=%s\nHC_PRUEFEN=%s\n' "$1" "$2" >> "$CONF"
  for url in "$1" "$2"; do
    [ -z "$url" ] || curl -fsS -m 10 --retry 3 -o /dev/null --data-raw "eingerichtet auf $(hostname)" "$url/log" ||
      die "$url antwortet nicht"
  done
  echo "Eingetragen in $CONF; je eine Testmeldung als Log-Eintrag geschickt."
}

# Führt ein Kommando aus und meldet es an eine Ping-URL von healthchecks.io:
# /start vorher, danach /<Exit-Code> mit den letzten 10 kB der Ausgabe. Eine
# nicht erreichbare Ping-URL hält die Sicherung nie auf.
with_ping() {
  local url="$1"
  shift
  if [ -z "$url" ]; then
    "$@"
    return
  fi
  local log rc
  log="$(mktemp)"
  curl -fsS -m 10 --retry 3 -o /dev/null "$url/start" || true
  # set +e nur für die Pipe. Im Kommando selbst muss set -e wieder gelten,
  # sonst liefe es nach einem gescheiterten restic weiter und meldete Erfolg.
  set +e
  (set -e; "$@") 2>&1 | tee "$log"
  rc=${PIPESTATUS[0]}
  set -e
  tail -c 10000 "$log" | curl -fsS -m 10 --retry 3 -o /dev/null --data-binary @- "$url/$rc" || true
  rm -f "$log"
  return "$rc"
}

# ---------------------------------------------------------------- pruefen ---

cmd_pruefen() {
  load_conf
  lock -w 900
  local backups keys
  backups="$(volume_dir "${SICHERUNGEN_DIR:-}" backups)"
  keys="$(volume_dir "${SCHLUESSEL_DIR:-}" patient-keys)"
  # Global, damit der trap es am Ende noch kennt.
  work="$(mktemp -d /var/tmp/einsatz-pruefung.XXXXXX)"
  trap 'rm -rf "$work"' EXIT

  say "Repositories prüfen (mit 5 % der Daten)"
  for name in sicherungen schluessel; do
    repo "$name" check --read-data-subset=5%
  done

  say "Neueste Sicherung der App zurückholen"
  local newest
  newest="$(repo sicherungen ls --host einsatz --path "$backups" latest "$backups" |
    sed -n "s|^$backups/\(einsatz-[^/]*\)\$|\1|p" | grep -v '\.unfertig$' | sort | tail -n 1)"
  [ -n "$newest" ] || die "keine Sicherung im Repository"
  repo sicherungen restore --host einsatz --path "$backups" "latest:$backups/$newest" --target "$work/sicherungen/$newest"

  say "Schlüssel der Patientenprotokolle zurückholen"
  repo schluessel restore --host einsatz --path "$keys" "latest:$keys" --target "$work/schluessel"

  # Die App läuft als UID 1000. restic stellt Besitzer und Rechte der Dateien
  # wieder her, legt aber die Zielverzeichnisse selbst als root mit 0700 an
  # (auch das der Sicherung); darum alles in der Wegwerf-Kopie an UID 1000.
  chmod 755 "$work"
  chown -R 1000:1000 "$work/sicherungen" "$work/schluessel"
  chmod 700 "$work/sicherungen" "$work/schluessel"

  if [ -n "${PRUEFEN_OHNE_DOCKER:-}" ]; then
    echo "Ohne Docker: $work/sicherungen/$newest und $work/schluessel liegen bereit."
    find "$work" -type f | sed "s|^$work/||" | sort
  else
    say "Sicherung $newest mit AUTH_ENCRYPTION_KEY prüfen"
    run_in_app "$work/sicherungen" /pruefung npm run -s backup -- verify "$newest"
    say "Schlüssel mit AUTH_ENCRYPTION_KEY öffnen"
    run_in_app "$work/schluessel" /pruefung npm run -s patient:keys -- verify /pruefung
  fi

  if traccar_here; then
    say "Sicherung von Traccar zurückholen und lesen"
    repo sicherungen restore --host einsatz --path "$TRACCAR_DUMP_DIR" "latest:$TRACCAR_DUMP_DIR" --target "$work/traccar"
    if [ -n "${PRUEFEN_OHNE_DOCKER:-}" ]; then
      [ -s "$work/traccar/traccar.dump" ] || die "traccar.dump fehlt in der Sicherung"
    else
      # Das Verzeichnis erst ganz lesen, dann durchsuchen: „| grep -q“ schließt
      # beim ersten Treffer, docker bricht mit „broken pipe“ ab, und pipefail
      # macht daraus einen Fehler, obwohl der Dump in Ordnung ist.
      local toc
      toc="$(read_dump --list)" || die "traccar.dump aus der Sicherung ist nicht lesbar"
      grep -q 'TABLE public tc_devices' <<< "$toc" || die "traccar.dump enthält die Tabelle tc_devices nicht"
      # --list liest nur den Anfang; erst das hier liest auch alle Daten.
      read_dump --file=/dev/null || die "traccar.dump aus der Sicherung ist beschädigt"
      echo "traccar.dump lesbar."
    fi
  fi

  local live restored
  live="$(find "$keys" -name '*.key' | wc -l)"
  restored="$(find "$work/schluessel" -name '*.key' | wc -l)"
  echo
  echo "Schlüsseldateien: $restored zurückgeholt, $live im Volume."
  [ "$restored" -ge "$live" ] ||
    echo "Achtung: Seit der letzten externen Sicherung sind Schlüssel dazugekommen; $0 sichern."
  say "Rücksicherungstest bestanden"
  date '+%Y-%m-%d %H:%M:%S' > "$STATE_DIR/extern-pruefung.ok"
}

# pg_restore auf den zurückgeholten Dump von Traccar, ohne Datenbank.
read_dump() {
  docker run --rm -i --network none postgres:18 pg_restore "$@" < "$work/traccar/traccar.dump"
}

# Ein Kommando im Image der App, mit AUTH_ENCRYPTION_KEY aus der .env und
# dem Verzeichnis schreibgeschützt unter $2; ohne Datenbank und ohne die
# Volumes der laufenden App.
run_in_app() {
  local dir="$1" target="$2"
  shift 2
  (cd "$APP_DIR" && docker compose -f compose.prod.yaml run --rm -T --no-deps \
    -e BACKUP_DIR="$target" -v "$dir:$target:ro" --entrypoint "$1" backup "${@:2}")
}

# ----------------------------------------------------------------- status ---

cmd_status() {
  load_conf
  echo "Letzte externe Sicherung: $(cat "$OK_FILE" 2>/dev/null || echo nie)"
  echo "Letzter Rücksicherungstest: $(cat "$STATE_DIR/extern-pruefung.ok" 2>/dev/null || echo nie)"
  for name in sicherungen schluessel; do
    echo
    echo "== $name"
    repo "$name" snapshots --host einsatz --latest 3
  done
}

case "${1:-}" in
  einrichten) shift; cmd_einrichten "$@" ;;
  sichern) load_conf; with_ping "${HC_SICHERN:-}" sichern_aus_cron ;;
  pruefen) load_conf; with_ping "${HC_PRUEFEN:-}" cmd_pruefen ;;
  healthchecks) shift; cmd_healthchecks "$@" ;;
  status) cmd_status ;;
  cron) load_conf; install_cron ;;
  -h | --help | "") usage ;;
  *) die "unbekannter Aufruf $1 (--help zeigt alle)" ;;
esac
