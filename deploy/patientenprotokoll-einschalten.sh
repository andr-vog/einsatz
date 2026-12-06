#!/usr/bin/env bash
# Schaltet das Patientenprotokoll (Spezifikation 20) auf dem Server ein, als
# root, nachdem der Datenschutzbeauftragte zugestimmt hat:
#
#   sudo bash /opt/einsatz/deploy/patientenprotokoll-einschalten.sh
#
# Prüft vorher, was die App nicht selbst prüfen kann:
#   - TLS mit geprüftem Zertifikat (sslmode=verify-full) in allen drei
#     Datenbank-URLs der .env und die CA-Datei in DATABASE_CA_DIR,
#   - die externe Sicherung der Schlüssel (deploy/extern-sichern.sh) ist
#     eingerichtet und lief in den letzten zwei Stunden durch, und ein
#     Rücksicherungstest ist bestanden.
# Dann nimmt es das # vor PATIENT_DATABASE_URL weg und startet die App neu.
# Beim Start prüft die App selbst, dass ihre Rollen getrennt sind und das
# Schlüssel-Volume beschreibbar ist; startet sie nicht, stellt das Script die
# alte .env wieder her und startet die App ohne Patientenprotokoll.
#
# Folge für alle: Mit Patientenprotokoll ist der zweite Faktor für jede Rolle
# Pflicht. Wer noch keinen hat, richtet ihn bei der nächsten Anmeldung ein.
# Darum nicht während eines laufenden Einsatzes einschalten.
#
# Optionen:
#   --ja   nicht nach der Zustimmung des Datenschutzbeauftragten fragen
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$APP_DIR/.env"
STATE_DIR="${EINSATZ_STATE_DIR:-/var/lib/einsatz}"
MAX_AGE_MIN=120
ASK=1

say() { printf '\n==> %s\n' "$*"; }
die() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --ja) ASK=0; shift ;;
    -h | --help) sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) die "unbekannte Option $1" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "bitte als root aufrufen (sudo)"
[ -f "$ENV_FILE" ] || die "$ENV_FILE fehlt (deploy/server-einrichten.sh legt sie an)"

value() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1; }

say "Datenbank-URLs und TLS"
if grep -qE '^PATIENT_DATABASE_URL=.+' "$ENV_FILE"; then
  echo "PATIENT_DATABASE_URL ist schon gesetzt; das Patientenprotokoll ist an."
  exit 0
fi
grep -qE '^#PATIENT_DATABASE_URL=.+' "$ENV_FILE" ||
  die "keine Zeile #PATIENT_DATABASE_URL=… in $ENV_FILE; Vorlage in deploy/server-einrichten.sh"
patient_url="$(sed -n 's/^#PATIENT_DATABASE_URL=//p' "$ENV_FILE" | tail -n 1)"
for name in DATABASE_URL MIGRATION_DATABASE_URL; do
  url="$(value "$name")"
  [ -n "$url" ] || die "$name fehlt in $ENV_FILE"
  [[ "$url" == *sslmode=verify-full* ]] || die "$name ohne sslmode=verify-full"
done
[[ "$patient_url" == *sslmode=verify-full* ]] || die "PATIENT_DATABASE_URL ohne sslmode=verify-full"
ca_dir="$(value DATABASE_CA_DIR)"
ca_dir="${ca_dir:-$APP_DIR/db-ca}"
[[ "$ca_dir" == /* ]] || ca_dir="$APP_DIR/$ca_dir"
[ -s "$ca_dir/ca.crt" ] || die "$ca_dir/ca.crt fehlt (CA der Datenbank, siehe /opt/infra/pg-tls)"
echo "In Ordnung: drei URLs mit verify-full, CA in $ca_dir."

say "Externe Sicherung der Schlüssel"
ok="$STATE_DIR/extern-sichern.ok"
[ -f "$ok" ] || die "keine externe Sicherung. Zuerst: bash $APP_DIR/deploy/extern-sichern.sh einrichten --storagebox u…"
[ -n "$(find "$ok" -mmin -"$MAX_AGE_MIN")" ] ||
  die "letzte externe Sicherung $(cat "$ok"), älter als zwei Stunden. Log: /var/log/einsatz-extern-sichern.log; von Hand: bash $APP_DIR/deploy/extern-sichern.sh sichern"
[ -f /etc/cron.d/einsatz-extern-sichern ] || die "/etc/cron.d/einsatz-extern-sichern fehlt; extern-sichern.sh einrichten erneut aufrufen"
[ -f "$STATE_DIR/extern-pruefung.ok" ] ||
  die "noch kein Rücksicherungstest. Zuerst: bash $APP_DIR/deploy/extern-sichern.sh pruefen"
echo "In Ordnung: letzte Sicherung $(cat "$ok"), Rücksicherungstest $(cat "$STATE_DIR/extern-pruefung.ok")."

if [ "$ASK" -eq 1 ]; then
  echo
  echo "Das Patientenprotokoll verarbeitet Gesundheitsdaten (Art. 9 DSGVO)."
  echo "Ab jetzt brauchen alle Konten einen zweiten Faktor."
  read -r -p "Hat der Datenschutzbeauftragte zugestimmt? (ja/nein) " answer
  [ "$answer" = "ja" ] || die "abgebrochen, nichts geändert"
fi

say "Einschalten"
backup="$ENV_FILE.vor-patientenprotokoll"
cp -p "$ENV_FILE" "$backup"
sed -i 's/^#PATIENT_DATABASE_URL=/PATIENT_DATABASE_URL=/' "$ENV_FILE"

cd "$APP_DIR"
compose() { docker compose -f compose.prod.yaml "$@"; }
if compose up -d --wait; then
  rm -f "$backup"
  say "Patientenprotokoll ist an"
  compose logs --no-log-prefix --since 5m app 2>&1 | grep -iE 'warn|patient' | tail -n 5 || true
  # Gleich sichern: so liegt auch der erste Stand des Volumes extern.
  bash "$APP_DIR/deploy/extern-sichern.sh" sichern >> /var/log/einsatz-extern-sichern.log 2>&1 ||
    echo "Achtung: externe Sicherung gescheitert, siehe /var/log/einsatz-extern-sichern.log"
  cat <<EOF

Nächste Schritte:
  1. Im Admin unter Patientenprotokoll Vorlagen und Erklärungstexte durchsehen.
  2. Allen Nutzern sagen: Bei der nächsten Anmeldung ist ein zweiter Faktor
     einzurichten (Authenticator-App oder Passkey).
  3. Einmal im Monat: bash $APP_DIR/deploy/extern-sichern.sh pruefen
EOF
else
  echo
  echo "Die App ist mit Patientenprotokoll nicht gestartet. Der Grund:"
  compose logs --no-log-prefix --tail 20 migrate app 2>&1 | tail -n 20 || true
  say "Zurück zur alten .env, App ohne Patientenprotokoll starten"
  mv "$backup" "$ENV_FILE"
  compose up -d --wait || echo "Achtung: auch ohne Patientenprotokoll nicht gestartet; docker compose -f compose.prod.yaml logs"
  exit 1
fi
