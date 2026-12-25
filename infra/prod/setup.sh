#!/bin/bash
# Run on the new server (Ubuntu), from the project folder: sudo bash infra/prod/setup.sh <name>.duckdns.org
# Asks for the mail account, creates all other secrets here, opens only the needed ports and starts everything. Safe to run again: existing secrets stay.
set -euo pipefail
cd "$(dirname "$0")"; DOMAIN="${1:-}"; [[ "$DOMAIN" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || { echo "usage: sudo bash infra/prod/setup.sh <name>.duckdns.org"; exit 1; }
PUBLIC_IP="$(curl -4fsS https://api.ipify.org)"; PRIVATE_IP="$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')"
for h in "$DOMAIN" "media.$DOMAIN"; do [ "$(getent ahostsv4 "$h" | awk 'NR==1{print $1}')" = "$PUBLIC_IP" ] || { echo "$h does not point to $PUBLIC_IP yet. Set that address at duckdns.org and try again."; exit 1; }; done
command -v docker >/dev/null || { apt-get update -q; apt-get install -yq docker.io docker-compose-v2; systemctl enable --now docker; }
if [ ! -f .env ]; then
  read -rp "Gmail address used only for Sotto: " MAIL; read -rsp "Its app password (16 letters, not the normal password): " PASS; echo; PASS="${PASS// /}"
  [[ "$MAIL" =~ ^[A-Za-z0-9._-]+@gmail\.com$ && "$PASS" =~ ^[a-z]{16}$ ]] || { echo "That is not a Gmail address with an app password."; exit 1; }
  r() { openssl rand -hex 32; }
  (umask 077; cat > .env <<V
POSTGRES_PASSWORD=$(r)
S3_ACCESS_KEY=sotto
S3_SECRET_KEY=$(r)
EMAIL_PEPPER=$(r)
TURN_SECRET=$(r)
SMTP_URL=smtps://${MAIL/@/%40}:$PASS@smtp.gmail.com:465
MAIL_FROM=Sotto <$MAIL>
V
  )
fi
sed -i '/^\(DOMAIN\|PUBLIC_IP\|PRIVATE_IP\)=/d' .env; printf 'DOMAIN=%s\nPUBLIC_IP=%s\nPRIVATE_IP=%s\n' "$DOMAIN" "$PUBLIC_IP" "$PRIVATE_IP" >> .env
# Oracle's Ubuntu blocks everything but SSH in its own firewall as well.
if iptables -S INPUT | grep -q REJECT; then
  for p in "tcp 80" "tcp 443" "tcp 3478" "udp 3478" "udp 49160:49400"; do set -- $p; iptables -C INPUT -p "$1" --dport "$2" -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p "$1" --dport "$2" -j ACCEPT; done
  command -v netfilter-persistent >/dev/null && netfilter-persistent save
fi
docker compose up -d --build --wait
# A copy of the accounts every night, kept for 7 days. Messages and files are not worth copying: they leave when delivered.
cat > /etc/cron.daily/sotto-backup <<V
#!/bin/sh
umask 077; mkdir -p /var/backups/sotto; docker exec sotto-postgres-1 pg_dump -U sotto --exclude-table-data=envelopes --exclude-table-data='media_*' sotto | gzip > /var/backups/sotto/\$(date +%F).sql.gz
find /var/backups/sotto -name '*.sql.gz' -mtime +6 -delete
V
chmod 755 /etc/cron.daily/sotto-backup
echo "Sotto runs at https://$DOMAIN. Keep a private copy of infra/prod/.env: without EMAIL_PEPPER nobody can sign in again."
