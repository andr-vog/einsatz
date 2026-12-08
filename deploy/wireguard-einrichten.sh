#!/usr/bin/env bash
# SSH nur noch über WireGuard: Der Server bekommt ein eigenes kleines Netz
# (wg0, Standard 10.73.0.0/24, Server 10.73.0.1), deine Geräte sind Peers
# darin, und Port 22 ist danach nur noch über wg0 erreichbar. Als root auf
# einem Server, den deploy/server-einrichten.sh eingerichtet hat.
#
# Ablauf, ohne dich auszusperren (Port 22 bleibt bis Schritt 4 offen):
#   0. Hetzner-Konsole → Firewalls: eingehend UDP 51820 erlauben (22 bleibt).
#      Für den Notfall ein root-Passwort setzen (sudo passwd root); damit
#      kommst du über die Konsole in der Hetzner-Oberfläche an den Server,
#      SSH lässt root und Passwörter weiterhin nicht zu.
#   1. wireguard-einrichten.sh einrichten
#   2. wireguard-einrichten.sh peer handy        (zeigt einen QR-Code)
#      wireguard-einrichten.sh peer laptop --pubkey <öffentlicher Schlüssel>
#   3. Auf dem Gerät WireGuard an, dann testen: ssh NUTZER@10.73.0.1
#   4. In DIESER Sitzung über WireGuard: wireguard-einrichten.sh abschliessen
#      Schließt 22 außer auf wg0 und erlaubt SSH nur noch aus dem Netz von
#      wg0. Wird nicht binnen 10 Minuten bestätigt, nimmt der Server das von
#      selbst zurück.
#   5. In einer NEUEN Sitzung über WireGuard: wireguard-einrichten.sh bestaetigen
#   6. Hetzner-Konsole → Firewalls: die Regel für TCP 22 löschen.
#
# Aufrufe:
#   einrichten [--port 51820] [--netz 10.73.0]
#        WireGuard installieren, Server-Schlüssel und wg0 anlegen, UDP-Port in
#        ufw öffnen. Erneut aufrufen ist harmlos.
#   peer NAME [--pubkey SCHLÜSSEL] [--endpoint HOST] [--nutzer LOGIN]
#        Gerät hinzufügen. Ohne --pubkey erzeugt der Server das Schlüsselpaar
#        und zeigt die Konfiguration einmal als Text und QR-Code (für die
#        WireGuard-App am Handy); der private Schlüssel wird nicht gespeichert.
#        Mit --pubkey (am Laptop: wg genkey | tee wg.key | wg pubkey) bleibt
#        der private Schlüssel auf dem Gerät. Endpoint ist die Domain aus
#        /opt/infra/.env, sonst die öffentliche IPv4-Adresse.
#        Jeder Peer bekommt zusätzlich einen PresharedKey (wg genpsk): eine
#        zweite, symmetrische Schicht über dem Schlüsselaustausch.
#        --nutzer nennt nur den Login im angezeigten Test-Befehl. Weitere
#        Server-Admins samt Gerät legt deploy/server-admin.sh an.
#   psk NAME              neuen PresharedKey für ein Gerät erzeugen (auch zum
#        Nachrüsten von Geräten ohne); der alte gilt sofort nicht mehr, also
#        den neuen gleich in der App eintragen.
#   peer-entfernen NAME   Gerät sperren (verlorenes Handy)
#   peers                 Geräte, Adressen, letzter Handshake
#   abschliessen [--ohne-notfall-passwort]
#   bestaetigen
#   zuruecknehmen
#        Notfall: 22 wieder öffentlich, SSH wieder von überall. Über die
#        Konsole in der Hetzner-Oberfläche als root aufrufen, dann dort in der
#        Firewall TCP 22 wieder erlauben.
set -euo pipefail

WG_DIR="${WG_DIR:-/etc/wireguard}"
WG_CONF="$WG_DIR/wg0.conf"
PEER_DIR="$WG_DIR/peers"
CONF_DIR="${EINSATZ_CONF_DIR:-/etc/einsatz}"
MARKER="$CONF_DIR/ssh-nur-wireguard"
SSHD_CONF="${SSHD_CONF:-/etc/ssh/sshd_config.d/00-einsatz.conf}"
INFRA_ENV="${INFRA_ENV:-/opt/infra/.env}"
ROLLBACK_UNIT="einsatz-ssh-zuruecknehmen"
ROLLBACK_MINUTES=10
SELF="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"

say() { printf '\n==> %s\n' "$*"; }
die() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }

# Netz-Präfix (drei Oktette) und Port aus wg0.conf.
net_prefix() { sed -n 's#^Address *= *\([0-9.]*\)\.1/24.*#\1#p' "$WG_CONF"; }
listen_port() { sed -n 's#^ListenPort *= *\([0-9]*\).*#\1#p' "$WG_CONF"; }
require_wg() { [ -f "$WG_CONF" ] || die "WireGuard ist noch nicht eingerichtet (einrichten)"; }

login_user() { allow_users | head -n1; }

# Alle Logins aus AllowUsers, ohne @Netz, je Zeile einer (weitere Admins
# legt deploy/server-admin.sh an).
allow_users() {
  sed -n 's#^AllowUsers ##p' "$SSHD_CONF" | head -n1 | tr ' ' '\n' | sed 's#@.*##' | grep . || true
}

# Offene SSH-Verbindungen aus dem Netz von wg0, je Zeile ADRESSE:PORT.
wg_ssh_connections() {
  ss -Htn state established '( sport = :22 )' |
    awk '{print $4}' | sed 's#^\[::ffff:\([0-9.]*\)\]#\1#' | grep "^$(net_prefix)\." || true
}
SEEN_FILE=/run/einsatz-ssh-vorher

cmd_einrichten() {
  local port=51820 prefix=10.73.0
  while [ $# -gt 0 ]; do
    case "$1" in
      --port) port="${2:?}"; shift 2 ;;
      --netz) prefix="${2:?}"; shift 2 ;;
      *) die "unbekannte Option $1" ;;
    esac
  done
  [[ "$port" =~ ^[0-9]+$ ]] && [ "$port" -ge 1 ] && [ "$port" -le 65535 ] || die "--port: 1–65535"
  [[ "$prefix" =~ ^(10|172|192)\.[0-9]{1,3}\.[0-9]{1,3}$ ]] || die "--netz: drei Oktette eines privaten Netzes, z. B. 10.73.0"

  say "Pakete"
  DEBIAN_FRONTEND=noninteractive apt-get install -y -q wireguard-tools qrencode

  if [ -f "$WG_CONF" ]; then
    say "$WG_CONF gibt es schon, bleibt wie sie ist"
    port="$(listen_port)"
  else
    say "Server-Schlüssel und $WG_CONF"
    install -d -m 700 "$WG_DIR" "$PEER_DIR"
    local key
    key="$(wg genkey)"
    wg pubkey <<< "$key" > "$WG_DIR/server.pub"
    umask 077
    cat > "$WG_CONF" <<EOF
# Erzeugt von deploy/wireguard-einrichten.sh. Peers mit
# "wireguard-einrichten.sh peer NAME" hinzufügen, nicht von Hand.
[Interface]
Address = $prefix.1/24
ListenPort = $port
PrivateKey = $key
EOF
    umask 022
  fi
  install -d -m 700 "$PEER_DIR"

  say "wg0 starten (auch nach jedem Neustart)"
  systemctl enable --now wg-quick@wg0

  say "Firewall: UDP $port für WireGuard, SSH auf wg0"
  ufw allow "$port/udp" comment 'WireGuard'
  ufw allow in on wg0 to any port 22 proto tcp comment 'SSH über WireGuard'

  cat <<EOF

WireGuard läuft (Server $(net_prefix).1, UDP $port).
In der Hetzner-Konsole muss die Firewall eingehend UDP $port erlauben.
Weiter mit: bash $SELF peer handy
EOF
}

next_address() {
  local prefix used i
  prefix="$(net_prefix)"
  used="$(sed -n 's#^AllowedIPs *= *[0-9.]*\.\([0-9]*\)/32.*#\1#p' "$WG_CONF")"
  for i in $(seq 2 254); do
    grep -qx "$i" <<< "$used" || { echo "$prefix.$i"; return; }
  done
  die "keine freie Adresse mehr in $prefix.0/24"
}

default_endpoint() {
  local domain
  domain="$( [ -f "$INFRA_ENV" ] && sed -n 's#^DOMAIN=\(.*\)#\1#p' "$INFRA_ENV" || true)"
  if [ -n "$domain" ]; then echo "$domain"; return; fi
  ip -4 route get 1.1.1.1 | sed -n 's#.* src \([0-9.]*\).*#\1#p'
}

cmd_peer() {
  require_wg
  local name="${1:-}" pubkey="" endpoint="" privkey="" address user=""
  [ -n "$name" ] || die "Name fehlt: peer NAME"
  shift
  [[ "$name" =~ ^[a-z0-9][a-z0-9_-]{0,30}$ ]] || die "Name: Kleinbuchstaben, Ziffern, - und _"
  while [ $# -gt 0 ]; do
    case "$1" in
      --pubkey) pubkey="${2:?}"; shift 2 ;;
      --endpoint) endpoint="${2:?}"; shift 2 ;;
      --nutzer) user="${2:?}"; shift 2 ;;
      *) die "unbekannte Option $1" ;;
    esac
  done
  grep -qx "# Peer: $name" "$WG_CONF" && die "Gerät $name gibt es schon (erst peer-entfernen $name)"
  if [ -n "$pubkey" ]; then
    [[ "$pubkey" =~ ^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw480]=$ ]] || die "--pubkey ist kein WireGuard-Schlüssel"
  else
    privkey="$(wg genkey)"
    pubkey="$(wg pubkey <<< "$privkey")"
  fi
  [ -n "$endpoint" ] || endpoint="$(default_endpoint)"
  [ -n "$endpoint" ] || die "Endpoint nicht ermittelbar, bitte --endpoint angeben"
  address="$(next_address)"
  local psk
  psk="$(wg genpsk)"

  cat >> "$WG_CONF" <<EOF

# Peer: $name
[Peer]
PublicKey = $pubkey
PresharedKey = $psk
AllowedIPs = $address/32
EOF
  wg set wg0 peer "$pubkey" allowed-ips "$address/32" preshared-key <(printf '%s\n' "$psk")
  printf '%s %s\n' "$address" "$pubkey" > "$PEER_DIR/$name"
  chmod 600 "$PEER_DIR/$name"

  # Nur der Server liegt im Tunnel (AllowedIPs …1/32), alles andere läuft am
  # Gerät wie bisher.
  local client
  client="[Interface]
PrivateKey = ${privkey:-<privater Schlüssel aus wg.key>}
Address = $address/32

[Peer]
PublicKey = $(cat "$WG_DIR/server.pub")
PresharedKey = $psk
Endpoint = $endpoint:$(listen_port)
AllowedIPs = $(net_prefix).1/32
PersistentKeepalive = 25"

  say "Gerät $name: $address"
  printf '%s\n' "$client"
  if [ -n "$privkey" ]; then
    echo
    echo "QR-Code für die WireGuard-App (Tunnel hinzufügen → QR-Code scannen):"
    qrencode -t ansiutf8 <<< "$client"
    echo "Die Konfiguration wird nur jetzt angezeigt; der private Schlüssel ist nicht gespeichert."
  else
    echo
    echo "Als wg-einsatz.conf auf dem Gerät speichern, PrivateKey aus wg.key eintragen,"
    echo "oder in der App beim selbst angelegten Tunnel die Felder so ausfüllen:"
    echo "  Schnittstelle: Adressen $address/32"
    echo "  Peer: Öffentlicher Schlüssel $(cat "$WG_DIR/server.pub")"
    echo "        Pre-shared Key $psk"
    echo "        Endpoint $endpoint:$(listen_port)"
    echo "        Zulässige IPs $(net_prefix).1/32, Keepalive 25"
  fi
  echo "Test mit WireGuard an: ssh ${user:-$(login_user)}@$(net_prefix).1"
}

cmd_psk() {
  require_wg
  local name="${1:?Name fehlt: psk NAME}" pubkey psk tmp
  [ -f "$PEER_DIR/$name" ] || die "Gerät $name gibt es nicht (peers zeigt alle)"
  pubkey="$(cut -d' ' -f2 "$PEER_DIR/$name")"
  psk="$(wg genpsk)"
  tmp="$(mktemp "$WG_DIR/.wg0.XXXXXX")"
  # Im Block des Geräts einen alten PresharedKey streichen und den neuen
  # hinter PublicKey setzen.
  awk -v n="# Peer: $name" -v k="PublicKey = $pubkey" -v p="PresharedKey = $psk" '
    $0==n {inblock=1}
    inblock && /^$/ {inblock=0}
    inblock && /^PresharedKey/ {next}
    {print}
    inblock && $0==k {print p}
  ' "$WG_CONF" > "$tmp"
  grep -qxF "PresharedKey = $psk" "$tmp" || { rm -f "$tmp"; die "Block für $name in $WG_CONF nicht gefunden"; }
  chmod 600 "$tmp"
  mv "$tmp" "$WG_CONF"
  wg set wg0 peer "$pubkey" preshared-key <(printf '%s\n' "$psk")
  cat <<EOF
Neuer PresharedKey für $name (gilt ab sofort, nur jetzt angezeigt):
  $psk
In der WireGuard-App: Tunnel bearbeiten → Peer → „Pre-shared Key“ eintragen,
speichern, Tunnel aus und wieder an.
EOF
}

cmd_peer_entfernen() {
  require_wg
  local name="${1:?Name fehlt: peer-entfernen NAME}" pubkey tmp
  [ -f "$PEER_DIR/$name" ] || die "Gerät $name gibt es nicht (peers zeigt alle)"
  pubkey="$(cut -d' ' -f2 "$PEER_DIR/$name")"
  tmp="$(mktemp "$WG_DIR/.wg0.XXXXXX")"
  # Den Block "# Peer: NAME" bis zur nächsten Leerzeile streichen.
  awk -v n="# Peer: $name" '$0==n{skip=1} skip&&/^$/{skip=0;next} !skip' "$WG_CONF" | cat -s > "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$WG_CONF"
  wg set wg0 peer "$pubkey" remove
  rm -f "$PEER_DIR/$name"
  echo "Gerät $name entfernt."
}

cmd_peers() {
  require_wg
  local f name address pubkey shake
  for f in "$PEER_DIR"/*; do
    [ -f "$f" ] || { echo "Noch keine Geräte."; return; }
    name="$(basename "$f")"
    read -r address pubkey < "$f"
    shake="$(wg show wg0 latest-handshakes | awk -v k="$pubkey" '$1==k{print $2}')"
    if [ -n "$shake" ] && [ "$shake" -gt 0 ]; then
      shake="$(date -d "@$shake" '+%Y-%m-%d %H:%M')"
    else
      shake="noch nie"
    fi
    printf '%-16s %-14s letzter Handshake: %s\n' "$name" "$address" "$shake"
  done
}

# Alle Logins in AllowUsers mit derselben Einschränkung SUFFIX
# (@10.73.0.0/24 oder leer).
set_allow_users() {
  local suffix="$1" value="" u
  for u in $(allow_users); do value="$value $u$suffix"; done
  [ -n "$value" ] || return 0
  sed -i "s#^AllowUsers .*#AllowUsers$value#" "$SSHD_CONF"
  sshd -t
  systemctl reload-or-restart ssh.service
}

cmd_abschliessen() {
  require_wg
  local check_password=1 prefix user
  [ "${1:-}" = "--ohne-notfall-passwort" ] && check_password=0
  prefix="$(net_prefix)"
  user="$(login_user)"
  [ -n "$user" ] || die "keine AllowUsers-Zeile in $SSHD_CONF (erst server-einrichten.sh)"

  [ -n "$(wg_ssh_connections)" ] ||
    die "keine SSH-Sitzung über WireGuard offen. Erst mit WireGuard verbinden
(ssh $user@$prefix.1) und dort erneut aufrufen."
  if [ "$check_password" -eq 1 ] && [ "$(passwd -S root | cut -d' ' -f2)" != "P" ]; then
    die "root hat kein Passwort; ohne kommst du im Notfall nicht über die
Hetzner-Konsole hinein. Erst: passwd root (in den Passwort-Manager).
Wer stattdessen „Root-Passwort zurücksetzen“ in der Hetzner-Konsole nutzen
will: abschliessen --ohne-notfall-passwort"
  fi

  say "Automatisches Zurücknehmen in $ROLLBACK_MINUTES Minuten vormerken"
  systemctl stop "$ROLLBACK_UNIT.timer" 2>/dev/null || true
  systemctl reset-failed "$ROLLBACK_UNIT.service" 2>/dev/null || true
  systemd-run --unit="$ROLLBACK_UNIT" --on-active="${ROLLBACK_MINUTES}min" \
    /bin/bash "$SELF" zuruecknehmen >/dev/null

  # bestaetigen verlangt eine Verbindung, die erst danach aufgebaut wurde.
  wg_ssh_connections > "$SEEN_FILE"

  say "SSH nur noch aus $prefix.0/24"
  install -d -m 700 "$CONF_DIR"
  printf 'NETZ=%s.0/24\nPORT=%s\n' "$prefix" "$(listen_port)" > "$MARKER"
  set_allow_users "@$prefix.0/24"

  say "Firewall: 22 nur noch auf wg0"
  ufw allow in on wg0 to any port 22 proto tcp comment 'SSH über WireGuard'
  local rule
  while rule="$(ufw status numbered | grep -E '^\[ *[0-9]+\] 22(/tcp)? ' | grep -v ' on wg0' | head -n1)" && [ -n "$rule" ]; do
    ufw --force delete "$(sed 's#^\[ *\([0-9]*\)\].*#\1#' <<< "$rule")" >/dev/null
  done
  ufw status | grep -E '(^| )22' || true

  cat <<EOF

Jetzt in einem NEUEN Terminal mit WireGuard anmelden und bestätigen:
  ssh $user@$prefix.1
  sudo bash $SELF bestaetigen
Ohne Bestätigung ist in $ROLLBACK_MINUTES Minuten alles wieder wie vorher.
EOF
}

cmd_bestaetigen() {
  require_wg
  systemctl is-active --quiet "$ROLLBACK_UNIT.timer" || die "nichts zu bestätigen (erst abschliessen)"
  local new
  new="$(wg_ssh_connections | grep -vxF -f "$SEEN_FILE" || true)"
  [ -n "$new" ] ||
    die "keine neue SSH-Sitzung über WireGuard seit abschliessen. Bitte in einem
neuen Terminal anmelden (ssh $(login_user)@$(net_prefix).1) und dort bestätigen."
  systemctl stop "$ROLLBACK_UNIT.timer" 2>/dev/null || true
  rm -f "$SEEN_FILE"
  cat <<'EOF'
Bestätigt: SSH geht nur noch über WireGuard.
Letzter Schritt: Hetzner-Konsole → Firewalls → die Regel für TCP 22 löschen
(UDP 51820, TCP 80/443 und UDP 443 bleiben).
EOF
}

cmd_zuruecknehmen() {
  local user
  user="$(login_user)"
  systemctl stop "$ROLLBACK_UNIT.timer" 2>/dev/null || true
  say "SSH wieder von überall (Port 22 öffentlich)"
  rm -f "$MARKER"
  [ -n "$user" ] && set_allow_users ""
  ufw allow 22/tcp >/dev/null
  echo "Zurückgenommen. In der Hetzner-Firewall TCP 22 erlauben, falls gelöscht."
}

case "${1:-}" in
  -h | --help | "") sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
esac
[ "$(id -u)" -eq 0 ] || die "bitte als root aufrufen (sudo)"

case "$1" in
  einrichten) shift; cmd_einrichten "$@" ;;
  peer) shift; cmd_peer "$@" ;;
  psk) shift; cmd_psk "$@" ;;
  peer-entfernen) shift; cmd_peer_entfernen "$@" ;;
  peers) cmd_peers ;;
  abschliessen) shift; cmd_abschliessen "$@" ;;
  bestaetigen) cmd_bestaetigen ;;
  zuruecknehmen) cmd_zuruecknehmen ;;
  *) die "unbekannter Aufruf $1 (--help zeigt alle)" ;;
esac
