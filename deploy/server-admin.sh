#!/usr/bin/env bash
# Weitere Server-Admins: eigener Login, eigener SSH-Schlüssel, sudo und auf
# Wunsch ein eigenes WireGuard-Gerät. Als root auf einem Server, den
# deploy/server-einrichten.sh eingerichtet hat.
#
# Ein Server-Admin kommt an alles: Einsatz, Traccar, Datenbanken, Sicherungen
# und die Schlüssel des Patientenprotokolls. Nur Personen eintragen, denen
# das zusteht.
#
# Ablauf für eine neue Person (Name z. B. mmuster):
#   Sie erzeugt auf IHREM Rechner einen SSH-Schlüssel mit Passphrase
#     ssh-keygen -t ed25519            (Hardware-Schlüssel: -t ed25519-sk)
#   und, ist SSH nur über WireGuard erreichbar, in der WireGuard-App einen
#   leeren Tunnel (oder: wg genkey | tee wg.key | wg pubkey). Beide
#   ÖFFENTLICHEN Schlüssel schickt sie dir; private Schlüssel bleiben bei ihr.
#   Dann hier:
#     server-admin.sh hinzufuegen mmuster --ssh 'ssh-ed25519 AAAA… mm@laptop' \
#       --wireguard 'öffentlicherWireGuardSchlüssel='
#   Die angezeigte WireGuard-Konfiguration geht an die Person; sie trägt
#   ihren privaten Schlüssel ein und testet: ssh mmuster@10.73.0.1
#
# Aufrufe:
#   hinzufuegen NAME --ssh SCHLÜSSEL [--wireguard SCHLÜSSEL] [--geraet NAME]
#        Login anlegen (ohne Passwort), SSH-Schlüssel eintragen, sudo ohne
#        Passwort, NAME in AllowUsers aufnehmen (mit derselben Einschränkung
#        auf das WireGuard-Netz wie der erste Login). Mit --wireguard auch das
#        Gerät in wg0 (Name des Geräts: --geraet, sonst NAME).
#   schluessel NAME SCHLÜSSEL   weiteren SSH-Schlüssel (zweites Gerät)
#   entfernen NAME
#        Zugang sofort sperren: aus AllowUsers, sudo weg, Konto gesperrt,
#        laufende Sitzungen beendet, WireGuard-Geräte NAME und NAME-* entfernt.
#        Das Home-Verzeichnis bleibt (Spuren); später: deluser --remove-home NAME
#   liste       alle Logins mit sudo, Schlüsseln und WireGuard-Geräten
#
# Ein erneuter Lauf von server-einrichten.sh oder wireguard-einrichten.sh
# behält die weiteren Admins bei.
set -euo pipefail

SSHD_CONF="${SSHD_CONF:-/etc/ssh/sshd_config.d/00-einsatz.conf}"
SUDOERS_DIR="${SUDOERS_DIR:-/etc/sudoers.d}"
WG_CONF="${WG_CONF:-/etc/wireguard/wg0.conf}"
PEER_DIR="${PEER_DIR:-/etc/wireguard/peers}"
DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SELF="$DEPLOY_DIR/$(basename "${BASH_SOURCE[0]}")"
WG_SCRIPT="$DEPLOY_DIR/wireguard-einrichten.sh"

say() { printf '\n==> %s\n' "$*"; }
die() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }

# Logins aus AllowUsers, ohne @Netz, je Zeile einer.
allow_users() {
  sed -n 's#^AllowUsers ##p' "$SSHD_CONF" | head -n1 | tr ' ' '\n' | sed 's#@.*##' | grep . || true
}
# Die Einschränkung des ersten Logins (z. B. @10.73.0.0/24), sonst leer.
allow_suffix() {
  sed -n 's#^AllowUsers ##p' "$SSHD_CONF" | head -n1 | awk '{print $1}' | sed -n 's#^[^@]*\(@.*\)#\1#p'
}
first_user() { allow_users | head -n1; }

write_allow_users() {
  local suffix line="" u backup
  suffix="$(allow_suffix)"
  for u in "$@"; do line="$line $u$suffix"; done
  [ -n "$line" ] || die "AllowUsers darf nicht leer werden"
  backup="$(mktemp)"
  cp "$SSHD_CONF" "$backup"
  sed -i "s#^AllowUsers .*#AllowUsers${line}#" "$SSHD_CONF"
  if ! sshd -t; then
    cp "$backup" "$SSHD_CONF"
    rm -f "$backup"
    die "sshd-Konfiguration ungültig, nichts geändert"
  fi
  rm -f "$backup"
  systemctl reload-or-restart ssh.service
}

check_name() {
  [[ "$1" =~ ^[a-z][a-z0-9_-]{0,30}$ ]] || die "Name: Kleinbuchstabe zuerst, dann Kleinbuchstaben, Ziffern, - und _"
}

# Eine Zeile eines öffentlichen Schlüssels der Typen, die sshd hier annimmt.
check_ssh_key() {
  local key="$1"
  [ "$(wc -l <<< "$key")" -eq 1 ] || die "--ssh: genau eine Zeile aus der .pub-Datei"
  if [[ "$key" =~ ^(sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com)\ [A-Za-z0-9+/=]+(\ .*)?$ ]]; then
    return
  fi
  [[ "$key" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+(\ .*)?$ ]] ||
    die "kein ed25519- oder FIDO2-Schlüssel (ssh-keygen -t ed25519 bzw. -t ed25519-sk), Zeile aus der .pub-Datei"
  grep -qE '^PubkeyAcceptedAlgorithms (.*,)?ssh-ed25519(,|$)' "$SSHD_CONF" ||
    die "dieser Server nimmt nur FIDO2-Schlüssel an (ssh-keygen -t ed25519-sk)"
}

add_key() {
  local name="$1" key="$2" home file
  home="$(getent passwd "$name" | cut -d: -f6)"
  file="$home/.ssh/authorized_keys"
  install -d -m 700 -o "$name" -g "$name" "$home/.ssh"
  touch "$file"
  grep -qxF "$key" "$file" || printf '%s\n' "$key" >> "$file"
  chown "$name:$name" "$file"
  chmod 600 "$file"
}

sudoers_file() { echo "$SUDOERS_DIR/91-einsatz-$1"; }

cmd_hinzufuegen() {
  local name="${1:-}" ssh_key="" wg_key="" device=""
  [ -n "$name" ] || die "Name fehlt: hinzufuegen NAME --ssh SCHLÜSSEL"
  shift
  while [ $# -gt 0 ]; do
    case "$1" in
      --ssh) ssh_key="${2:?}"; shift 2 ;;
      --wireguard) wg_key="${2:?}"; shift 2 ;;
      --geraet) device="${2:?}"; shift 2 ;;
      *) die "unbekannte Option $1" ;;
    esac
  done
  check_name "$name"
  [ -n "$ssh_key" ] || die "--ssh fehlt (Zeile aus der .pub-Datei der Person)"
  [ -f "$SSHD_CONF" ] && [ -n "$(first_user)" ] || die "keine AllowUsers-Zeile in $SSHD_CONF (erst server-einrichten.sh)"
  check_ssh_key "$ssh_key"
  device="${device:-$name}"
  if [ -n "$wg_key" ]; then
    [ -f "$WG_SCRIPT" ] || die "$WG_SCRIPT fehlt"
    [ ! -f "$PEER_DIR/$device" ] || die "WireGuard-Gerät $device gibt es schon (--geraet ANDERER-NAME)"
  fi

  if id "$name" >/dev/null 2>&1; then
    # Nur ein früher gesperrter Admin darf wiederkommen, kein Systemkonto.
    [ "$(id -u "$name")" -ge 1000 ] || die "$name ist ein Systemkonto"
    say "Login $name gibt es schon, wird wieder freigeschaltet"
    usermod --expiredate "" "$name"
  else
    say "Login $name (ohne Passwort)"
    adduser --disabled-password --gecos "" "$name" >/dev/null
  fi
  add_key "$name" "$ssh_key"

  say "SSH: $name in AllowUsers"
  local users
  mapfile -t users < <(allow_users)
  grep -qx "$name" < <(printf '%s\n' "${users[@]}") || users+=("$name")
  write_allow_users "${users[@]}"

  say "sudo ohne Passwort (geschützt durch Schlüssel und Passphrase)"
  local sudoers
  sudoers="$(sudoers_file "$name")"
  echo "$name ALL=(ALL) NOPASSWD:ALL" > "$sudoers"
  chmod 440 "$sudoers"
  visudo -cqf "$sudoers" || { rm -f "$sudoers"; die "sudoers-Datei ungültig"; }

  if [ -n "$wg_key" ]; then
    say "WireGuard-Gerät $device"
    bash "$WG_SCRIPT" peer "$device" --pubkey "$wg_key" --nutzer "$name"
  fi

  local target="" via=""
  if [ -n "$(allow_suffix)" ]; then
    target="$(sed -n 's#^Address *= *\([0-9.]*\)/24.*#\1#p' "$WG_CONF" 2>/dev/null || true)"
    via=" (WireGuard an)"
  fi
  cat <<EOF

Fertig. $name meldet sich so an$via:
  ssh $name@${target:-<Adresse des Servers>}
und prüft sudo mit: sudo -v && echo ok
Sperren: sudo bash $SELF entfernen $name
EOF
}

cmd_schluessel() {
  local name="${1:?Name fehlt: schluessel NAME SCHLÜSSEL}" key="${2:?Schlüssel fehlt}"
  id "$name" >/dev/null 2>&1 || die "Login $name gibt es nicht"
  allow_users | grep -qx "$name" || die "$name hat keinen SSH-Zugang (erst hinzufuegen)"
  check_ssh_key "$key"
  add_key "$name" "$key"
  echo "Schlüssel für $name eingetragen."
}

cmd_entfernen() {
  local name="${1:?Name fehlt: entfernen NAME}" users=() u f
  check_name "$name"
  [ "$name" != "$(first_user)" ] ||
    die "$name ist der erste Login aus server-einrichten.sh; der bleibt (sonst server-einrichten.sh --nutzer ANDERER)"
  [ "$name" != "${SUDO_USER:-}" ] || die "dich selbst sperrst du besser von einem anderen Login aus"

  say "SSH: $name aus AllowUsers"
  while read -r u; do [ "$u" = "$name" ] || users+=("$u"); done < <(allow_users)
  write_allow_users "${users[@]}"

  say "sudo weg, Konto sperren, Sitzungen beenden"
  rm -f "$(sudoers_file "$name")"
  if id "$name" >/dev/null 2>&1; then
    usermod --lock --expiredate 1 "$name"
    pkill -KILL -u "$name" 2>/dev/null || true
  fi

  if [ -d "$PEER_DIR" ]; then
    for f in "$PEER_DIR/$name" "$PEER_DIR/$name"-*; do
      [ -f "$f" ] || continue
      say "WireGuard-Gerät $(basename "$f")"
      bash "$WG_SCRIPT" peer-entfernen "$(basename "$f")"
    done
  fi
  echo
  echo "$name ist gesperrt. Home-Verzeichnis löschen, wenn nicht mehr gebraucht:"
  echo "  deluser --remove-home $name"
}

cmd_liste() {
  local u home keys sudo devices f
  while read -r u; do
    home="$(getent passwd "$u" | cut -d: -f6 || true)"
    keys=0
    [ -n "$home" ] && [ -f "$home/.ssh/authorized_keys" ] && keys="$(grep -c . "$home/.ssh/authorized_keys" || true)"
    sudo=nein
    { [ -f "$(sudoers_file "$u")" ] || grep -qs "^$u ALL=" "$SUDOERS_DIR/90-einsatz"; } && sudo=ja
    devices=""
    if [ -d "$PEER_DIR" ]; then
      for f in "$PEER_DIR/$u" "$PEER_DIR/$u"-*; do [ -f "$f" ] && devices="$devices $(basename "$f")"; done
    fi
    printf '%-16s sudo: %-4s SSH-Schlüssel: %-2s WireGuard:%s\n' "$u" "$sudo" "$keys" "${devices:- -}"
  done < <(allow_users)
  [ ! -d "$PEER_DIR" ] || echo "Alle WireGuard-Geräte: bash $WG_SCRIPT peers"
}

case "${1:-}" in
  -h | --help | "") sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
esac
[ "$(id -u)" -eq 0 ] || die "bitte als root aufrufen (sudo)"

case "$1" in
  hinzufuegen) shift; cmd_hinzufuegen "$@" ;;
  schluessel) shift; cmd_schluessel "$@" ;;
  entfernen) shift; cmd_entfernen "$@" ;;
  liste) cmd_liste ;;
  *) die "unbekannter Aufruf $1 (--help zeigt alle)" ;;
esac
