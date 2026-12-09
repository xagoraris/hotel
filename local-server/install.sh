#!/usr/bin/env bash
# Εγκατάσταση τοπικού server Splendour σε Ubuntu Server 24.04.
# Χρήση (ως root):  curl -fsSL https://raw.githubusercontent.com/xagoraris/hotel/main/local-server/install.sh | sudo bash
set -euo pipefail
DIR=/opt/splendour
REPO=https://github.com/xagoraris/hotel.git

echo "== Splendour: εγκατάσταση τοπικού server =="
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl git openssl apcupsd
timedatectl set-timezone Europe/Athens || true

if ! command -v docker >/dev/null 2>&1; then
  echo "== Docker =="
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

mkdir -p "$DIR"
if [ -d "$DIR/repo/.git" ]; then git -C "$DIR/repo" pull --ff-only; else git clone --depth 1 "$REPO" "$DIR/repo"; fi
cd "$DIR/repo/local-server"

if [ ! -f .env ]; then
  echo
  read -r -s -p "Δώσε το SYNC_KEY (το μυστικό κλειδί του τοπικού server): " SYNC_KEY </dev/tty; echo
  [ -n "$SYNC_KEY" ] || { echo "Χωρίς SYNC_KEY δεν γίνεται συγχρονισμός."; exit 1; }
  rnd() { openssl rand -hex 24; }
  cat > .env <<ENV
CLOUD_URL=https://bkidixhhtuguuvykuxup.supabase.co
CLOUD_KEY=sb_publishable_BMo-0T3qsLUZ6f2_iI6s7g_cGwi-wFl
SYNC_KEY=$SYNC_KEY
POSTGRES_PASSWORD=$(rnd)
AUTHENTICATOR_PASSWORD=$(rnd)
LOCAL_JWT_SECRET=$(rnd)$(rnd)
HTTP_PORT=80
ENV
  chmod 600 .env
fi

# UPS (APC μέσω USB): σβήνει σωστά τον server αν τελειώνει η μπαταρία.
if [ -f /etc/apcupsd/apcupsd.conf ]; then
  sed -i 's/^UPSCABLE .*/UPSCABLE usb/; s/^UPSTYPE .*/UPSTYPE usb/; s/^DEVICE .*/DEVICE/' /etc/apcupsd/apcupsd.conf
  systemctl enable --now apcupsd || true
fi

echo "== Εκκίνηση =="
docker compose up -d --build

IP=$(hostname -I | awk '{print $1}')
echo
echo "Έτοιμο. Ο server ξεκινά και κάνει το πρώτο αντίγραφο από το cloud (1–2 λεπτά)."
echo "  Εφαρμογή:      http://$IP/"
echo "  Τηλεόραση:     http://$IP/tv.html"
echo "  Κατάσταση:     http://$IP/_local/status"
