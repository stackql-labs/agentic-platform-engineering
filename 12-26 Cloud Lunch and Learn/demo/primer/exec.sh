# stackql exec: one statement in, one result out, in the format you ask for.
# Paste one block at a time (this is not a batch script). Run from the demo folder after
# `source .env`, with the stack built. Files are written to out/ (ignored by git).

mkdir -p out

# table (the default): the instances and their state
stackql exec "SELECT instance_id, availability_zone, json_extract(instance_state, '$.name') AS state FROM aws.ec2.instance_status WHERE region = '$AWS_REGION' AND IncludeAllInstances = true"

# json: one array, for anything that reads JSON (the zone is found by name, so no zone id is needed)
stackql exec --output json "SELECT d.name, d.content, d.ttl, d.comment FROM cloudflare.zones.zones z INNER JOIN cloudflare.dns.zones_dns_records d ON d.zone_id = z.id WHERE z.name = '$CLOUDFLARE_ZONE_NAME' AND d.type = 'A'" | jq .

# jsonl: one object per line, written to a file (-f). The shape log pipelines and data lakes take
stackql exec --output jsonl -f out/tags.jsonl "SELECT resource_id, key, value FROM aws.ec2.tags WHERE region = '$AWS_REGION' AND key IN ('stack', 'owner', 'cost-centre')"
cat out/tags.jsonl

# csv with a header, to a file: open it in a spreadsheet
stackql exec --output csv -f out/repos.csv "SELECT name, language, stargazers_count AS stars, pushed_at FROM github.repos.repos WHERE org = '$GITHUB_ORG' AND stargazers_count > 5"
cat out/repos.csv

# csv with no header (-H) and another delimiter (-d), straight into a shell pipeline
stackql exec --output csv -H -d '|' "SELECT d.name, d.content FROM cloudflare.zones.zones z INNER JOIN cloudflare.dns.zones_dns_records d ON d.zone_id = z.id WHERE z.name = '$CLOUDFLARE_ZONE_NAME' AND d.type = 'A'" | sort | column -s '|' -t

# a statement from a file (-i), with its variables from a jsonnet file (--iqldata) and the command line (--var).
# --dryrun shows the statement after templating and runs nothing
stackql exec -i primer/queries/hostnames.iql --iqldata primer/queries/vars.jsonnet --var zone=$CLOUDFLARE_ZONE_NAME --var region=$AWS_REGION --dryrun --output text

# the same statement, run: two providers, one join, as csv
stackql exec -i primer/queries/hostnames.iql --iqldata primer/queries/vars.jsonnet --var zone=$CLOUDFLARE_ZONE_NAME --var region=$AWS_REGION --output csv
