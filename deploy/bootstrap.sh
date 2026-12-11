#!/usr/bin/env bash
# Nazzel - one-shot installer for a fresh Ubuntu 22.04/24.04 server (ARM64 or AMD64).
# Usage:  sudo bash deploy/bootstrap.sh
# Installs node 20, ffmpeg, yt-dlp (+curl_cffi), the app as a systemd service on
# 127.0.0.1:8090, and Caddy in front of it with a real Let's Encrypt certificate.
set -euo pipefail

APP_DIR=/opt/nazzel
SVC_USER=nazzel
PORT=8090
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

log() { printf '\n=== %s\n' "$*"; }

log "1/8 base packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends ca-certificates curl gnupg ffmpeg iptables

log "2/8 yt-dlp (official standalone build)"
case "$(uname -m)" in
  aarch64|arm64) YTDLP_ASSET=yt-dlp_linux_aarch64 ;;
  x86_64|amd64)  YTDLP_ASSET=yt-dlp_linux ;;
  *) echo "unsupported architecture: $(uname -m)" >&2; exit 1 ;;
esac
curl -fsSL -o /usr/local/bin/yt-dlp "https://github.com/yt-dlp/yt-dlp/releases/latest/download/$YTDLP_ASSET"
chmod +x /usr/local/bin/yt-dlp
yt-dlp --version
yt-dlp --list-impersonate-targets | grep -qi '^Chrome' && echo "impersonation: available" || echo "impersonation: NOT available (site still works, some platforms may not)"

log "3/8 node 20"
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v\([0-9]*\).*/\1/')" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y nodejs
fi
node -v

log "4/8 app files"
id -u "$SVC_USER" >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin "$SVC_USER"
mkdir -p "$APP_DIR"
cp "$SRC_DIR/server.js" "$SRC_DIR/package.json" "$APP_DIR/"
rm -rf "$APP_DIR/public"
cp -r "$SRC_DIR/public" "$APP_DIR/public"
if [ -f "$SRC_DIR/nazzel-src.zip" ]; then cp "$SRC_DIR/nazzel-src.zip" "$APP_DIR/nazzel-src.zip"; fi
rm -rf "$APP_DIR/deploy"; cp -r "$SRC_DIR/deploy" "$APP_DIR/deploy"; chmod +x "$APP_DIR"/deploy/*.sh
mkdir -p "$APP_DIR/data" "$APP_DIR/jobs"
chown -R "$SVC_USER:$SVC_USER" "$APP_DIR"

log "5/8 admin token"
if [ ! -f "$APP_DIR/.env" ]; then
  TOKEN="$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | cut -c1-40)"
  printf 'ADMIN_TOKEN=%s\n' "$TOKEN" > "$APP_DIR/.env"
  chmod 600 "$APP_DIR/.env"
  chown "$SVC_USER" "$APP_DIR/.env"
  echo "ADMIN_TOKEN=$TOKEN"
fi

log "6/8 systemd service"
cat > /etc/systemd/system/nazzel.service <<UNIT
[Unit]
Description=Nazzel video/audio downloader
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$SVC_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$APP_DIR/.env
Environment=PORT=$PORT
Environment=HOST=127.0.0.1
Environment=NODE_ENV=production
Environment=MAX_CONCURRENT=2
Environment=MAX_FILE_MB=800
Environment=JOB_TTL_MIN=20
Environment=YTDLP_BIN=/usr/local/bin/yt-dlp
ExecStart=/usr/bin/node $APP_DIR/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable nazzel
systemctl restart nazzel
sleep 2
curl -fsS "http://127.0.0.1:$PORT/healthz" || { echo " ! app did not answer; journalctl -u nazzel -n 40"; exit 1; }

log "7/8 firewall (open 80/443 for the public site)"
iptables -I INPUT 1 -p tcp --dport 80 -j ACCEPT
iptables -I INPUT 1 -p tcp --dport 443 -j ACCEPT
mkdir -p /etc/iptables
iptables-save > /etc/iptables/rules.v4
if ! dpkg -s iptables-persistent >/dev/null 2>&1; then
  echo iptables-persistent iptables-persistent/autosave_v4 boolean true | debconf-set-selections
  echo iptables-persistent iptables-persistent/autosave_v6 boolean true | debconf-set-selections
  apt-get install -y iptables-persistent
fi

log "8/8 Caddy with automatic HTTPS"
if ! command -v caddy >/dev/null 2>&1; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi
PUBIP="$(curl -fsS -4 https://api.ipify.org || curl -fsS -4 https://ifconfig.me)"
SITE="nazzel.${PUBIP//./-}.sslip.io"
cat > /etc/caddy/Caddyfile <<CADDY
$SITE {
	encode zstd gzip
	reverse_proxy 127.0.0.1:$PORT {
		flush_interval -1
	}
}
CADDY
systemctl enable caddy
systemctl restart caddy
sleep 8

log "maintenance: daily yt-dlp update with automatic rollback"
cp "$APP_DIR/deploy/nazzel-update-ytdlp.service" /etc/systemd/system/
cp "$APP_DIR/deploy/nazzel-update-ytdlp.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now nazzel-update-ytdlp.timer
mkdir -p /var/log/nazzel
echo "--- first smoke test (what this IP can reach right now) ---"
bash "$APP_DIR/deploy/smoke.sh" || echo "smoke: at least one platform is not reachable from this IP (see above)"

echo
echo "=============================================="
echo " Site:  https://$SITE"
echo " Admin: https://$SITE/admin"
echo " Admin token: see $APP_DIR/.env"
echo "=============================================="
curl -fsS --max-time 40 "https://$SITE/healthz" && echo " <- public HTTPS is answering" || echo " ! HTTPS not ready yet; check: journalctl -u caddy -n 50"
