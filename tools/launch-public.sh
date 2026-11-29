#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
BACKUP="${1:-$HOME/Downloads/shelf-marks-2026-11-28.json}"
[[ "$(git branch --show-current)" == main ]] || { echo 'Not on main; stop.'; exit 1; }
git diff --cached --quiet || { echo 'Staged files detected; stop.'; exit 1; }
git fetch -q origin main
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || { echo 'Local and remote main differ; stop.'; exit 1; }
# Never stage the earlier unfiltered output: regenerate from the private backup.
python3 tools/publish-data.py "$BACKUP" --repo "$PWD"
# Only these code files and the filtered output are eligible for this first launch.
git add -- css/styles.css index.html js/app.js js/canvas.js js/edit-page.js js/layout.js js/published.js js/sections.js js/state.js js/store.js js/theme.js js/ui.js js/view-book-detail.js js/view-book.js js/view-bookmarks.js js/view-challenges.js js/view-home.js js/view-layout.js js/view-settings.js sw.js tools/dev-server.mjs tools/launch-public.sh tools/prepare-public-preview.sh tools/publish-data.py tools/publish.sh tools/start-studio.sh
git add -A -- data/published.json data/published-theme.css assets/published
git diff --cached --stat
printf '\nOnly launch code and filtered public assets are staged. Review the list above.\n'
read -r -p 'Have you verified the public preview and private Studio, and reviewed public content? Type LAUNCH to publish: ' reply
if [[ "$reply" != LAUNCH ]]; then
  git reset -q HEAD -- .
  echo 'Stopped and unstaged. Nothing pushed.'
  exit 1
fi
git commit -m "Launch read-only public journal with private owner studio"
git push origin main
printf '\nLaunch pushed. Check GitHub Pages deployment, then the public site in an incognito window.\n'
