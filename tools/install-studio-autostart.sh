#!/usr/bin/env bash
# Install a local-only, password-protected Studio service for this macOS user.
set -euo pipefail
[[ "$(uname -s)" == Darwin ]] || { echo "This installer requires macOS."; exit 1; }
ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
NODE="$(command -v node || true)"
[[ -n "$NODE" && -x "$NODE" ]] || { echo "Node.js must be available in your Terminal."; exit 1; }
LABEL=com.dianaslitpicks.studio
SUPPORT="$HOME/Library/Application Support/DianasLitPicks"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"
umask 077
mkdir -p "$SUPPORT" "$HOME/Library/LaunchAgents"
chmod 700 "$SUPPORT"
if [[ ! -s "$SUPPORT/password" ]]; then
  read -r -s -p "Enter your private Studio password (12+ characters): " PASSWORD
  printf '\n'
  [[ ${#PASSWORD} -ge 12 ]] || { echo "Password must be at least 12 characters."; exit 1; }
  printf '%s' "$PASSWORD" > "$SUPPORT/password"
  unset PASSWORD
fi
chmod 600 "$SUPPORT/password"
cat > "$SUPPORT/run-studio.sh" <<'RUNNER'
#!/bin/bash
set -euo pipefail
export LIT_STUDIO_PASSWORD="$(cat "$1/password")"
exec "$2" "$3/tools/dev-server.mjs" 47321 --studio
RUNNER
chmod 700 "$SUPPORT/run-studio.sh"
"$NODE" --input-type=commonjs - "$PLIST" "$LABEL" "$SUPPORT" "$NODE" "$ROOT" <<'JS'
const fs = require('node:fs');
const [file,label,support,node,root]=process.argv.slice(2);
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const str=s=>'<string>'+esc(s)+'</string>';
const args=['/bin/bash',support+'/run-studio.sh',support,node,root];
const xml='<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key>'+str(label)+'<key>ProgramArguments</key><array>'+args.map(str).join('')+'</array><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer><key>StandardOutPath</key>'+str(support+'/studio.log')+'<key>StandardErrorPath</key>'+str(support+'/studio-error.log')+'</dict></plist>';
fs.writeFileSync(file,xml,{mode:0o600});
JS
plutil -lint "$PLIST"
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
launchctl enable "$DOMAIN/$LABEL"
launchctl bootstrap "$DOMAIN" "$PLIST"
for i in {1..15}; do
  if [[ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:47321/__owner_studio || true)" == 401 ]]; then
    echo "Private Studio is responding. It will start at login."
    open 'http://localhost:47321/#/settings'
    exit 0
  fi
  sleep 1
done
echo "Service installed but Studio did not respond as expected. Check $SUPPORT/studio-error.log."
exit 1
