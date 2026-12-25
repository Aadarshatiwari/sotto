#!/bin/bash
# Puts the Sotto server on this computer on the internet through Cloudflare. Run: bash infra/home/setup.sh
# What you paste is not shown, goes only into infra/home/.env (never into git) and is not asked again. Delete that file to start over.
set -euo pipefail
cd "$(dirname "$0")/../.."; F=infra/home/.env
ask() { local v; while :; do read -rp "$2: " v; v="$(printf %s "$v" | tr -d '[:space:]')"; [[ "$v" =~ $3 ]] && break; echo "  That does not look right. Please copy it again."; done; printf -v "$1" %s "$v"; }
hide() { local v; while :; do read -rsp "$2 (hidden): " v; echo; v="$(printf %s "$v" | tr -d '[:space:]')"; [[ "$v" =~ $3 ]] && break; echo "  That does not look right. Please copy it again."; done; printf -v "$1" %s "$v"; }
if [ ! -f "$F" ]; then
  ask HOST "1/5  Sotto's address, for example sotto.example.com" '^[a-z0-9-]+(\.[a-z0-9-]+)+$'
  hide TOKEN "2/5  Tunnel token (the long text starting with eyJ)" '^eyJ[A-Za-z0-9+/=_-]{80,}$'
  ask ENDPOINT "3/5  Backblaze: bucket's Endpoint (s3....backblazeb2.com)" '^(https://)?s3\.[a-z0-9-]+\.backblazeb2\.com/?$'; ENDPOINT="${ENDPOINT#https://}"; ENDPOINT="${ENDPOINT%/}"; REGION="${ENDPOINT#s3.}"; REGION="${REGION%%.*}"
  ask BUCKET "     Backblaze: bucket name" '^[A-Za-z0-9-]{6,63}$'
  ask KEYID "     Backblaze: keyID" '^[0-9A-Za-z]{12,40}$'
  hide KEY "     Backblaze: applicationKey" '^[A-Za-z0-9+/=_-]{20,80}$'
  ask TURN "4/5  ExpressTURN: server with port, for example relay1.expressturn.com:3478" '^[a-z0-9.-]+:[0-9]{2,5}$'
  ask TURNUSER "     ExpressTURN: username" '^[A-Za-z0-9._=+/-]{4,}$'
  hide TURNPASS "     ExpressTURN: password" '^[A-Za-z0-9._=+/-]{4,}$'
  ask MAIL "5/5  Gmail address used only for Sotto" '^[A-Za-z0-9._-]+@gmail\.com$'
  hide PASS "     Its app password (16 letters)" '^[a-z]{16}$'
  (umask 077; cat > "$F" <<V
HOST=$HOST
TUNNEL_TOKEN=$TOKEN
B2_ENDPOINT=https://$ENDPOINT
B2_REGION=$REGION
B2_BUCKET=$BUCKET
B2_KEY_ID=$KEYID
B2_KEY=$KEY
TURN_SERVER=$TURN
TURN_USERNAME=$TURNUSER
TURN_PASSWORD=$TURNPASS
SMTP_URL=smtps://${MAIL/@/%40}:$PASS@smtp.gmail.com:465
MAIL_FROM=Sotto <$MAIL>
V
  )
fi
HOST="$(sed -n 's/^HOST=//p' "$F")"
docker compose --env-file infra/.env --env-file "$F" -f infra/compose.yaml -f infra/home/compose.yaml up -d --build --wait
for i in $(seq 1 20); do [ "$(curl -s -m 5 "https://$HOST/health")" = '{"ok":true}' ] && { echo "Sotto is on the internet: https://$HOST"; exit 0; }; sleep 3; done
echo "The server runs, but https://$HOST does not answer yet. Check the tunnel's route in Cloudflare: http://server:8080"; exit 1
