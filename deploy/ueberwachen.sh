#!/usr/bin/env bash
# Überwachung der App über healthchecks.io (oder eine eigene Instanz), als
# root auf dem Server. Zwei Checks:
#
#   Einsatz: erreichbar     alle 5 Minuten fragt der Server seine App über die
#                           öffentliche Adresse (https://DOMAIN/gesund, also
#                           durch DNS, Caddy und TLS) und meldet „ok“. Bleibt
#                           die Meldung aus (App, Datenbank, Caddy, Zertifikat
#                           oder der ganze Server weg), schlägt healthchecks.io
#                           nach der Grace Time Alarm.
#   Einsatz: Update-Dienst  meldet deploy/aktualisieren.sh: stündlich nach dem
#                           Blick auf main, Fehler eines Updates sofort. Hängt
#                           ein Update oder läuft der Timer nicht mehr, bleibt
#                           die Meldung aus.
#
# Aufrufe:
#   ueberwachen.sh einrichten ERREICHBAR-URL UPDATE-URL [--domain DOMAIN]
#        Ping-URLs eintragen (/etc/einsatz/ueberwachung.env), cron einrichten,
#        einmal prüfen. DOMAIN kommt sonst aus /opt/infra/.env. "" als URL
#        schaltet einen Check aus. Erneut aufrufen ist harmlos.
#   ueberwachen.sh pruefen    die App einmal von außen fragen (cron)
#   ueberwachen.sh status     Einstellungen und Antwort der App zeigen
set -euo pipefail

CONF_DIR="${EINSATZ_CONF_DIR:-/etc/einsatz}"
CONF="$CONF_DIR/ueberwachung.env"
INFRA_ENV="${INFRA_ENV:-/opt/infra/.env}"
CRON_FILE="${CRON_FILE:-/etc/cron.d/einsatz-ueberwachung}"
SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
# Nur für Tests: http statt https für die Adresse der App.
SCHEME="${UEBERWACHEN_SCHEME:-https}"

die() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }
usage() { sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; }

# Liest einen Wert aus einer Datei mit Schlüssel=Wert-Zeilen, ohne sie
# auszuführen.
value_of() {
  [ -r "$2" ] || return 0
  sed -n "s/^$1=//p" "$2" | tail -n 1
}

valid_url() { [ -z "$1" ] || [[ "$1" =~ ^https?://[A-Za-z0-9./_:-]+$ ]]; }

# Meldet an eine Ping-URL: ping URL [/log|/fail] TEXT. Hält nie etwas auf.
ping_hc() {
  local url="$1" suffix="$2" text="$3"
  [ -n "$url" ] || return 0
  curl -fsS -m 10 --retry 2 -o /dev/null --data-raw "$text" "$url$suffix" || true
}

# Fragt https://DOMAIN/gesund; gibt „ok“ oder den Grund aus, Exit-Code 0/1.
ask_app() {
  local domain="$1" body err code text
  body="$(mktemp)"
  err="$(mktemp)"
  if ! code="$(curl -sS -m 20 --retry 2 --retry-delay 5 -o "$body" -w '%{http_code}' \
    "$SCHEME://$domain/gesund" 2>"$err")"; then
    echo "nicht erreichbar: $(head -n 1 "$err")"
    rm -f "$body" "$err"
    return 1
  fi
  text="$(head -c 200 "$body")"
  rm -f "$body" "$err"
  if [ "$code" = 200 ] && [ "$text" = ok ]; then
    echo ok
    return 0
  fi
  echo "HTTP $code: $text"
  return 1
}

cmd_pruefen() {
  local domain url result
  domain="$(value_of DOMAIN "$CONF")"
  url="$(value_of HC_ERREICHBAR "$CONF")"
  [ -n "$domain" ] || die "$CONF fehlt oder nennt keine DOMAIN; zuerst: $0 einrichten"
  if result="$(ask_app "$domain")"; then
    ping_hc "$url" "" "$SCHEME://$domain/gesund: ok"
    return 0
  fi
  # Kein /fail: Ein Neustart beim Update dauert ein, zwei Minuten und soll
  # keinen Alarm auslösen. Erst wenn die Meldung länger als die Grace Time
  # ausbleibt, schlägt healthchecks.io an; der Grund steht im Log des Checks.
  ping_hc "$url" /log "$SCHEME://$domain/gesund: $result"
  echo "$result" >&2
  return 1
}

cmd_einrichten() {
  [ $# -ge 2 ] || die "Aufruf: $0 einrichten ERREICHBAR-URL UPDATE-URL [--domain DOMAIN]"
  local erreichbar="$1" update="$2" domain=""
  shift 2
  while [ $# -gt 0 ]; do
    case "$1" in
      --domain) domain="${2:?}"; shift 2 ;;
      *) die "unbekannt: $1" ;;
    esac
  done
  valid_url "$erreichbar" || die "keine URL: $erreichbar"
  valid_url "$update" || die "keine URL: $update"
  [ -n "$domain" ] || domain="$(value_of DOMAIN "$INFRA_ENV")"
  [ -n "$domain" ] || die "--domain fehlt (und $INFRA_ENV nennt keine DOMAIN)"
  [[ "$domain" =~ ^[a-z0-9.-]+(:[0-9]+)?$ ]] || die "--domain: nur Kleinbuchstaben, Ziffern, Punkt und -"

  install -d -m 700 "$CONF_DIR"
  local tmp
  tmp="$(mktemp "$CONF_DIR/.ueberwachung.XXXXXX")"
  printf 'DOMAIN=%s\nHC_ERREICHBAR=%s\nHC_UPDATE=%s\n' "$domain" "$erreichbar" "$update" > "$tmp"
  chmod 600 "$tmp"
  mv -f "$tmp" "$CONF"

  cat > "$CRON_FILE" <<CRON
# Erreichbarkeit der App an healthchecks.io melden, siehe README.
*/5 * * * * root $SCRIPT pruefen >/dev/null 2>&1
CRON
  chmod 644 "$CRON_FILE"

  ping_hc "$update" /log "eingerichtet auf $(hostname)"
  echo "Eingetragen in $CONF, cron in $CRON_FILE."
  echo "Erste Prüfung von $SCHEME://$domain/gesund:"
  cmd_pruefen && echo "ok, an healthchecks.io gemeldet."
}

cmd_status() {
  local domain
  domain="$(value_of DOMAIN "$CONF")"
  [ -n "$domain" ] || die "$CONF fehlt; zuerst: $0 einrichten"
  echo "Adresse:        $SCHEME://$domain/gesund"
  echo "erreichbar:     $( [ -n "$(value_of HC_ERREICHBAR "$CONF")" ] && echo eingetragen || echo aus)"
  echo "Update-Dienst:  $( [ -n "$(value_of HC_UPDATE "$CONF")" ] && echo eingetragen || echo aus)"
  echo "Antwort jetzt:  $(ask_app "$domain" || true)"
}

[ "$(id -u)" -eq 0 ] || die "bitte als root aufrufen (sudo)"
case "${1:-}" in
  einrichten) shift; cmd_einrichten "$@" ;;
  pruefen) cmd_pruefen ;;
  status) cmd_status ;;
  *) usage; exit 2 ;;
esac
