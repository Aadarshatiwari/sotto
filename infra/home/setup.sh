#!/bin/bash
# Puts the Sotto server on this computer on the internet through Cloudflare. Run: bash infra/home/setup.sh
# What you paste is not shown, goes only into infra/home/.env (never into git) and is saved at once, so you can stop and go on
# later. Delete that file to start over.
set -euo pipefail
cd "$(dirname "$0")/../.."; F=infra/home/.env
(umask 077; touch "$F"); chmod 600 "$F"
has() { grep -q "^$1=." "$F"; }
put() { printf '%s=%s\n' "$1" "$2" >> "$F"; }
# ask|hide "question" 'pattern' → the answer in V
get() { while :; do if [ "$1" = hide ]; then read -rsp "$2 (hidden): " V; echo; else read -rp "$2: " V; fi; V="$(printf %s "$V" | tr -d '[:space:]')"; [[ "$V" =~ $3 ]] && break; echo "  That does not look right. Please copy it again."; done; }
want() { has "$2" || { get "$1" "$3" "$4"; put "$2" "$V"; }; }
want ask HOST "1/5  Sotto's address, for example sotto.example.com" '^[a-z0-9-]+(\.[a-z0-9-]+)+$'
want hide TUNNEL_TOKEN "2/5  Tunnel token (the long text starting with eyJ)" '^eyJ[A-Za-z0-9+/=_-]{80,}$'
if ! has B2_REGION; then
  get ask "3/5  Backblaze: bucket's Endpoint (s3....backblazeb2.com)" '^(https://)?s3\.[a-z0-9-]+\.backblazeb2\.com/?$'
  V="${V#https://}"; V="${V%/}"; put B2_ENDPOINT "https://$V"; V="${V#s3.}"; put B2_REGION "${V%%.*}"
fi
want ask B2_BUCKET "     Backblaze: bucket name" '^[A-Za-z0-9-]{6,63}$'
want ask B2_KEY_ID "     Backblaze: keyID" '^[0-9A-Za-z]{12,40}$'
want hide B2_KEY "     Backblaze: applicationKey" '^[A-Za-z0-9+/=_-]{20,80}$'
want ask TURN_SERVER "4/5  ExpressTURN: server with port, for example relay1.expressturn.com:3478" '^[a-z0-9.-]+:[0-9]{2,5}$'
want ask TURN_USERNAME "     ExpressTURN: username" '^[A-Za-z0-9._=+/-]{4,}$'
want hide TURN_PASSWORD "     ExpressTURN: password" '^[A-Za-z0-9._=+/-]{4,}$'
if ! has MAIL_FROM; then
  get ask "5/5  Gmail address used only for Sotto" '^[A-Za-z0-9._-]+@gmail\.com$'; MAIL="$V"
  get hide "     Its app password (16 letters)" '^[a-z]{16}$'
  put SMTP_URL "smtps://${MAIL/@/%40}:$V@smtp.gmail.com:465"; put MAIL_FROM "Sotto <$MAIL>"
fi
HOST="$(sed -n 's/^HOST=//p' "$F")"
# With FILES_ADDRESS set, files wait on this computer instead of in Backblaze: see infra/home/files.yaml.
MORE=(); has FILES_ADDRESS && MORE=(-f infra/home/files.yaml)
docker compose --env-file infra/.env --env-file "$F" -f infra/compose.yaml -f infra/home/compose.yaml ${MORE[@]+"${MORE[@]}"} up -d --build --wait
for i in $(seq 1 20); do [ "$(curl -s -m 5 "https://$HOST/health")" = '{"ok":true}' ] && { echo "Sotto is on the internet: https://$HOST"; exit 0; }; sleep 3; done
echo "The server runs, but https://$HOST does not answer yet. Check the tunnel's route in Cloudflare: http://server:8080"; exit 1
