#!/usr/bin/env bash
# Downloads the finished build made by GitHub (".github/workflows/hosting-build.yml") into .next, after checking
# it was built from exactly the code on this server. Then restart the app (Setup Node.js App → Restart).
set -euo pipefail
cd "$(dirname "$0")/.."
REPO="nexuscodings8/firstflight-system"
URL="https://github.com/$REPO/releases/download/hosting-build/next-build.tar.gz"
# If the repository is private, a read-only GitHub token saved in ~/.ff-github-token (mode 600) is used.
TOKEN_FILE="$HOME/.ff-github-token"
HERE=$(git rev-parse HEAD)
echo "Code on this server: ${HERE:0:7}"
umask 077
if [ -s "$TOKEN_FILE" ]; then
  TOKEN=$(tr -d '[:space:]' < "$TOKEN_FILE")
  ASSET=$(curl -fsSL -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" "https://api.github.com/repos/$REPO/releases/tags/hosting-build" \
    | grep -o '"url": *"https://api.github.com/repos/[^"]*/releases/assets/[0-9]*"' | head -1 | sed 's/.*"\(https[^"]*\)"/\1/')
  [ -n "$ASSET" ] || { echo "Couldn't find the build on GitHub with the saved token."; exit 1; }
  curl -fsSL -H "Authorization: Bearer $TOKEN" -H "Accept: application/octet-stream" -o /tmp/ff-next-build.tgz "$ASSET"
else
  curl -fsSL -o /tmp/ff-next-build.tgz "$URL"
fi
rm -rf .next.new && mkdir .next.new
tar -xzf /tmp/ff-next-build.tgz -C .next.new
rm -f /tmp/ff-next-build.tgz
BUILT=$(cat .next.new/BUILD_COMMIT)
if [ "$BUILT" != "$HERE" ]; then
  rm -rf .next.new
  echo "The published build is for commit ${BUILT:0:7}, not ${HERE:0:7}. Wait until GitHub finishes building (a few minutes after a change), then run this again."
  exit 1
fi
rm -rf .next.old
[ -d .next ] && mv .next .next.old
mv .next.new .next
rm -rf .next.old
mkdir -p tmp && touch tmp/restart.txt  # asks Passenger to restart the app
echo "Build ${BUILT:0:7} installed. The app restarts on its next request."
