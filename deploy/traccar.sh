#!/usr/bin/env bash
# Traccar auf dem Server der App, als root auf einem Server, den
# deploy/server-einrichten.sh eingerichtet hat. Traccar läuft in /opt/traccar
# mit eigener Datenbank und eigenem Netz. Caddy stellt unter einer eigenen
# Subdomain die Weboberfläche bereit und nimmt dort auch die Positionen der
# Traccar-Client-App (Protokoll OsmAnd) per HTTPS an. Andere Tracker senden
# direkt an ihren Port (siehe "protokolle").
#
# Aufrufe:
#   einrichten --domain traccar.example.org [--protokolle LISTE]
#              [--datenbank-image IMAGE]
#        Einmal: /opt/traccar anlegen, Caddy um Traccar erweitern, starten,
#        bei leerer Datenbank einen Admin anlegen, Benutzer der App anlegen
#        und ihm alle Geräte geben (app-rechte), Registrierung aus. LISTE
#        sind Protokolle, deren Port offen sein soll (etwa teltonika,gt06),
#        siehe "protokolle". IMAGE ersetzt postgres:18,
#        etwa timescale/timescaledb:2.26.1-pg17 für den Umzug eines Traccar mit
#        Timescale; nur vor dem ersten Start. Erneut aufrufen ist harmlos.
#        Das Script selbst spricht Traccar mit dem Token des Dienstkontos an
#        (web.serviceAccountToken, TRACCAR_SERVICE_TOKEN in .env), nicht mit
#        einem Benutzer: Zwei-Faktor-Anmeldung der Admins stört es nicht.
#   protokolle [LISTE]
#        Ohne LISTE: welche Protokolle lauschen, auf welchen Ports. Mit LISTE:
#        genau diese öffnen (Komma-getrennt, "-" für keines), alle anderen
#        schließen. Docker veröffentlicht nur diese Ports (ufw gilt für
#        Docker-Ports nicht); in der Hetzner-Firewall dieselben freigeben.
#        osmand (Traccar-Client-App) lauscht immer, für Caddy; mit osmand in
#        der LISTE ist Port 5055 zusätzlich direkt offen (ohne HTTPS).
#   uebernehmen --von URL [--benutzer NAME] | --dateien VERZEICHNIS
#        Gruppen und Geräte von einem anderen Traccar übernehmen (über dessen
#        API, ohne den Verlauf der Positionen). Vorhandene Geräte (gleiche
#        Kennung) bleiben. Zeigt danach, welche Protokolle die Geräte dort
#        benutzt haben. --dateien: groups.json, devices.json und (optional)
#        positions.json, vorher auf dem alten Server mit curl geholt.
#   holen --repo restic-hom-one [--storagebox u123456 [--host NAME]]
#        Umzug mit allem: den neuesten Stand eines anderen Traccar aus dessen
#        restic-Repository auf der Storage Box holen (fragt dessen Passwort);
#        liegt es auf einer anderen, --storagebox mit deren Benutzer. Übernimmt override/ (Branding) und die Einstellungen aus
#        dessen compose.yaml und .env nach traccar.env und db.env und legt den
#        Dump bereit; dann "zurueckspielen" und "einrichten".
#   app-rechte
#        Dem Benutzer der App alle Gruppen und Geräte zuordnen (nach neuen
#        Geräten aufrufen, oder die Geräte einer zugeordneten Gruppe geben).
#   sichern
#        Datenbank nach /var/lib/einsatz/traccar/traccar.dump (pg_dump);
#        ruft deploy/extern-sichern.sh sichern stündlich mit auf.
#   zurueckspielen DATEI --ja
#        Einen pg_dump (-Fc) zurückspielen: aus der Sicherung oder von einem
#        anderen Traccar mit Postgres (samt Verlauf). Ersetzt alles.
#   datenbank-umziehen [--image IMAGE]
#        Bei Postgres-Images bis 17 (etwa Timescale) lagen die Daten in einem
#        namenlosen Volume, das "docker compose down" vom Container trennt:
#        Danach startet Traccar mit leerer Datenbank. Sichert, kopiert die
#        Daten ins Volume traccar_pgdata und prüft sie; bei einem Fehler läuft
#        der alte Stand weiter. IMAGE wechselt dabei auf eine neuere Version
#        mit derselben Postgres-Hauptversion (Sicherheitsupdates).
#   status
set -euo pipefail
shopt -s inherit_errexit

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TRACCAR_DIR="${TRACCAR_DIR:-/opt/traccar}"
INFRA_DIR="${INFRA_DIR:-/opt/infra}"
DUMP_DIR="${TRACCAR_SICHERUNG_DIR:-/var/lib/einsatz/traccar}"
SECRETS_FILE="${SECRETS_FILE:-/root/traccar-geheimnisse.txt}"
APP_USER="einsatz-app"
SELF="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"

say() { printf '\n==> %s\n' "$*"; }
die() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }
usage() { sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; }

[ "$(id -u)" -eq 0 ] || die "bitte als root aufrufen (sudo)"

compose() { (cd "$TRACCAR_DIR" && docker compose "$@"); }
secret() { openssl rand -hex "${1:-24}"; }

require_jq() {
  command -v jq >/dev/null || DEBIAN_FRONTEND=noninteractive apt-get install -y -q jq >/dev/null
}

# Wert aus einer KEY=WERT-Datei setzen (ersetzen oder anhängen).
set_var() {
  local file="$1" key="$2" value="$3"
  if grep -q "^$key=" "$file" 2>/dev/null; then
    sed -i "s#^$key=.*#$key=$value#" "$file"
  else
    echo "$key=$value" >> "$file"
  fi
}

# ------------------------------------------------- Speicherort der Daten ---

env_value() { sed -n "s#^$2=##p" "$1" 2>/dev/null | tail -n1; }

# image_env IMAGE NAME: Umgebungsvariable, die das Image selbst setzt.
image_env() {
  docker image inspect "$1" >/dev/null 2>&1 || docker pull -q "$1" >/dev/null
  docker image inspect "$1" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n "s#^$2=##p"
}

# Images bis Postgres 17 erklären /var/lib/postgresql/data selbst zum Volume.
# Das verdeckt traccar_pgdata (eingehängt eine Ebene höher), und die Daten
# landen namenlos daneben. PGDATA in db.env legt sie hinein, im selben Schema
# wie Postgres 18. Nur für eine leere Datenbank oder nach dem Kopieren.
set_pgdata() {
  local image="$1" major
  [ "$(image_env "$image" PGDATA)" = /var/lib/postgresql/data ] || return 0
  major="$(image_env "$image" PG_MAJOR)"
  [[ "$major" =~ ^[0-9]+$ ]] || die "Postgres-Version von $image unbekannt"
  set_var "$TRACCAR_DIR/db.env" PGDATA "/var/lib/postgresql/$major/docker"
}

# Verzeichnis, in dem die laufende Datenbank ihre Daten hat.
running_pgdata() { compose exec -T db sh -c 'echo "$PGDATA"'; }

# ------------------------------------------------------------------- API ---

load_conf() {
  TRACCAR_SERVICE_TOKEN="$(sed -n 's#^TRACCAR_SERVICE_TOKEN=##p' "$TRACCAR_DIR/.env" 2>/dev/null)"
  [ -n "$TRACCAR_SERVICE_TOKEN" ] || die "TRACCAR_SERVICE_TOKEN fehlt in $TRACCAR_DIR/.env: $SELF einrichten aufrufen"
}

traccar_ip() {
  local ip
  ip="$(docker inspect -f '{{with index .NetworkSettings.Networks "traccar_network"}}{{.IPAddress}}{{end}}' traccar-traccar-1 2>/dev/null || true)"
  [[ "$ip" =~ ^[0-9.]+$ ]] || die "Traccar läuft nicht (cd $TRACCAR_DIR && docker compose up -d)"
  echo "$ip"
}

# api METHODE PFAD [JSON]: als Admin, Ausgabe JSON; scheitert bei HTTP-Fehler.
api() {
  local method="$1" path="$2" data="${3:-}"
  local args=(-fsS -m 30 -X "$method" -H "Authorization: Bearer $TRACCAR_SERVICE_TOKEN"
    -H 'Accept: application/json')
  [ -z "$data" ] || args+=(-H 'Content-Type: application/json' --data-binary "$data")
  local ip
  ip="$(traccar_ip)"
  curl "${args[@]}" "http://$ip:8082/api$path"
}

wait_for_traccar() {
  local i ip
  ip="$(traccar_ip)"
  for i in $(seq 1 60); do
    curl -fsS -m 5 -o /dev/null "http://$ip:8082/api/server" 2>/dev/null && return 0
    sleep 2
  done
  die "Traccar antwortet nicht (cd $TRACCAR_DIR && docker compose logs traccar)"
}

# ------------------------------------------------------------ einrichten ---

cmd_einrichten() {
  local domain="" protocols="" db_image=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --domain) domain="${2:?}"; shift 2 ;;
      --protokolle) protocols="${2:?}"; shift 2 ;;
      --datenbank-image) db_image="${2:?}"; shift 2 ;;
      *) die "unbekannte Option $1" ;;
    esac
  done
  command -v docker >/dev/null || die "Docker fehlt: zuerst deploy/server-einrichten.sh"
  [ -f "$INFRA_DIR/compose.yaml" ] || die "$INFRA_DIR fehlt: zuerst deploy/server-einrichten.sh"
  require_jq
  install -d -m 755 "$TRACCAR_DIR"
  local env="$TRACCAR_DIR/.env"

  if [ -f "$env" ]; then
    domain="${domain:-$(sed -n 's#^TRACCAR_DOMAIN=##p' "$env")}"
  fi
  [ -n "$domain" ] || die "--domain fehlt (eigene Subdomain, etwa traccar.example.org)"
  [[ "$domain" =~ ^[a-z0-9.-]+$ ]] || die "--domain: nur Kleinbuchstaben, Ziffern, Punkt und -"
  [ -z "$protocols" ] || check_protocol_list "$protocols"

  say "Traccar in $TRACCAR_DIR"
  # compose.yaml gehört dem Repository und wird ersetzt; Eigenes gehört in
  # .env (Version) oder bleibt in der Datenbank (Protokolle, Geräte).
  install -m 644 "$APP_DIR/deploy/traccar/compose.yaml" "$TRACCAR_DIR/compose.yaml"
  install -d -m 755 "$TRACCAR_DIR/override"
  if [ ! -f "$env" ]; then
    umask 077
    cat > "$env" <<EOF
# Erzeugt von deploy/traccar.sh einrichten
TRACCAR_DOMAIN=$domain
TRACCAR_DB_PASSWORD=$(secret)
TRACCAR_DB_IMAGE=${db_image:-postgres:18}
# Neue Version: Nummer ändern, dann docker compose up -d (Traccar migriert
# seine Datenbank beim Start selbst; vorher deploy/traccar.sh sichern).
TRACCAR_VERSION=6.18.1
# Nur für den ersten Start; danach deploy/traccar.sh protokolle.
TRACCAR_PROTOKOLLE=osmand${protocols:+,$protocols}
EOF
    umask 022
  fi
  set_var "$env" TRACCAR_DOMAIN "$domain"
  if [ -n "$db_image" ] && ! grep -qx "TRACCAR_DB_IMAGE=$db_image" "$env"; then
    docker volume inspect traccar_pgdata >/dev/null 2>&1 &&
      die "Die Datenbank gibt es schon mit anderem Image. Ist sie leer oder verzichtbar: cd $TRACCAR_DIR && docker compose down -v, dann erneut"
    set_var "$env" TRACCAR_DB_IMAGE "$db_image"
  fi
  grep -q '^TRACCAR_SERVICE_TOKEN=.' "$env" || set_var "$env" TRACCAR_SERVICE_TOKEN "$(secret 32)"
  # Die Ports schreibt "protokolle"; bis dahin nur die Weboberfläche.
  [ -f "$TRACCAR_DIR/compose.override.yaml" ] || write_override ""

  docker volume inspect traccar_pgdata >/dev/null 2>&1 ||
    set_pgdata "$(env_value "$env" TRACCAR_DB_IMAGE)"

  docker network inspect traccar_network >/dev/null 2>&1 || docker network create traccar_network >/dev/null

  setup_caddy "$domain"

  say "Traccar starten"
  compose up -d --wait
  (cd "$INFRA_DIR" && docker compose up -d --wait caddy &&
    docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile)
  wait_for_traccar

  load_conf
  setup_admin
  say "Registrierung aus"
  api GET /server | jq -c '.registration = false' | api PUT /server "$(cat)" >/dev/null
  setup_app_user
  cmd_app_rechte

  if [ -n "$protocols" ]; then
    cmd_protokolle "$protocols"
  else
    # Die Liste aus .env, nicht aus der Datenbank: Nach einem Umzug sind
    # dort oft alle Protokolle an.
    local open
    open="$(sed -n 's#^TRACCAR_PROTOKOLLE=##p' "$TRACCAR_DIR/.env" | sed 's#^osmand,\{0,1\}##')"
    cmd_protokolle "${open:--}"
  fi

  [ "$(running_pgdata)" != /var/lib/postgresql/data ] ||
    say "Achtung: Die Datenbank liegt in einem namenlosen Volume. Kein \"docker compose down\"; zuerst: $SELF datenbank-umziehen"

  say "Fertig"
  cat <<EOF
Geheimnisse aus $SECRETS_FILE in den Passwort-Manager, dann die Datei löschen.
DNS: $domain als A- (und AAAA-)Eintrag auf diesen Server, wie die App.
Weboberfläche: https://$domain (sobald der DNS-Eintrag auf diesen Server zeigt)
Umzug von einem anderen Traccar: $SELF holen (mit Verlauf) oder uebernehmen (nur Geräte).
EOF
}

check_protocol_list() {
  [ "$1" = "-" ] || [[ "$1" =~ ^[a-z0-9]+(,[a-z0-9]+)*$ ]] ||
    die "Protokolle: Namen oder Ports, klein und Komma-getrennt, etwa teltonika,gt06 oder 5027,5023 (\"-\" für keines)"
}

# Caddy: Site für die Subdomain und den Weg der App zu Traccar. Ältere
# Fassungen von compose.yaml und Caddyfile in /opt/infra kennen beides noch
# nicht; sie werden gesichert und durch die aus dem Repository ersetzt.
setup_caddy() {
  local domain="$1" stamp file
  stamp="$(date +%Y%m%d-%H%M%S)"
  say "Caddy um Traccar erweitern"
  for file in compose.yaml Caddyfile; do
    local marker='traccar_network'
    [ "$file" = Caddyfile ] && marker='import sites/'
    if ! grep -q "$marker" "$INFRA_DIR/$file"; then
      echo "$INFRA_DIR/$file kennt Traccar noch nicht; ersetzt, die alte liegt in $file.vorher-$stamp:"
      diff -u "$INFRA_DIR/$file" "$APP_DIR/deploy/infra/$file" || true
      cp -p "$INFRA_DIR/$file" "$INFRA_DIR/$file.vorher-$stamp"
      install -m 644 "$APP_DIR/deploy/infra/$file" "$INFRA_DIR/$file"
    fi
  done
  install -d -m 755 "$INFRA_DIR/sites"
  cat > "$INFRA_DIR/sites/traccar.caddy" <<EOF
# Erzeugt von deploy/traccar.sh einrichten.
$domain {
	header >Strict-Transport-Security "max-age=31536000; includeSubDomains"
	header -Server
	header -Via
	@trace method TRACE TRACK
	respond @trace 405

	# Positionen der Traccar-Client-App (Protokoll OsmAnd): an / mit der
	# Gerätekennung in der Query oder als POST. Die Weboberfläche fragt / nur
	# per GET ohne Kennung, ihre API liegt unter /api/.
	@osmand {
		path /
		expression \`{query.id} != "" || {query.deviceid} != "" || {method} == "POST"\`
	}
	reverse_proxy @osmand traccar:5055

	# Weboberfläche und API (mit WebSocket).
	reverse_proxy traccar:8082
}

# Der Weg der App zu Traccar: TRACCAR_URL=http://traccar-intern:8082. Der Port
# ist nicht veröffentlicht; erreichbar nur in den Docker-Netzen von Caddy
# (App und Traccar), unverschlüsselt nur innerhalb des Servers.
http://traccar-intern:8082 {
	reverse_proxy traccar:8082
}
EOF
}

# Nur bei leerer Datenbank: ein Admin für die Weboberfläche. Nach einem
# Umzug gibt es die Admins schon.
setup_admin() {
  [ "$(api GET /users | jq 'map(select(.administrator)) | length')" -eq 0 ] || return 0
  say "Admin anlegen"
  local password
  password="$(secret 16)"
  jq -nc --arg p "$password" '{name: "admin", email: "admin", password: $p, administrator: true}' |
    api POST /users "$(cat)" >/dev/null
  umask 077
  {
    echo "Traccar auf diesem Server, erzeugt $(date '+%Y-%m-%d %H:%M')"
    echo "In den Passwort-Manager übernehmen, dann diese Datei löschen."
    echo
    echo "Weboberfläche: https://$(sed -n 's#^TRACCAR_DOMAIN=##p' "$TRACCAR_DIR/.env")"
    echo "  Admin: admin / $password"
    echo "  Bitte gleich unter Konto → Einstellungen die Zwei-Faktor-Anmeldung einschalten."
  } >> "$SECRETS_FILE"
  umask 022
}

setup_app_user() {
  if api GET /users | jq -e --arg u "$APP_USER" 'any(.[]; .email == $u)' >/dev/null; then
    return 0
  fi
  say "Benutzer $APP_USER für die App (nur lesend)"
  local password
  password="$(secret 16)"
  jq -nc --arg u "$APP_USER" --arg p "$password" \
    '{name: "Einsatz (App)", email: $u, password: $p, readonly: true, deviceReadonly: true,
      limitCommands: true, disableReports: true}' | api POST /users "$(cat)" >/dev/null
  umask 077
  {
    echo
    echo "Für die App, im Admin unter Einstellungen → Schlüssel für externe Dienste:"
    echo "  TRACCAR_URL=http://traccar-intern:8082"
    echo "  TRACCAR_USER=$APP_USER"
    echo "  TRACCAR_PASSWORD=$password"
  } >> "$SECRETS_FILE"
  umask 022
  # Ein http:// zu Traccar nimmt die App nur mit dieser Variablen an; der Weg
  # verlässt den Server nicht (App → Caddy → Traccar im Docker-Netz).
  if [ -f "$APP_DIR/.env" ] && ! grep -q '^TRACCAR_ALLOW_HTTP=true' "$APP_DIR/.env"; then
    set_var "$APP_DIR/.env" TRACCAR_ALLOW_HTTP true
    echo "TRACCAR_ALLOW_HTTP=true in $APP_DIR/.env gesetzt; wirkt nach:"
    echo "  cd $APP_DIR && docker compose -f compose.prod.yaml up -d --wait"
  fi
}

# ------------------------------------------------------------ protokolle ---

# compose.override.yaml: veröffentlicht die Ports der offenen Protokolle.
# $1: Ports, durch Leerzeichen oder Zeilen getrennt.
write_override() {
  local ports="$1" port
  {
    echo "# Erzeugt von deploy/traccar.sh; nicht von Hand ändern, sondern:"
    echo "#   deploy/traccar.sh protokolle LISTE"
    echo "# Docker veröffentlicht diese Ports an ufw vorbei; die Hetzner-Firewall"
    echo "# muss die Tracker-Ports (TCP) eingehend erlauben."
    echo "services:"
    echo "  traccar:"
    if [ -z "$ports" ]; then
      echo "    ports: []"
    else
      echo "    ports:"
    fi
    for port in $ports; do
      echo "      - \"$port:$port/tcp\""
    done
  } > "$TRACCAR_DIR/compose.override.yaml"
}

cmd_protokolle() {
  load_conf
  require_jq
  local all
  all="$(api GET /protocols)"
  if [ $# -eq 0 ]; then
    echo "Offen (Protokoll, Port, Transport):"
    jq -r '.[] | select(.transport != "DISABLED") | "  \(.protocol)\t\(.port)\t\(.transport)"' <<< "$all"
    echo "Veröffentlicht (compose.override.yaml):"
    grep -oE '"[0-9.:]+/(tcp|udp)"' "$TRACCAR_DIR/compose.override.yaml" 2>/dev/null | tr -d '"' | sed 's/^/  /' || true
    return
  fi
  local list="$1" name entry
  check_protocol_list "$list"
  [ "$list" = "-" ] && list=""
  # Statt eines Namens geht auch der Port (5027 = teltonika).
  list="$(for entry in ${list//,/ }; do
    if [[ "$entry" =~ ^[0-9]+$ ]]; then
      jq -r --argjson p "$entry" 'first(.[] | select(.port == $p) | .protocol) // empty' <<< "$all" | grep . ||
        die "kein Protokoll auf Port $entry"
    else
      echo "$entry"
    fi
  done | paste -sd, -)"
  for name in ${list//,/ }; do
    jq -e --arg n "$name" 'any(.[]; .protocol == $n)' <<< "$all" >/dev/null ||
      die "Protokoll $name kennt Traccar nicht ($SELF protokolle zeigt die offenen; alle: curl …/api/protocols)"
  done

  say "Protokolle: osmand (über Caddy)${list:+, $list}"
  local wanted ports
  wanted="$(jq -nc --arg l "osmand,$list" '$l | split(",") | map(select(. != ""))')"
  jq -c --argjson w "$wanted" '.[] | select(((.transport != "DISABLED") != (.protocol as $p | $w | index($p) != null)))' <<< "$all" |
    while read -r setting; do
      jq -c --argjson w "$wanted" '.transport = (if (.protocol as $p | $w | index($p) != null) then "ALL" else "DISABLED" end)' <<< "$setting" |
        api PUT "/protocols/$(jq -r .id <<< "$setting")" "$(cat)" >/dev/null
    done
  ports="$(jq -r --arg l "$list" '($l | split(",")) as $w | .[] | select(.protocol as $p | $w | index($p) != null) | .port' <<< "$all" | sort -un)"
  write_override "$ports"
  set_var "$TRACCAR_DIR/.env" TRACCAR_PROTOKOLLE "osmand${list:+,$list}"
  compose up -d --wait
  if [ -n "$ports" ]; then echo "Offene Tracker-Ports: ${ports//$'\n'/, } (TCP)"; else echo "Keine Tracker-Ports offen (osmand läuft über Caddy, 443)."; fi
  [ -z "$ports" ] || echo "In der Hetzner-Firewall dieselben Ports eingehend erlauben (TCP)."
}

# ----------------------------------------------------------- uebernehmen ---

cmd_uebernehmen() {
  load_conf
  require_jq
  local from="" user="admin" dir=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --von) from="${2:?}"; shift 2 ;;
      --benutzer) user="${2:?}"; shift 2 ;;
      --dateien) dir="${2:?}"; shift 2 ;;
      *) die "unbekannte Option $1" ;;
    esac
  done
  # Global, damit der trap es am Ende noch kennt.
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  if [ -n "$from" ]; then
    [[ "$from" =~ ^https?://[^/?#@[:space:]]+/?$ ]] || die "--von: nur Schema und Host, etwa https://traccar.alt.example.org"
    local password="${TRACCAR_ALT_PASSWORT:-}"
    if [ -z "$password" ]; then
      read -rsp "Passwort von $user auf $from: " password
      echo
    fi
    local what
    for what in groups devices positions; do
      curl -fsS -m 60 -u "$user:$password" -H 'Accept: application/json' "${from%/}/api/$what" > "$work/$what.json" ||
        die "$from/api/$what nicht lesbar (Adresse, Benutzer, Passwort?)"
    done
    dir="$work"
  fi
  [ -n "$dir" ] || die "--von URL oder --dateien VERZEICHNIS angeben"
  [ -f "$dir/groups.json" ] && [ -f "$dir/devices.json" ] || die "$dir: groups.json und devices.json fehlen"

  say "Gruppen"
  # Alte Gruppen-ID → neue, Eltern vor Kindern; gleichnamige gibt es schon.
  local map='{}' pending progress group old parent name new
  pending="$(jq -c '.' "$dir/groups.json")"
  while [ "$(jq length <<< "$pending")" -gt 0 ]; do
    progress=0
    local rest='[]'
    while read -r group; do
      old="$(jq -r .id <<< "$group")"
      parent="$(jq -r '.groupId // 0' <<< "$group")"
      if [ "$parent" != 0 ] && ! jq -e --arg p "$parent" 'has($p)' <<< "$map" >/dev/null; then
        rest="$(jq -c --argjson g "$group" '. + [$g]' <<< "$rest")"
        continue
      fi
      name="$(jq -r .name <<< "$group")"
      new="$(api GET "/groups?all=true" | jq -r --arg n "$name" 'first(.[] | select(.name == $n) | .id) // empty')"
      if [ -z "$new" ]; then
        new="$(jq -c --argjson m "$map" '{name, attributes, groupId: (if (.groupId // 0) == 0 then 0 else $m[(.groupId | tostring)] end)}' <<< "$group" |
          api POST /groups "$(cat)" | jq -r .id)"
        echo "  neu: $name"
      else
        echo "  gibt es schon: $name"
      fi
      map="$(jq -c --arg o "$old" --argjson n "$new" '.[$o] = $n' <<< "$map")"
      progress=1
    done < <(jq -c '.[]' <<< "$pending")
    pending="$rest"
    [ "$progress" -eq 1 ] || die "Gruppen mit unbekannter Elterngruppe: $(jq -r 'map(.name) | join(", ")' <<< "$pending")"
  done

  say "Geräte"
  local existing device unique count=0
  existing="$(api GET "/devices?all=true" | jq -c 'map(.uniqueId)')"
  while read -r device; do
    unique="$(jq -r .uniqueId <<< "$device")"
    if jq -e --arg u "$unique" 'index($u) != null' <<< "$existing" >/dev/null; then
      echo "  gibt es schon: $(jq -r .name <<< "$device")"
      continue
    fi
    jq -c --argjson m "$map" '{name, uniqueId, phone, model, contact, category, disabled, attributes,
        groupId: (if (.groupId // 0) == 0 then 0 else $m[(.groupId | tostring)] end)}' <<< "$device" |
      api POST /devices "$(cat)" >/dev/null
    echo "  neu: $(jq -r .name <<< "$device")"
    count=$((count + 1))
  done < <(jq -c '.[]' "$dir/devices.json")
  echo "$count Geräte übernommen."

  cmd_app_rechte

  if [ -f "$dir/positions.json" ]; then
    say "Protokolle der Geräte auf dem alten Server (letzte Position)"
    local ports
    ports="$(api GET /protocols)"
    jq -r '.[].protocol' "$dir/positions.json" | sort | uniq -c | while read -r n proto; do
      echo "  $proto: $n Geräte, Port $(jq -r --arg p "$proto" 'first(.[] | select(.protocol == $p) | .port) // "?"' <<< "$ports")"
    done
    echo "Öffnen (osmand läuft schon über Caddy): $SELF protokolle LISTE"
  fi
}

# Abfrage an die Datenbank von Traccar, Ergebnis ohne Kopf, je Zeile ein Wert.
sql() { compose exec -T db psql -qtA -v ON_ERROR_STOP=1 -U traccar -d traccar -c "$1"; }

cmd_app_rechte() {
  load_conf
  require_jq
  local app_id
  app_id="$(api GET /users | jq -r --arg u "$APP_USER" 'first(.[] | select(.email == $u) | .id) // empty')"
  [ -n "$app_id" ] || die "Benutzer $APP_USER fehlt ($SELF einrichten)"
  say "Rechte für $APP_USER"
  # Was der Benutzer schon sieht, steht nur in der Datenbank: Die API filtert
  # für das Dienstkonto nicht nach userId.
  local linked id kind
  for kind in group device; do
    linked="$(sql "SELECT ${kind}id FROM tc_user_${kind} WHERE userid = $app_id" | jq -sc '.')"
    for id in $(api GET "/${kind}s?all=true" | jq -r --argjson l "$linked" '.[] | select(.id as $i | $l | index($i) | not) | .id'); do
      api POST /permissions "$(jq -nc --argjson u "$app_id" --argjson i "$id" --arg k "${kind}Id" '{userId: $u, ($k): $i}')" >/dev/null
    done
  done
  echo "  Direkt zugeordnet: $(sql "SELECT count(*) FROM tc_user_device WHERE userid = $app_id") Geräte, $(sql "SELECT count(*) FROM tc_user_group WHERE userid = $app_id") Gruppen."
}

# ------------------------------------------------------------------ holen ---

# Lesezugang zu einer anderen Storage Box mit einem eigenen Schlüssel nur für
# diesen Umzug (wird nach "holen" gelöscht). Ist er dort noch nicht
# hinterlegt, sagt die Meldung, wie: vom anderen Server aus, der schon Zugang hat.
holen_ssh() {
  local box="$1" host="$2" dir="$3" key="$3/traccar-holen-id_ed25519"
  install -d -m 700 "$dir"
  [ -f "$key" ] || ssh-keygen -q -t ed25519 -N "" -C "traccar-holen@$(hostname)" -f "$key"
  ssh-keyscan -p 23 -t ed25519 "$host" 2>/dev/null > "$dir/traccar-holen-known_hosts"
  [ -s "$dir/traccar-holen-known_hosts" ] || die "$host:23 antwortet nicht"
  cat > "$dir/traccar-holen-ssh.conf" <<EOF
Host traccar-holen
  HostName $host
  User $box
  Port 23
  IdentityFile $key
  IdentitiesOnly yes
  UserKnownHostsFile $dir/traccar-holen-known_hosts
  StrictHostKeyChecking yes
EOF
  ssh -F "$dir/traccar-holen-ssh.conf" -o BatchMode=yes traccar-holen ls >/dev/null 2>&1 && return 0
  cat >&2 <<EOF
Dieser Server hat noch keinen Zugang zu $box. Auf dem Server, dem die Storage
Box gehört (dort heißt sie in /root/.ssh/config etwa "storagebox"), als root
diesen Schlüssel ergänzen (eine Zeile, install-ssh-key hängt ihn an):

echo '$(cat "$key.pub")' | sudo ssh storagebox install-ssh-key

Dann hier erneut aufrufen. Nach "holen" löscht dieser Server den Schlüssel.
EOF
  exit 1
}

# Den neuesten Stand eines anderen Traccar aus dessen restic-Repository auf
# der Storage Box holen (Sicherung wie auf hom-one: pg_dump traccar_*.dump und
# traccar-config_*.tgz mit compose.yaml, .env und override/). Übernimmt
# Branding und Einstellungen; die Datenbank spielt danach "zurueckspielen" ein.
cmd_holen() {
  local repo="" box="" host="" box_conf="${EINSATZ_CONF_DIR:-/etc/einsatz}"
  while [ $# -gt 0 ]; do
    case "$1" in
      --repo) repo="${2:?}"; shift 2 ;;
      --storagebox) box="${2:?}"; shift 2 ;;
      --host) host="${2:?}"; shift 2 ;;
      *) die "unbekannte Option $1" ;;
    esac
  done
  [[ "$repo" =~ ^[A-Za-z0-9._/-]+$ ]] || die "--repo: Verzeichnis des Repositories auf der Storage Box, etwa restic-hom-one"
  [ -f "$TRACCAR_DIR/.env" ] || die "zuerst $SELF einrichten --domain …"
  local ssh_conf="$box_conf/storagebox-ssh.conf" ssh_host="einsatz-storagebox"
  if [ -n "$box" ]; then
    [[ "$box" =~ ^u[0-9]+(-sub[0-9]+)?$ ]] || die "--storagebox: Benutzer der anderen Storage Box, etwa u123456"
    host="${host:-${box%%-sub*}.your-storagebox.de}"
    [[ "$host" =~ ^[a-z0-9.-]+$ ]] || die "--host: kein gültiger Name"
    holen_ssh "$box" "$host" "$box_conf"
    ssh_conf="$box_conf/traccar-holen-ssh.conf"
    ssh_host="traccar-holen"
  elif [ -z "${HOLEN_LOKAL:-}" ]; then
    [ -f "$ssh_conf" ] || die "Storage Box nicht eingerichtet (deploy/extern-sichern.sh einrichten) oder --storagebox angeben"
  fi
  command -v restic >/dev/null || die "restic fehlt"
  require_jq
  local password
  if [ -z "${RESTIC_ALT_PASSWORT:-}" ]; then
    read -rsp "Passwort des Repositories $repo: " password
    echo
  else
    password="$RESTIC_ALT_PASSWORT"
  fi
  # Global, damit der trap es am Ende noch kennt.
  work="$(mktemp -d /var/tmp/traccar-holen.XXXXXX)"
  trap 'rm -rf "$work"' EXIT
  printf '%s\n' "$password" > "$work/pw"

  local opts=(--password-file "$work/pw" --no-lock)
  if [ -n "${HOLEN_LOKAL:-}" ]; then
    # Nur zum Testen: Repository in einem lokalen Verzeichnis.
    opts+=(-r "$HOLEN_LOKAL/$repo")
  else
    opts+=(-r "sftp:$ssh_host:$repo"
      -o "sftp.command=ssh -F $ssh_conf $ssh_host -s sftp")
  fi
  say "Neuesten Stand aus $repo holen"
  restic "${opts[@]}" snapshots --latest 1 ||
    die "Repository nicht lesbar: Liegt $repo dort (ssh -F $ssh_conf $ssh_host ls)? Passwort richtig?"
  restic "${opts[@]}" restore latest --target "$work/r" >/dev/null
  local dump config
  dump="$(find "$work/r" -name 'traccar_*.dump' | sort | tail -n 1)"
  config="$(find "$work/r" -name 'traccar-config_*.tgz' | sort | tail -n 1)"
  [ -n "$dump" ] && [ -n "$config" ] || die "keine traccar_*.dump und traccar-config_*.tgz im neuesten Snapshot"
  echo "Dump: $(basename "$dump"), Einstellungen: $(basename "$config")"
  install -d -m 700 "$work/c"
  tar xzf "$config" -C "$work/c"

  say "Branding (override/)"
  if [ -d "$work/c/override" ]; then
    rm -rf "$TRACCAR_DIR/override"
    cp -a "$work/c/override" "$TRACCAR_DIR/override"
    chown -R root:root "$TRACCAR_DIR/override"
    chmod -R u=rwX,go=rX "$TRACCAR_DIR/override"
    find "$TRACCAR_DIR/override" -type f | sed "s#^$TRACCAR_DIR/#  #"
  fi

  say "Einstellungen (traccar.env, db.env)"
  # Compose der Quelle auswerten (setzt die Geheimnisse aus ihrer .env ein);
  # was dieser Server selbst festlegt (Datenbank, Speicher, Konfig-Art), bleibt weg.
  local json
  json="$(cd "$work/c" && docker compose -f compose.yaml --env-file .env config --format json)"
  # Werte in einfachen Anführungszeichen: Compose setzt darin nichts ein
  # (ein $ in einem Passwort bleibt ein $).
  local q='if (.value | tostring | test("\u0027")) then "\(.key)=\(.value | tostring | gsub("\\$"; "$$"))" else "\(.key)=\u0027\(.value)\u0027" end'
  umask 077
  jq -r '.services[] | select(.image | test("traccar/traccar")) | .environment // {} | to_entries[]
      | select(.key | test("^(CONFIG_USE_ENVIRONMENT_VARIABLES|DATABASE_.*|JAVA_TOOL_OPTIONS|WEB_OVERRIDE|LOGGER_.*|PROTOCOLS_ENABLE|WEB_SERVICE_ACCOUNT_TOKEN|WEB_SHOW_STACK_TRACES)$") | not)
      | '"$q" <<< "$json" > "$TRACCAR_DIR/traccar.env"
  jq -r '.services[] | select(.image | test("timescale|postgres")) | .environment // {} | to_entries[]
      | select(.key | test("^POSTGRES_") | not) | '"$q" <<< "$json" > "$TRACCAR_DIR/db.env"
  umask 022
  sed 's#^\([A-Z_]*\(PASSWORD\|KEY\|SECRET\|TOKEN\)[A-Z_]*\)=.*#\1=…#' "$TRACCAR_DIR/traccar.env" "$TRACCAR_DIR/db.env" | sed 's/^/  /'
  local image ports
  image="$(jq -r '.services[] | select(.image | test("timescale|postgres")) | .image' <<< "$json" | head -n1)"
  ports="$(jq -r '[.services[] | select(.image | test("traccar/traccar")) | .ports[]? | .published | tostring] | unique | join(",")' <<< "$json")"
  echo "  Datenbank-Image der Quelle: $image"
  echo "  Tracker-Ports der Quelle: ${ports:-keine}"

  [ -z "$image" ] || set_var "$TRACCAR_DIR/.env" TRACCAR_DB_IMAGE "$image"
  install -d -m 700 "$DUMP_DIR"
  install -m 600 "$dump" "$DUMP_DIR/umzug.dump"
  if [ -n "$box" ]; then
    # Der Schlüssel für die andere Storage Box wird nicht mehr gebraucht; sein
    # öffentlicher Teil dort öffnet ohne ihn nichts mehr.
    rm -f "$box_conf/traccar-holen-id_ed25519" "$box_conf/traccar-holen-id_ed25519.pub" \
      "$box_conf/traccar-holen-ssh.conf" "$box_conf/traccar-holen-known_hosts"
    echo "Schlüssel für $box gelöscht."
  fi
  say "Bereit"
  cat <<EOF
Dump liegt in $DUMP_DIR/umzug.dump. Weiter:
  $SELF zurueckspielen $DUMP_DIR/umzug.dump --ja
  $SELF einrichten${ports:+ --protokolle $ports}
TRACCAR_DB_IMAGE in $TRACCAR_DIR/.env ist jetzt ${image:-unverändert}, wie bei der Quelle.
EOF
}

# --------------------------------------------------------------- sichern ---

cmd_sichern() {
  install -d -m 700 "$DUMP_DIR"
  # Erst fertig schreiben, dann umbenennen: Die externe Sicherung sieht nie
  # eine halbe Datei.
  # Timescale warnt bei jedem Dump vor zyklischen Fremdschlüsseln in seinem
  # Katalog; für einen vollen Dump ohne Belang, darum ausgefiltert.
  compose exec -T db pg_dump -U traccar -d traccar -Fc > "$DUMP_DIR/.traccar.dump.tmp" \
    2> >(grep -vE '^pg_dump: (warning: there are circular|detail: |hint: )' >&2)
  mv "$DUMP_DIR/.traccar.dump.tmp" "$DUMP_DIR/traccar.dump"
  echo "Traccar gesichert: $DUMP_DIR/traccar.dump ($(du -h "$DUMP_DIR/traccar.dump" | cut -f1))"
}

cmd_zurueckspielen() {
  local file="${1:-}"
  [ -f "$file" ] || die "Aufruf: $SELF zurueckspielen DATEI --ja"
  [ "${2:-}" = "--ja" ] || die "ersetzt die ganze Datenbank von Traccar; mit --ja bestätigen"
  say "Traccar anhalten, Datenbank neu anlegen"
  # Ganz neu, mit dem Image aus .env (TRACCAR_DB_IMAGE): so passt auch ein
  # Wechsel auf Timescale, und nichts Altes bleibt liegen.
  compose down -v
  set_pgdata "$(env_value "$TRACCAR_DIR/.env" TRACCAR_DB_IMAGE)"
  compose up -d --wait db
  # Den Dump einmal in den Container der Datenbank, dort zurückspielen.
  compose exec -T db sh -c 'cat > /tmp/traccar.dump' < "$file"
  # Eigentümer in der Quelle (etwa ein anderer Rollenname): Timescale legt
  # seine Hintergrund-Jobs (Aufbewahrung) mit Eigentümer ab, und den gibt es
  # beim Zurückspielen sonst nicht. Danach geht alles an traccar.
  local toc owners owner
  # Erst ganz lesen, dann durchsuchen: „| grep -q“ bräche docker beim ersten
  # Treffer ab, und mit pipefail gälte ein Timescale-Dump als gewöhnlicher.
  toc="$(compose exec -T db pg_restore --list /tmp/traccar.dump)" || die "$file ist nicht lesbar"
  owners="$(awk '/^[0-9]+;/ && !/EXTENSION/ && NF > 6 {print $NF}' <<< "$toc" | sort -u | grep -vx traccar || true)"
  for owner in $owners; do
    [[ "$owner" =~ ^[a-z_][a-z0-9_]*$ ]] || die "unerwarteter Eigentümer im Dump: $owner"
    compose exec -T db psql -q -U traccar -d postgres -c "DO \$\$BEGIN CREATE ROLE $owner NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END\$\$" >/dev/null
  done
  if grep -q 'EXTENSION - timescaledb' <<< "$toc"; then
    # Timescale: Erweiterung vorher anlegen und in den Restore-Modus; das
    # Image der Datenbank muss dieselbe Timescale-Version haben wie die Quelle.
    compose exec -T db psql -q -v ON_ERROR_STOP=1 -U traccar -d traccar \
      -c 'CREATE EXTENSION IF NOT EXISTS timescaledb' -c 'SELECT timescaledb_pre_restore()' >/dev/null ||
      die "Der Dump braucht Timescale: TRACCAR_DB_IMAGE in $TRACCAR_DIR/.env auf das Image der Quelle setzen, dann erneut"
    # Die Erweiterung steht schon in der Datenbank, ihr Eintrag im Dump bleibt weg.
    compose exec -T db sh -c "pg_restore --list /tmp/traccar.dump | grep -vE '(EXTENSION - |COMMENT - EXTENSION )timescaledb' > /tmp/traccar.list &&
      pg_restore -U traccar -d traccar --no-owner --no-acl --exit-on-error -L /tmp/traccar.list /tmp/traccar.dump" ||
      die "pg_restore meldet Fehler (siehe oben)"
    compose exec -T db psql -q -U traccar -d traccar -c 'SELECT timescaledb_post_restore()' >/dev/null
    compose exec -T db psql -q -v ON_ERROR_STOP=1 -U traccar -d traccar \
      -c "UPDATE _timescaledb_config.bgw_job SET owner = 'traccar'::regrole WHERE owner <> 'traccar'::regrole" >/dev/null
  else
    compose exec -T db pg_restore -U traccar -d traccar --no-owner --no-acl --exit-on-error /tmp/traccar.dump
  fi
  compose exec -T db rm -f /tmp/traccar.dump /tmp/traccar.list
  for owner in $owners; do
    compose exec -T db psql -q -U traccar -d traccar -c "REASSIGN OWNED BY $owner TO traccar" -c "DROP OWNED BY $owner" >/dev/null
    compose exec -T db psql -q -U traccar -d postgres -c "DROP ROLE IF EXISTS $owner" >/dev/null
  done
  say "Traccar starten (migriert eine ältere Datenbank selbst)"
  compose up -d --wait
  echo "Danach: $SELF einrichten (Benutzer der App, Registrierung aus, Ports)"
}

# ---------------------------------------------------- datenbank-umziehen ---

db_query() { compose exec -T db psql -X -v ON_ERROR_STOP=1 -U traccar -d traccar -Atc "$1"; }
db_counts() { db_query 'SELECT (SELECT count(*) FROM tc_devices), (SELECT count(*) FROM tc_positions)'; }

cmd_datenbank_umziehen() {
  local env="$TRACCAR_DIR/.env" db_env="$TRACCAR_DIR/db.env" image old_image
  [ -f "$env" ] || die "$env fehlt: zuerst $SELF einrichten"
  old_image="$(env_value "$env" TRACCAR_DB_IMAGE)"
  image="$old_image"
  case "${1:-}" in
    "") ;;
    --image) image="${2:?}" ;;
    *) die "unbekannte Option $1" ;;
  esac
  if [ "$(running_pgdata)" != /var/lib/postgresql/data ]; then
    echo "Die Daten liegen schon in traccar_pgdata, nichts umzuziehen."
    return 0
  fi
  [ "$(image_env "$image" PG_MAJOR)" = "$(image_env "$old_image" PG_MAJOR)" ] ||
    die "$image hat eine andere Postgres-Hauptversion als $old_image"

  local container source target before after
  container="$(compose ps -q db)"
  source="$(docker inspect "$container" --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}')"
  [ -n "$source" ] || die "kein Volume unter /var/lib/postgresql/data gefunden"
  target="$(image_env "$old_image" PG_MAJOR)/docker"

  say "Vorher sichern"
  cmd_sichern

  say "Traccar anhalten"
  compose stop traccar
  before="$(db_counts)" || { compose up -d; die "Datenbank nicht lesbar, nichts geändert"; }
  compose stop db

  # Die alten Einstellungen; bei einem Fehler gelten sie wieder. Das
  # namenlose Volume wird nur gelesen und bleibt am Container der Datenbank.
  local backup
  backup="$(mktemp -d)"
  cp -p "$env" "$backup/.env"
  [ ! -f "$db_env" ] || cp -p "$db_env" "$backup/db.env"
  back() {
    cp -p "$backup/.env" "$env"
    if [ -f "$backup/db.env" ]; then cp -p "$backup/db.env" "$db_env"; else rm -f "$db_env"; fi
    rm -rf "$backup"
    compose up -d --wait || true
    die "$1; der alte Stand läuft wieder"
  }

  say "Daten kopieren ($source -> traccar_pgdata/$target)"
  docker run --rm --network none --entrypoint sh \
    -v "$source:/from:ro" -v traccar_pgdata:/to "$old_image" \
    -c "rm -rf '/to/$target' && mkdir -p '/to/$target' && cp -a /from/. '/to/$target/'" ||
    back "Kopieren gescheitert"

  say "Datenbank am neuen Ort starten ($image)"
  set_var "$env" TRACCAR_DB_IMAGE "$image"
  (set_pgdata "$old_image") || back "PGDATA nicht gesetzt"
  compose up -d --wait db || back "Die Datenbank startet nicht"
  [ "$(running_pgdata)" = "/var/lib/postgresql/$target" ] || back "Die Datenbank benutzt den neuen Ort nicht"
  if [ -n "$(db_query "SELECT 1 FROM pg_extension WHERE extname = 'timescaledb'")" ]; then
    db_query 'ALTER EXTENSION timescaledb UPDATE' || back "Timescale ließ sich nicht aktualisieren"
  fi
  after="$(db_counts)" || back "Die Datenbank ist nicht lesbar"
  [ "$before" = "$after" ] || back "Geräte|Positionen vorher $before, nachher $after"
  rm -rf "$backup"

  compose up -d --wait
  say "Fertig: $after Geräte|Positionen, $(db_query 'SHOW server_version')"
  echo "Das alte Volume $source bleibt als Rückfall liegen. Nach ein paar Tagen löschen:"
  echo "  cd $TRACCAR_DIR && docker compose down && docker compose up -d --wait && docker volume rm $source"
}

cmd_status() {
  compose ps
  cmd_protokolle
  echo "Letzte Sicherung: $(stat -c '%y' "$DUMP_DIR/traccar.dump" 2>/dev/null | cut -d. -f1 || echo nie)"
  echo "Weboberfläche: https://$(sed -n 's#^TRACCAR_DOMAIN=##p' "$TRACCAR_DIR/.env")"
}

case "${1:-}" in
  einrichten) shift; cmd_einrichten "$@" ;;
  protokolle) shift; cmd_protokolle "$@" ;;
  uebernehmen) shift; cmd_uebernehmen "$@" ;;
  holen) shift; cmd_holen "$@" ;;
  app-rechte) cmd_app_rechte ;;
  sichern) cmd_sichern ;;
  zurueckspielen) shift; cmd_zurueckspielen "$@" ;;
  datenbank-umziehen) shift; cmd_datenbank_umziehen "$@" ;;
  status) cmd_status ;;
  -h | --help | "") usage ;;
  *) die "unbekannter Aufruf $1 (--help zeigt alle)" ;;
esac
