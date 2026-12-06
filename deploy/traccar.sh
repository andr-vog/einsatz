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
#        Einmal: /opt/traccar anlegen, Caddy um Traccar erweitern, starten,
#        Admin und Benutzer der App anlegen, Registrierung aus. LISTE sind
#        Protokolle, deren Port offen sein soll (etwa teltonika,gt06), siehe
#        "protokolle". Erneut aufrufen ist harmlos.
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
#   app-rechte
#        Dem Benutzer der App alle Gruppen und Geräte zuordnen (nach neuen
#        Geräten aufrufen, oder die Geräte einer zugeordneten Gruppe geben).
#   zugang NAME
#        Andere Admin-Anmeldung für dieses Script hinterlegen (fragt das
#        Passwort), etwa nach "zurueckspielen" einer fremden Datenbank.
#   sichern
#        Datenbank nach /var/lib/einsatz/traccar/traccar.dump (pg_dump);
#        ruft deploy/extern-sichern.sh sichern stündlich mit auf.
#   zurueckspielen DATEI --ja
#        Einen pg_dump (-Fc) zurückspielen: aus der Sicherung oder von einem
#        anderen Traccar mit Postgres (samt Verlauf). Ersetzt alles.
#   status
set -euo pipefail
shopt -s inherit_errexit

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TRACCAR_DIR="${TRACCAR_DIR:-/opt/traccar}"
INFRA_DIR="${INFRA_DIR:-/opt/infra}"
CONF_DIR="${EINSATZ_CONF_DIR:-/etc/einsatz}"
CONF="$CONF_DIR/traccar.env"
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

# ------------------------------------------------------------------- API ---

load_conf() {
  [ -f "$CONF" ] || die "$CONF fehlt: zuerst $SELF einrichten"
  # shellcheck disable=SC1090
  . "$CONF"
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
  local args=(-fsS -m 30 -X "$method" -u "$TRACCAR_ADMIN_USER:$TRACCAR_ADMIN_PASSWORD"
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
  local domain="" protocols=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --domain) domain="${2:?}"; shift 2 ;;
      --protokolle) protocols="${2:?}"; shift 2 ;;
      *) die "unbekannte Option $1" ;;
    esac
  done
  command -v docker >/dev/null || die "Docker fehlt: zuerst deploy/server-einrichten.sh"
  [ -f "$INFRA_DIR/compose.yaml" ] || die "$INFRA_DIR fehlt: zuerst deploy/server-einrichten.sh"
  require_jq
  install -d -m 700 "$CONF_DIR"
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
  if [ ! -f "$env" ]; then
    umask 077
    cat > "$env" <<EOF
# Erzeugt von deploy/traccar.sh einrichten
TRACCAR_DOMAIN=$domain
TRACCAR_DB_PASSWORD=$(secret)
# Neue Version: Nummer ändern, dann docker compose up -d (Traccar migriert
# seine Datenbank beim Start selbst; vorher deploy/traccar.sh sichern).
TRACCAR_VERSION=6.18.1
# Nur für den ersten Start; danach deploy/traccar.sh protokolle.
TRACCAR_PROTOKOLLE=osmand${protocols:+,$protocols}
EOF
    umask 022
  fi
  set_var "$env" TRACCAR_DOMAIN "$domain"
  # Die Ports schreibt "protokolle"; bis dahin nur die Weboberfläche.
  [ -f "$TRACCAR_DIR/compose.override.yaml" ] || write_override ""

  docker network inspect traccar_network >/dev/null 2>&1 || docker network create traccar_network >/dev/null

  setup_caddy "$domain"

  say "Traccar starten"
  compose up -d --wait
  (cd "$INFRA_DIR" && docker compose up -d --wait caddy &&
    docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile)
  wait_for_traccar

  setup_admin
  load_conf
  say "Registrierung aus"
  api GET /server | jq -c '.registration = false' | api PUT /server "$(cat)" >/dev/null
  setup_app_user

  if [ -n "$protocols" ]; then
    cmd_protokolle "$protocols"
  else
    local open
    open="$(enabled_protocols | { grep -vx osmand || true; } | paste -sd, -)"
    cmd_protokolle "${open:--}"
  fi

  say "Fertig"
  cat <<EOF
Geheimnisse aus $SECRETS_FILE in den Passwort-Manager, dann die Datei löschen.
DNS: $domain als A- (und AAAA-)Eintrag auf diesen Server, wie die App.
Weboberfläche: https://$domain (sobald der DNS-Eintrag auf diesen Server zeigt)
Als Nächstes Geräte übernehmen: $SELF uebernehmen --von https://…
EOF
}

check_protocol_list() {
  [ "$1" = "-" ] || [[ "$1" =~ ^[a-z0-9]+(,[a-z0-9]+)*$ ]] ||
    die "Protokolle: Namen klein und Komma-getrennt, etwa teltonika,gt06 (\"-\" für keines)"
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

setup_admin() {
  [ -f "$CONF" ] && return 0
  say "Admin anlegen"
  local password ip
  password="$(secret 16)"
  ip="$(traccar_ip)"
  # Den ersten Benutzer macht Traccar zum Admin, auch ohne Registrierung.
  curl -fsS -m 30 -H 'Content-Type: application/json' \
    --data-binary "$(jq -nc --arg p "$password" '{name: "admin", email: "admin", password: $p}')" \
    "http://$ip:8082/api/users" >/dev/null ||
    die "Admin nicht angelegt: Hat die Datenbank schon Benutzer? Dann $SELF zugang NAME"
  umask 077
  printf 'TRACCAR_ADMIN_USER=admin\nTRACCAR_ADMIN_PASSWORD=%s\n' "$password" > "$CONF"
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

enabled_protocols() {
  api GET /protocols | jq -r '.[] | select(.transport != "DISABLED") | .protocol' | sort
}

# compose.override.yaml: veröffentlicht die Ports der offenen Protokolle.
# $1: Ports, durch Leerzeichen oder Zeilen getrennt.
write_override() {
  local ports="$1" port
  {
    echo "# Erzeugt von deploy/traccar.sh; nicht von Hand ändern, sondern:"
    echo "#   deploy/traccar.sh protokolle LISTE"
    echo "# Docker veröffentlicht diese Ports an ufw vorbei; die Hetzner-Firewall"
    echo "# muss die Tracker-Ports (TCP und UDP) eingehend erlauben."
    echo "services:"
    echo "  traccar:"
    if [ -z "$ports" ]; then
      echo "    ports: []"
    else
      echo "    ports:"
    fi
    for port in $ports; do
      echo "      - \"$port:$port/tcp\""
      echo "      - \"$port:$port/udp\""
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
  local list="$1" name
  check_protocol_list "$list"
  [ "$list" = "-" ] && list=""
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
  if [ -n "$ports" ]; then echo "Offene Tracker-Ports: ${ports//$'\n'/, } (TCP und UDP)"; else echo "Keine Tracker-Ports offen (osmand läuft über Caddy, 443)."; fi
  [ -z "$ports" ] || echo "In der Hetzner-Firewall dieselben Ports eingehend erlauben (TCP und UDP)."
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
      new="$(api GET /groups | jq -r --arg n "$name" 'first(.[] | select(.name == $n) | .id) // empty')"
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
  existing="$(api GET /devices | jq -c 'map(.uniqueId)')"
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

cmd_app_rechte() {
  load_conf
  require_jq
  local app_id
  app_id="$(api GET /users | jq -r --arg u "$APP_USER" 'first(.[] | select(.email == $u) | .id) // empty')"
  [ -n "$app_id" ] || die "Benutzer $APP_USER fehlt ($SELF einrichten)"
  say "Rechte für $APP_USER"
  local linked id kind
  for kind in group device; do
    linked="$(api GET "/${kind}s?userId=$app_id" | jq -c 'map(.id)')"
    for id in $(api GET "/${kind}s" | jq -r --argjson l "$linked" '.[] | select(.id as $i | $l | index($i) | not) | .id'); do
      api POST /permissions "$(jq -nc --argjson u "$app_id" --argjson i "$id" --arg k "${kind}Id" '{userId: $u, ($k): $i}')" >/dev/null
    done
  done
  echo "  $(api GET "/devices?userId=$app_id" | jq length) Geräte sichtbar für die App."
}

cmd_zugang() {
  local user="${1:?Aufruf: $SELF zugang NAME}" password ip
  require_jq
  ip="$(traccar_ip)"
  read -rsp "Passwort von $user: " password
  echo
  curl -fsS -m 30 --data-urlencode "email=$user" --data-urlencode "password=$password" \
    "http://$ip:8082/api/session" | jq -e '.administrator' >/dev/null ||
    die "$user ist kein Admin oder das Passwort stimmt nicht"
  install -d -m 700 "$CONF_DIR"
  umask 077
  printf 'TRACCAR_ADMIN_USER=%s\nTRACCAR_ADMIN_PASSWORD=%s\n' "$user" "$password" > "$CONF"
  umask 022
  echo "Hinterlegt in $CONF."
}

# --------------------------------------------------------------- sichern ---

cmd_sichern() {
  install -d -m 700 "$DUMP_DIR"
  # Erst fertig schreiben, dann umbenennen: Die externe Sicherung sieht nie
  # eine halbe Datei.
  compose exec -T db pg_dump -U traccar -d traccar -Fc > "$DUMP_DIR/.traccar.dump.tmp"
  mv "$DUMP_DIR/.traccar.dump.tmp" "$DUMP_DIR/traccar.dump"
  echo "Traccar gesichert: $DUMP_DIR/traccar.dump ($(du -h "$DUMP_DIR/traccar.dump" | cut -f1))"
}

cmd_zurueckspielen() {
  local file="${1:-}"
  [ -f "$file" ] || die "Aufruf: $SELF zurueckspielen DATEI --ja"
  [ "${2:-}" = "--ja" ] || die "ersetzt die ganze Datenbank von Traccar; mit --ja bestätigen"
  say "Traccar anhalten, Datenbank ersetzen"
  compose stop traccar
  compose exec -T db psql -q -U traccar -d postgres -c 'DROP DATABASE IF EXISTS traccar WITH (FORCE)' -c 'CREATE DATABASE traccar OWNER traccar'
  compose exec -T db pg_restore -U traccar -d traccar --no-owner --no-acl --exit-on-error < "$file"
  say "Traccar starten (migriert eine ältere Datenbank selbst)"
  compose up -d --wait
  echo "Kommen die Benutzer aus der Datei, gilt die Anmeldung dieses Scripts nicht mehr: $SELF zugang NAME"
  echo "Danach: $SELF einrichten (legt den Benutzer der App an, Registrierung aus) und $SELF protokolle"
}

cmd_status() {
  compose ps
  if [ -f "$CONF" ]; then
    load_conf
    cmd_protokolle
  fi
  echo "Letzte Sicherung: $(stat -c '%y' "$DUMP_DIR/traccar.dump" 2>/dev/null | cut -d. -f1 || echo nie)"
  echo "Weboberfläche: https://$(sed -n 's#^TRACCAR_DOMAIN=##p' "$TRACCAR_DIR/.env")"
}

case "${1:-}" in
  einrichten) shift; cmd_einrichten "$@" ;;
  protokolle) shift; cmd_protokolle "$@" ;;
  uebernehmen) shift; cmd_uebernehmen "$@" ;;
  app-rechte) cmd_app_rechte ;;
  zugang) shift; cmd_zugang "$@" ;;
  sichern) cmd_sichern ;;
  zurueckspielen) shift; cmd_zurueckspielen "$@" ;;
  status) cmd_status ;;
  -h | --help | "") usage ;;
  *) die "unbekannter Aufruf $1 (--help zeigt alle)" ;;
esac
