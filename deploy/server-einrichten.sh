#!/usr/bin/env bash
# Richtet einen frischen Server (Ubuntu 24.04 oder 26.04, z. B. Hetzner Cloud) für
# Einsatz ein. Einmal als root aus dem geklonten Repository aufrufen:
#
#   git clone https://github.com/andr-vog/einsatz.git /opt/einsatz
#   bash /opt/einsatz/deploy/server-einrichten.sh --domain lage.example.org --nutzer andreas
#
# Was es tut:
#   System   Updates, automatische Sicherheitsupdates, Zeitzone, Swap,
#            Firewall (ufw), Docker aus dem Docker-Repository mit
#            Log-Rotation, Docker-Netze der App.
#   SSH      Anmeldung nur noch als --nutzer (sudo ohne Passwort) und nur mit
#            ed25519-Schlüssel (ssh-keygen -t ed25519, mit Passphrase) oder
#            FIDO2-Schlüssel (-t ed25519-sk), kein Passwort, kein root. Die
#            Schlüssel kommen aus /root/.ssh/authorized_keys (dort legt
#            Hetzner den Schlüssel aus der Konsole ab) und aus dem
#            authorized_keys des Nutzers. Ohne passenden Schlüssel bricht das
#            Script ab, statt dich auszusperren.
#   Dateien  /opt/infra (Postgres mit TLS, Caddy), die Passwörter der drei
#            Datenbank-Rollen, ein Zertifikat für die Datenbank, PROXY_SECRET
#            und AUTH_ENCRYPTION_KEY, dazu /opt/einsatz/.env. Alle Geheimnisse
#            stehen danach zusätzlich in /root/einsatz-geheimnisse.txt: in den
#            Passwort-Manager übernehmen, dann die Datei löschen.
#   Sicherung  stündlich per cron (/etc/cron.d/einsatz-sicherung).
#   Updates  Update-Dienst für Updates aus dem Admin
#            (deploy/update-dienst-einrichten.sh, systemd).
#
# SSH nur über WireGuard: danach deploy/wireguard-einrichten.sh. Ein erneuter
# Lauf dieses Scripts behält das bei.
#
# Erneut aufrufen ist harmlos: Vorhandene .env-Dateien, Zertifikate,
# compose.yaml und Caddyfile in /opt/infra bleiben, wie sie sind.
#
# Optionen:
#   --domain NAME    Domain der App (Pflicht beim ersten Lauf)
#   --nutzer NAME    Login-Nutzer für SSH (Pflicht, außer mit --nur-dateien)
#   --admin NAME     Benutzername des ersten Admins der App (Standard: admin)
#   --ssh-von CIDR   SSH nur von dieser Adresse oder diesem Netz erlauben
#   --nur-fido2      nur FIDO2-Schlüssel (Hardware-Schlüssel) zulassen
#   --nur-dateien    nur /opt/infra und .env anlegen, das System nicht anfassen
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INFRA_DIR="${INFRA_DIR:-/opt/infra}"
SECRETS_FILE="${SECRETS_FILE:-/root/einsatz-geheimnisse.txt}"

DOMAIN=""
LOGIN_USER=""
ADMIN_USER="admin"
SSH_FROM=""
FIDO2_ONLY=0
FILES_ONLY=0

say() { printf '\n==> %s\n' "$*"; }
die() { printf 'Fehler: %s\n' "$*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="${2:?}"; shift 2 ;;
    --nutzer) LOGIN_USER="${2:?}"; shift 2 ;;
    --admin) ADMIN_USER="${2:?}"; shift 2 ;;
    --ssh-von) SSH_FROM="${2:?}"; shift 2 ;;
    --nur-fido2) FIDO2_ONLY=1; shift ;;
    --nur-dateien) FILES_ONLY=1; shift ;;
    -h | --help) sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 0 ;;
    *) die "unbekannte Option $1 (--help zeigt alle)" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "bitte als root aufrufen"
[ -f "$APP_DIR/compose.prod.yaml" ] || die "$APP_DIR ist kein Einsatz-Repository"
if [ "$FILES_ONLY" -eq 0 ]; then
  [ -n "$LOGIN_USER" ] || die "--nutzer fehlt"
  [[ "$LOGIN_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || die "--nutzer: nur Kleinbuchstaben, Ziffern, - und _"
  grep -qE '^VERSION_ID="(24|26)\.04"' /etc/os-release || die "gedacht für Ubuntu 24.04 oder 26.04"
fi
if [ -n "$DOMAIN" ]; then
  [[ "$DOMAIN" =~ ^[a-z0-9.-]+$ ]] || die "--domain: nur Kleinbuchstaben, Ziffern, Punkt und -"
fi

# ---------------------------------------------------------------- System ---

FIDO2_TYPES='sk-ssh-ed25519@openssh.com|sk-ecdsa-sha2-nistp256@openssh.com'
FIDO2_ALGORITHMS='sk-ssh-ed25519@openssh.com,sk-ssh-ed25519-cert-v01@openssh.com,sk-ecdsa-sha2-nistp256@openssh.com,sk-ecdsa-sha2-nistp256-cert-v01@openssh.com'

collect_ssh_keys() {
  local files=(/root/.ssh/authorized_keys "/home/$LOGIN_USER/.ssh/authorized_keys")
  local pattern="$FIDO2_TYPES"
  [ "$FIDO2_ONLY" -eq 1 ] || pattern="$pattern|ssh-ed25519"
  # Nur Schlüssel der erlaubten Typen, ohne Optionen davor: cloud-init setzt
  # vor die Schlüssel von root mitunter ein command="…", das jede Anmeldung
  # sofort beendet.
  cat "${files[@]}" 2>/dev/null | grep -oE "(^|[[:space:]])($pattern) [A-Za-z0-9+/=]+( .*)?$" |
    sed -E 's/^[[:space:]]+//' | sort -u || true
}

setup_system() {
  local keys
  keys="$(collect_ssh_keys)"
  if [ -z "$keys" ]; then
    die "kein passender SSH-Schlüssel gefunden.
Auf deinem Rechner erzeugen, mit Passphrase:
  ssh-keygen -t ed25519            (mit Hardware-Schlüssel: -t ed25519-sk)
und die Zeile aus der .pub-Datei in /root/.ssh/authorized_keys eintragen.
Dann erneut aufrufen."
  fi

  say "Pakete aktualisieren"
  export DEBIAN_FRONTEND=noninteractive
  local apt_opts=(-y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold)
  apt-get update -q
  apt-get "${apt_opts[@]}" full-upgrade
  apt-get "${apt_opts[@]}" install ca-certificates curl git openssl ufw unattended-upgrades restic

  say "Automatische Sicherheitsupdates (ohne automatischen Neustart)"
  cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
  cat > /etc/apt/apt.conf.d/52einsatz-unattended <<'EOF'
// Neustart von Hand beim monatlichen Update, nie mitten in einem Einsatz:
// steht /var/run/reboot-required, ist einer fällig.
Unattended-Upgrade::Automatic-Reboot "false";
Unattended-Upgrade::Remove-Unused-Kernel-Packages "true";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
EOF

  timedatectl set-timezone Europe/Berlin || true

  if [ -z "$(swapon --show --noheadings)" ]; then
    say "2 GB Swap für den Build der App"
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
    swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  fi

  say "Login-Nutzer $LOGIN_USER"
  id "$LOGIN_USER" >/dev/null 2>&1 || adduser --disabled-password --gecos "" "$LOGIN_USER"
  install -d -m 700 -o "$LOGIN_USER" -g "$LOGIN_USER" "/home/$LOGIN_USER/.ssh"
  printf '%s\n' "$keys" > "/home/$LOGIN_USER/.ssh/authorized_keys"
  chown "$LOGIN_USER:$LOGIN_USER" "/home/$LOGIN_USER/.ssh/authorized_keys"
  chmod 600 "/home/$LOGIN_USER/.ssh/authorized_keys"
  # Kein Passwort am Konto, darum sudo ohne Passwort; geschützt ist der
  # Zugang durch den SSH-Schlüssel und seine Passphrase.
  echo "$LOGIN_USER ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/90-einsatz
  chmod 440 /etc/sudoers.d/90-einsatz
  visudo -cqf /etc/sudoers.d/90-einsatz

  say "SSH härten"
  # Mit deploy/wireguard-einrichten.sh abgeschlossen: SSH nur aus dem Netz
  # von wg0, ein erneuter Lauf darf das nicht wieder öffnen.
  local wg_marker=/etc/einsatz/ssh-nur-wireguard wg_net="" wg_port=""
  if [ -f "$wg_marker" ]; then
    wg_net="$(sed -n 's#^NETZ=##p' "$wg_marker")"
    wg_port="$(sed -n 's#^PORT=##p' "$wg_marker")"
  elif [ -f /etc/wireguard/wg0.conf ]; then
    wg_port="$(sed -n 's#^ListenPort *= *\([0-9]*\).*#\1#p' /etc/wireguard/wg0.conf)"
  fi
  # Weitere Admins (deploy/server-admin.sh) bleiben in AllowUsers.
  local allow="" u
  for u in "$LOGIN_USER" $( [ -f /etc/ssh/sshd_config.d/00-einsatz.conf ] &&
    sed -n 's#^AllowUsers ##p' /etc/ssh/sshd_config.d/00-einsatz.conf | head -n1 | tr ' ' '\n' |
    sed 's#@.*##' | grep -vx "$LOGIN_USER" || true); do
    allow="$allow $u${wg_net:+@$wg_net}"
  done
  local algorithms="$FIDO2_ALGORITHMS"
  [ "$FIDO2_ONLY" -eq 1 ] || algorithms="ssh-ed25519,ssh-ed25519-cert-v01@openssh.com,$algorithms"
  # 00-…: sshd nimmt den ersten Wert, also gilt diese Datei vor der von
  # cloud-init (50-cloud-init.conf, die Passwörter erlauben kann).
  cat > /etc/ssh/sshd_config.d/00-einsatz.conf <<EOF
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
AuthenticationMethods publickey
PubkeyAcceptedAlgorithms $algorithms
AllowUsers${allow}
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
AllowAgentForwarding no
EOF
  sshd -t
  systemctl reload-or-restart ssh.service

  say "Firewall"
  ufw --force reset >/dev/null
  ufw default deny incoming
  ufw default allow outgoing
  if [ -n "$wg_port" ]; then
    ufw allow "$wg_port/udp" comment 'WireGuard'
    ufw allow in on wg0 to any port 22 proto tcp comment 'SSH über WireGuard'
  fi
  if [ -n "$wg_net" ]; then
    : # SSH nur über wg0 (siehe oben)
  elif [ -n "$SSH_FROM" ]; then
    ufw allow from "$SSH_FROM" to any port 22 proto tcp
  else
    ufw allow 22/tcp
  fi
  # Ports, die Docker veröffentlicht (hier nur Caddy: 80, 443), umgehen ufw.
  # Die Firewall in der Hetzner-Konsole wirkt davor und gilt auch für sie.
  ufw allow 80/tcp
  ufw allow 443/tcp
  ufw allow 443/udp
  ufw --force enable

  say "Docker"
  if ! command -v docker >/dev/null; then
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    # shellcheck disable=SC1091
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
      > /etc/apt/sources.list.d/docker.list
    apt-get update -q
    apt-get "${apt_opts[@]}" install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  fi
  # Logs begrenzen; live-restore lässt die Container bei einem Update von
  # Docker weiterlaufen.
  cat > /etc/docker/daemon.json <<'EOF'
{
  "log-driver": "local",
  "log-opts": { "max-size": "10m", "max-file": "5" },
  "live-restore": true
}
EOF
  systemctl restart docker

  say "Stündliche Sicherung"
  cat > /etc/cron.d/einsatz-sicherung <<EOF
# Sicherung der App (Datenbank und Uploads, verschlüsselt), siehe README.
17 * * * * root cd $APP_DIR && docker compose -f compose.prod.yaml run --rm -T backup >> /var/log/einsatz-backup.log 2>&1
EOF
  cat > /etc/logrotate.d/einsatz-backup <<'EOF'
/var/log/einsatz-backup.log {
  monthly
  rotate 6
  compress
  missingok
  notifempty
}
EOF
}

# --------------------------------------------------------------- Dateien ---

secret() { openssl rand -hex "${1:-24}"; }

create_networks() {
  command -v docker >/dev/null || return 0
  for net in database_network service_network traccar_network; do
    docker network inspect "$net" >/dev/null 2>&1 || docker network create "$net" >/dev/null
  done
}

setup_files() {
  local infra_env="$INFRA_DIR/.env" app_env="$APP_DIR/.env"
  local new_secrets=0

  say "Postgres und Caddy in $INFRA_DIR"
  install -d -m 755 "$INFRA_DIR" "$INFRA_DIR/initdb" "$INFRA_DIR/sites"
  # Eigene Änderungen bleiben bei einem erneuten Aufruf erhalten: kopiert
  # wird nur, was noch fehlt. Weitere Sites (Traccar: deploy/traccar.sh)
  # gehören nach sites/.
  for file in compose.yaml Caddyfile; do
    [ -f "$INFRA_DIR/$file" ] || install -m 644 "$APP_DIR/deploy/infra/$file" "$INFRA_DIR/$file"
  done
  install -m 755 "$APP_DIR/deploy/infra/initdb/10-rollen.sh" "$INFRA_DIR/initdb/10-rollen.sh"

  if [ ! -f "$infra_env" ]; then
    [ -n "$DOMAIN" ] || die "--domain fehlt"
    umask 077
    cat > "$infra_env" <<EOF
DOMAIN=$DOMAIN
POSTGRES_PASSWORD=$(secret)
APP_DB_PASSWORD=$(secret)
PATIENT_DB_PASSWORD=$(secret)
PROXY_SECRET=$(secret 32)
EOF
    umask 022
    new_secrets=1
  fi
  # shellcheck disable=SC1090
  . "$infra_env"

  if [ ! -f "$INFRA_DIR/pg-tls/server.crt" ]; then
    say "Zertifikat für die Datenbank (eigene CA, 10 Jahre)"
    local tls="$INFRA_DIR/pg-tls"
    install -d -m 755 "$tls"
    (
      cd "$tls"
      openssl req -new -x509 -days 3650 -nodes -subj "/CN=Einsatz DB CA" \
        -keyout ca.key -out ca.crt 2>/dev/null
      openssl req -new -nodes -subj "/CN=db" -keyout server.key -out server.csr 2>/dev/null
      printf 'subjectAltName=DNS:db\n' > ext.cnf
      openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
        -days 3650 -extfile ext.cnf -out server.crt 2>/dev/null
      # Der Schlüssel der CA wird nicht mehr gebraucht: Für ein neues
      # Zertifikat pg-tls löschen und das Script erneut aufrufen.
      rm -f ca.key ca.srl server.csr ext.cnf
      # 999 = Nutzer postgres im Image postgres:18
      chown 999:999 server.key server.crt
      chmod 600 server.key
    )
  fi
  install -d -m 755 "$APP_DIR/db-ca"
  install -m 644 "$INFRA_DIR/pg-tls/ca.crt" "$APP_DIR/db-ca/ca.crt"

  if [ ! -f "$app_env" ]; then
    say "$app_env"
    local tls_opts="sslmode=verify-full&sslrootcert=/etc/einsatz/db-ca/ca.crt"
    local auth_key admin_pw
    auth_key="$(openssl rand -base64 32)"
    admin_pw="$(secret 12)"
    umask 077
    cat > "$app_env" <<EOF
# Erzeugt von deploy/server-einrichten.sh; Bedeutung siehe .env.example.
DATABASE_URL=postgres://einsatz_app:$APP_DB_PASSWORD@db:5432/einsatz?$tls_opts
MIGRATION_DATABASE_URL=postgres://einsatz:$POSTGRES_PASSWORD@db:5432/einsatz?$tls_opts
# Patientenprotokoll erst nach Klärung mit dem Datenschutzbeauftragten
# einschalten, mit deploy/patientenprotokoll-einschalten.sh (prüft TLS und
# die externe Sicherung der Schlüssel). Dann gilt der zweite Faktor für alle.
#PATIENT_DATABASE_URL=postgres://einsatz_patient:$PATIENT_DB_PASSWORD@db:5432/einsatz?$tls_opts

# Erster Admin; die erste Anmeldung verlangt ein neues Passwort. Danach
# ADMIN_PASSWORD hier löschen.
ADMIN_USERNAME=$ADMIN_USER
ADMIN_PASSWORD=$admin_pw

# UNBEDINGT im Passwort-Manager sichern: ohne ihn keine Wiederherstellung
# der Sicherungen und keine Zwei-Faktor-Anmeldung.
AUTH_ENCRYPTION_KEY=$auth_key
TOTP_ISSUER=Einsatz
WEBAUTHN_RP_ID=$DOMAIN
PROXY_SECRET=$PROXY_SECRET
BACKUP_KEEP=48

W3W_API_KEY=
TRACCAR_URL=
TRACCAR_TOKEN=
TRACCAR_USER=
TRACCAR_PASSWORD=
TRACCAR_ALLOW_HTTP=
WEBAUTHN_ORIGINS=
EOF
    umask 022
    new_secrets=1
  fi

  create_networks

  if [ "$new_secrets" -eq 1 ]; then
    umask 077
    {
      echo "Einsatz auf $DOMAIN, erzeugt $(date '+%Y-%m-%d %H:%M')"
      echo "In den Passwort-Manager übernehmen, dann diese Datei löschen."
      echo
      echo "== $infra_env"
      cat "$infra_env"
      echo
      echo "== $app_env"
      grep -E '^(ADMIN_|AUTH_ENCRYPTION_KEY|PROXY_SECRET)' "$app_env"
    } > "$SECRETS_FILE"
    umask 022
  fi
}

# ---------------------------------------------------------------- Ablauf ---

[ "$FILES_ONLY" -eq 1 ] || setup_system
setup_files
if [ "$FILES_ONLY" -eq 0 ]; then
  say "Update-Dienst (Updates aus dem Admin)"
  bash "$APP_DIR/deploy/update-dienst-einrichten.sh"
fi

say "Fertig"
if [ "$FILES_ONLY" -eq 0 ]; then
  echo "Zuerst in einem ZWEITEN Terminal prüfen, dass die Anmeldung klappt,"
  echo "bevor du dieses schließt: ssh $LOGIN_USER@<server-ip>"
fi
cat <<EOF
Nächste Schritte:
  1. Geheimnisse aus $SECRETS_FILE in den Passwort-Manager, Datei löschen.
  2. DNS: A-Eintrag ${DOMAIN:-<domain>} auf die IP dieses Servers.
  3. Starten:
       cd $INFRA_DIR && docker compose up -d
       cd $APP_DIR && docker compose -f compose.prod.yaml build
       docker compose -f compose.prod.yaml up -d --wait
  4. Externe Sicherung auf eine Hetzner Storage Box:
       bash $APP_DIR/deploy/extern-sichern.sh einrichten --storagebox u…
EOF
