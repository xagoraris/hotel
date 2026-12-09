#!/usr/bin/env bash
# Δοκιμή βλάβης χωρίς να βγάλεις καλώδιο:  ./drill.sh on  (σαν να μην υπάρχει internet)  ·  ./drill.sh off
set -euo pipefail
cd "$(dirname "$0")"
case "${1:-}" in
  on)  docker compose exec -T agent touch /data/force-offline; echo "Δοκιμή βλάβης: ΧΩΡΙΣ internet (σε ~10'' ο server αναλαμβάνει)";;
  off) docker compose exec -T agent rm -f /data/force-offline; echo "Δοκιμή βλάβης: τέλος (σε ~10'' συγχρονίζει με το cloud)";;
  *)   echo "Χρήση: $0 on|off"; exit 1;;
esac
