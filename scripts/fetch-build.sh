#!/usr/bin/env bash
# Downloads the finished build made by GitHub (".github/workflows/hosting-build.yml") into .next, after checking
# it was built from exactly the code on this server. Then restart the app (Setup Node.js App → Restart).
set -euo pipefail
cd "$(dirname "$0")/.."
URL="https://github.com/nexuscodings8/firstflight-system/releases/download/hosting-build/next-build.tar.gz"
HERE=$(git rev-parse HEAD)
echo "Code on this server: ${HERE:0:7}"
curl -fsSL -o /tmp/ff-next-build.tgz "$URL"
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
