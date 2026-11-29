#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
BACKUP="${1:-$HOME/Downloads/shelf-marks-2026-11-28.json}"
if [[ ! -f "$BACKUP" ]]; then
  printf 'Private backup not found: %s\nSupply the full path as an argument.\n' "$BACKUP"
  exit 1
fi
if ! git diff --cached --quiet; then
  echo 'Some files are already staged. Stop and review git status before continuing.'
  exit 1
fi
python3 tools/publish-data.py "$BACKUP" --repo "$PWD"
printf '\nPublic preview: http://localhost:47322/#/\nYour source backup has not been edited. Nothing has been committed or pushed.\nPress Ctrl+C to stop the preview.\n\n'
exec node tools/dev-server.mjs 47322
