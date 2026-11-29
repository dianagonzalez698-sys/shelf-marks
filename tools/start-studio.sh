#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
read -r -s -p "Choose your private Studio password (12+ characters): " LIT_STUDIO_PASSWORD
printf '\n'
export LIT_STUDIO_PASSWORD
exec node tools/dev-server.mjs 47321 --studio
