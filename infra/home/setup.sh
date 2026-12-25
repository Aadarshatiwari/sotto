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
  ask ENDPOINT "3/5  R2: S3 API address" '^https://[0-9a-f]{32}(\.[a-z]+)?\.r2\.cloudflarestorage\.com/?$'
  ask BUCKET "     R2: bucket name" '^[a-z0-9-]{3,63}$'
  ask R2ID "     R2: Access Key ID" '^[0-9a-f]{32}$'
  hide R2KEY "     R2: Secret Access Key" '^[0-9a-f]{64}$'
  ask TURNID "4/5  Calls: TURN key ID" '^[0-9a-f]{32}$'
  hide TURNKEY "     Calls: TURN key secret" '^[A-Za-z0-9_-]{32,}$'
  ask MAIL "5/5  Gmail address used only for Sotto" '^[A-Za-z0-9._-]+@gmail\.com$'
  hide PASS "     Its app password (16 letters)" '^[a-z]{16}$'
  (umask 077; cat > "$F" <<V
HOST=$HOST
TUNNEL_TOKEN=$TOKEN
R2_ENDPOINT=${ENDPOINT%/}
R2_BUCKET=$BUCKET
R2_ACCESS_KEY=$R2ID
R2_SECRET_KEY=$R2KEY
CF_TURN_KEY_ID=$TURNID
CF_TURN_TOKEN=$TURNKEY
SMTP_URL=smtps://${MAIL/@/%40}:$PASS@smtp.gmail.com:465
MAIL_FROM=Sotto <$MAIL>
V
  )
fi
HOST="$(sed -n 's/^HOST=//p' "$F")"
docker compose --env-file infra/.env --env-file "$F" -f infra/compose.yaml -f infra/home/compose.yaml up -d --build --wait
for i in $(seq 1 20); do [ "$(curl -s -m 5 "https://$HOST/health")" = '{"ok":true}' ] && { echo "Sotto is on the internet: https://$HOST"; exit 0; }; sleep 3; done
echo "The server runs, but https://$HOST does not answer yet. Check the tunnel's route in Cloudflare: http://server:8080"; exit 1
