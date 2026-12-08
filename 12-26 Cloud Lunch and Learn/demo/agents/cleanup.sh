#!/usr/bin/env bash
# Put back what the agents changed, so the next run starts clean:
#   - remove lnl-www, the one record the IaC agent creates (the stack did not create it, so
#     `stackql-deploy teardown` does not remove it)
#   - close the issues the SRE agent filed, so it files them again next time
# Agents never delete or close anything, so a person runs this.
#
#   bash agents/cleanup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source .env

zone=$(stackql exec --output csv -H "SELECT id FROM cloudflare.zones.zones WHERE name = '$CLOUDFLARE_ZONE_NAME'" | tr -d '\r\n ')
if [ -z "$zone" ]; then
  echo "The zone $CLOUDFLARE_ZONE_NAME was not found. Check CLOUDFLARE_ZONE_NAME and that the token can read the zone." >&2
  exit 1
fi

record=$(stackql exec --output csv -H "SELECT id FROM cloudflare.dns.zones_dns_records WHERE zone_id = '$zone' AND name = 'lnl-www.$CLOUDFLARE_ZONE_NAME' AND type = 'A'" | tr -d '\r\n ')
if [ -z "$record" ]; then
  echo "lnl-www.$CLOUDFLARE_ZONE_NAME does not exist. Nothing to remove."
else
  stackql exec "DELETE FROM cloudflare.dns.records WHERE zone_id = '$zone' AND dns_record_id = '$record'" > /dev/null
  echo "removed lnl-www.$CLOUDFLARE_ZONE_NAME"
fi

# ESCALATION_REPO is owner/name; a pasted GitHub URL works too
repo="${ESCALATION_REPO:-}"
repo="${repo#https://github.com/}"; repo="${repo%.git}"; repo="${repo%/}"
if [ -z "$repo" ]; then
  echo "ESCALATION_REPO is not set. No issues to close."
  exit 0
fi
owner="${repo%%/*}"
name="${repo#*/}"
closed=0
while IFS=, read -r number title; do
  case "$title" in
    *"[sre-agent]"*)
      stackql exec "UPDATE github.issues.issues SET state = 'closed' WHERE owner = '$owner' AND repo = '$name' AND issue_number = $number" > /dev/null
      echo "closed $repo#$number $title"
      closed=$((closed + 1))
      ;;
  esac
done < <(stackql exec --output csv -H "SELECT number, title FROM github.issues.issues WHERE owner = '$owner' AND repo = '$name' AND state = 'open'" | tr -d '\r')
echo "$closed sre-agent issue(s) closed in $repo"
