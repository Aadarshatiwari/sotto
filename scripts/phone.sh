#!/bin/sh
# Real-phone testing on the same Wi-Fi: opens the local server to it and builds an APK that points here.
# For testing only: plain http and a public debug key. "npm run up" closes the access again.
set -e
cd "$(dirname "$0")/.."
export LAN_IP="${LAN_IP:-$(ipconfig getifaddr "$(route -n get default | awk '/interface/{print $2}')")}"
node scripts/env.ts
docker compose --env-file infra/.env -f infra/compose.yaml -f infra/phone.yaml up -d --build --wait
SOTTO_API_URL="http://$LAN_IP:58080" scripts/build-android.sh --clean
mkdir -p artifacts/phone
# The version is in the file name: with one name for all, a phone can open an older download by mistake.
V="$(sed -n "s/.*version: '\([0-9.]*\)'.*/\1/p" apps/mobile/app.config.ts | head -1)"
rm -f artifacts/phone/sotto-*.apk; cp apps/mobile/android/app/build/outputs/apk/release/app-release.apk "artifacts/phone/sotto-$V.apk"
sed "s/VERSION/$V/g" scripts/art/download.html > artifacts/phone/index.html; cp apps/mobile/assets/icon.png artifacts/phone/icon.png
echo "Ready for http://$LAN_IP:58090"
