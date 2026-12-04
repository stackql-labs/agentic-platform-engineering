#!/usr/bin/env bash
# Break one record on purpose: point lnl-api at an address nothing runs on (203.0.113.0/24 is
# reserved for documentation). The SRE agent then reports a dangling record, and either the
# IaC agent or `stackql-deploy build stack demo` puts it back.
#
#   bash agents/drift.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source .env

zone=$(stackql exec --output csv -H "SELECT id FROM cloudflare.zones.zones WHERE name = '$CLOUDFLARE_ZONE_NAME'" | tr -d '\r\n ')
if [ -z "$zone" ]; then
  echo "The zone $CLOUDFLARE_ZONE_NAME was not found. Check CLOUDFLARE_ZONE_NAME and that the token can read the zone." >&2
  exit 1
fi

record=$(stackql exec --output csv -H "SELECT id FROM cloudflare.dns.zones_dns_records WHERE zone_id = '$zone' AND name = 'lnl-api.$CLOUDFLARE_ZONE_NAME' AND type = 'A'" | tr -d '\r\n ')
if [ -z "$record" ]; then
  echo "lnl-api.$CLOUDFLARE_ZONE_NAME was not found. Build the stack first." >&2
  exit 1
fi

stackql exec "UPDATE cloudflare.dns.records SET name = 'lnl-api', type = 'A', content = '203.0.113.99', ttl = 300 WHERE zone_id = '$zone' AND dns_record_id = '$record'"
stackql exec "SELECT name, content, ttl FROM cloudflare.dns.zones_dns_records WHERE zone_id = '$zone' AND name = 'lnl-api.$CLOUDFLARE_ZONE_NAME' AND type = 'A'"
