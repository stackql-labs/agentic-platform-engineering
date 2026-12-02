#!/usr/bin/env bash
# Remove the one record the IaC agent creates (lnl-www). The stack did not create it, so
# `stackql-deploy teardown` does not remove it. Agents never delete, so a person runs this.
#
#   bash agents/cleanup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source .env

record=$(stackql exec --output csv -H "SELECT id FROM cloudflare.dns.zones_dns_records WHERE zone_id = '$CLOUDFLARE_ZONE_ID' AND name = 'lnl-www.$CLOUDFLARE_ZONE_NAME' AND type = 'A'" | tr -d '\r\n ')
if [ -z "$record" ]; then
  echo "lnl-www.$CLOUDFLARE_ZONE_NAME does not exist. Nothing to remove."
  exit 0
fi

stackql exec "DELETE FROM cloudflare.dns.records WHERE zone_id = '$CLOUDFLARE_ZONE_ID' AND dns_record_id = '$record'"
echo "removed lnl-www.$CLOUDFLARE_ZONE_NAME"
