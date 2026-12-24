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
cp apps/mobile/android/app/build/outputs/apk/release/app-release.apk artifacts/phone/sotto-test.apk
cp scripts/art/download.html artifacts/phone/index.html; cp apps/mobile/assets/icon.png artifacts/phone/icon.png
echo "Ready for http://$LAN_IP:58090"
