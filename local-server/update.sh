#!/usr/bin/env bash
# Ενημέρωση του λογισμικού του τοπικού server (η εφαρμογή HTML ενημερώνεται μόνη της).
set -euo pipefail
cd "$(dirname "$0")"
git -C .. pull --ff-only
docker compose up -d --build
docker compose ps
