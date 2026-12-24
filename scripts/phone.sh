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
printf '<!doctype html><meta name=viewport content="width=device-width"><title>Sotto test</title><body style="font:20px system-ui;padding:32px;background:#0E1116;color:#F6F1E7"><h1>Sotto test build</h1><p>Android only. For testing on this Wi-Fi.</p><p><a style="color:#F2B880;font-size:26px" href="sotto-test.apk">Download the app</a></p>' > artifacts/phone/index.html
echo "Ready for http://$LAN_IP:58090"
