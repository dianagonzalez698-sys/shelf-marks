#!/usr/bin/env bash
# Put the current journal live on dianaslitpicks.com.
#
# Press "Publish my changes" in Settings first -- that drops a publish file in
# Downloads. This picks up the newest one, lifts the pictures out into
# compressed files, writes the public copy of the journal, and pushes.
#
#   ./tools/publish.sh            and it will ask before pushing
#   ./tools/publish.sh --yes      no questions
#   ./tools/publish.sh <file>     a specific publish file

set -euo pipefail

cd "$(dirname "$0")/.."
REPO="$PWD"
BRANCH="main"          # the branch GitHub Pages serves
ASSUME_YES=0
ALLOW_COUNT_REDUCTION=0
BACKUP=""

for arg in "$@"; do
  case "$arg" in
    --yes|-y) ASSUME_YES=1 ;;
    --allow-count-reduction) ALLOW_COUNT_REDUCTION=1 ;;
    *) BACKUP="$arg" ;;
  esac
done

if [[ -z "$BACKUP" ]]; then
  # Newest export wins; the app always names them shelf-marks-<date>.json.
  BACKUP="$(/bin/ls -t "$HOME"/Downloads/shelf-marks-*.json 2>/dev/null | head -1 || true)"
fi

if [[ -z "$BACKUP" || ! -f "$BACKUP" ]]; then
  echo "No publish file found in ~/Downloads."
  echo "Open your private Studio at http://localhost:47321, go to Settings -> Publish my changes, then run this again."
  exit 1
fi

if [[ "$(git branch --show-current)" != "$BRANCH" ]]; then
  echo "Switch to main before using the routine publisher. For the first launch use the separate preview workflow."; exit 1
fi
if ! git diff --cached --quiet; then
  echo "Unrelated changes are staged. Unstage them before publishing."; exit 1
fi
git fetch -q origin main
if [[ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]]; then
  echo "Local main and GitHub main differ. Sync them before publishing; nothing was pushed."
  exit 1
fi

echo "Publishing from: $BACKUP"
echo "           made: $(date -r "$BACKUP" '+%b %-d, %Y at %-l:%M %p')"
echo

# A publish file older than the one already live is almost always the wrong
# file -- a stale download sitting in the folder. Say so rather than quietly
# replacing the site with yesterday's journal.
if [[ -f data/published.json ]]; then
  LIVE_STAMP="$(python3 -c "import json;print(json.load(open('data/published.json')).get('exportedAt') or '')" 2>/dev/null || true)"
  NEW_STAMP="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1])).get("exportedAt") or "")' "$BACKUP" 2>/dev/null || true)"
  if [[ -n "$LIVE_STAMP" && -n "$NEW_STAMP" && "$NEW_STAMP" < "$LIVE_STAMP" ]]; then
    echo "WARNING this file was exported BEFORE the copy already published:"
    echo "  already live: $LIVE_STAMP"
    echo "  this file:    $NEW_STAMP"
    if [[ "$ASSUME_YES" -eq 1 ]]; then
      echo "Stopped: refusing to overwrite newer published content automatically."; exit 1
    else
      read -r -p "Publish it anyway, replacing newer content? [y/N] " reply
      [[ "$reply" == [yY]* ]] || { echo "Stopped. Nothing changed."; exit 1; }
    fi
  fi
fi

PUBLISH_ARGS=()
if [[ "$ALLOW_COUNT_REDUCTION" -eq 1 ]]; then
  PUBLISH_ARGS+=(--allow-count-reduction)
fi
python3 tools/publish-data.py "$BACKUP" --repo "$REPO" "${PUBLISH_ARGS[@]}"
echo

if [[ -z "$(git status --porcelain -- data/published.json data/published-theme.css assets/published)" ]]; then
  echo "The published copy already matches that file. Nothing to push."
  exit 0
fi

echo "Changes to publish:"
git add -A -- data/published.json data/published-theme.css assets/published
git diff --cached --stat -- data assets/published | tail -5
echo

if [[ "$ASSUME_YES" -ne 1 ]]; then
  read -r -p "Push this live to dianaslitpicks.com? [y/N] " reply
  [[ "$reply" == [yY]* ]] || { echo "Stopped. Your files are staged but nothing was pushed."; exit 1; }
fi

git commit -q -m "Publish journal content $(date '+%Y-%m-%d %H:%M')" -- data/published.json data/published-theme.css assets/published
git push -q origin "HEAD:$BRANCH"

echo
echo "Pushed. dianaslitpicks.com updates in a minute or two."
echo "Check it in a private window to see it the way a visitor does."
