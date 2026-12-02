# Runsheet (WSL)

Copy and paste, top to bottom, in Ubuntu on WSL. Every command here was run end to end from WSL on 2 December 2026, and the times are from that run.

## Every terminal, first

Paste this into each terminal you open: one main terminal, plus one per agent.

```bash
export DEMO="/mnt/c/LocalGitRepos/stackql/demo-repos/agentic-platform-engineering/12-26 Cloud Lunch and Learn/demo"
cd "$DEMO" && source .env
```

## 0. Before the session

```bash
stackql --version && stackql-deploy --version && node --version && psql --version
npm install
npm run check
bash agents/cleanup.sh
```

| Command | Expect |
| --- | --- |
| versions | stackql 1.1.959, stackql-deploy 2.4.0, Node 24.22.1 or later |
| `npm run check` | "the server started and offers 15 tools". No model or cloud is called |
| `bash agents/cleanup.sh` | "Nothing to remove" and "0 sre-agent issue(s) closed". It also proves the Cloudflare and GitHub credentials work |

Optional, to show the SQL without running any of it:

```bash
stackql-deploy build stack demo --dry-run --show-queries
```

## 1. The stack

```bash
stackql-deploy build stack demo
```

About 77 s. It looks up the zone id and the image, launches `lnl-web`, creates three A records, then launches `lnl-worker`.

```bash
stackql-deploy test stack demo
```

About 47 s. Every resource reports "test passed".

```bash
stackql-deploy build stack demo
```

About 46 s. Nothing is created or changed, which is the point: there is no state file, only the providers.

## 2. The primer

Three ways into the same engine: an interactive shell, one-shot commands, and a Postgres wire protocol server.

### shell

```bash
stackql shell
```

Paste steps 1 to 13 from [primer/shell.iql](primer/shell.iql), one step at a time. A step can be pasted with its `--` comment line. Type `exit` to leave.

### exec

```bash
stackql exec "SELECT instance_id, availability_zone, json_extract(instance_state, '$.name') AS state FROM aws.ec2.instance_status WHERE region = '$AWS_REGION' AND IncludeAllInstances = true"
```

```bash
stackql exec --output json "SELECT d.name, d.content, d.ttl, d.comment FROM cloudflare.zones.zones z INNER JOIN cloudflare.dns.zones_dns_records d ON d.zone_id = z.id WHERE z.name = '$CLOUDFLARE_ZONE_NAME' AND d.type = 'A'" | jq .
```

```bash
mkdir -p out
stackql exec --output jsonl -f out/tags.jsonl "SELECT resource_id, key, value FROM aws.ec2.tags WHERE region = '$AWS_REGION' AND key IN ('stack', 'owner', 'cost-centre')"
cat out/tags.jsonl
```

```bash
stackql exec --output csv -f out/repos.csv "SELECT name, language, stargazers_count AS stars, pushed_at FROM github.repos.repos WHERE org = '$GITHUB_ORG' AND stargazers_count > 5"
cat out/repos.csv
```

```bash
stackql exec --output csv -H -d '|' "SELECT d.name, d.content FROM cloudflare.zones.zones z INNER JOIN cloudflare.dns.zones_dns_records d ON d.zone_id = z.id WHERE z.name = '$CLOUDFLARE_ZONE_NAME' AND d.type = 'A'" | sort | column -s '|' -t
```

A statement from a file, with variables. The first line shows it after templating and runs nothing, the second runs it:

```bash
stackql exec -i primer/queries/hostnames.iql --iqldata primer/queries/vars.jsonnet --var zone=$CLOUDFLARE_ZONE_NAME --var region=$AWS_REGION --dryrun --output text
```

```bash
stackql exec -i primer/queries/hostnames.iql --iqldata primer/queries/vars.jsonnet --var zone=$CLOUDFLARE_ZONE_NAME --var region=$AWS_REGION --output csv
```

### srv

Main terminal. Leave it running, and stop it with Ctrl+C when this part is over:

```bash
stackql srv --pgsrv.port 5466
```

Second terminal:

```bash
node primer/srv-client.js
```

```bash
psql -h localhost -p 5466 -U stackql -d stackql -c "SELECT d.name, d.content, d.comment FROM cloudflare.zones.zones z INNER JOIN cloudflare.dns.zones_dns_records d ON d.zone_id = z.id WHERE z.name = '$CLOUDFLARE_ZONE_NAME' AND d.type = 'A'"
```

## 3. The agents

Three terminals, one command each. Start them one after another or all at once.

```bash
cd "$DEMO/agents/finops" && node ../agent.ts
```

```bash
cd "$DEMO/agents/sre" && node ../agent.ts
```

```bash
cd "$DEMO/agents/iac" && node ../agent.ts
```

| Agent | Time | It asks you | Expect |
| --- | --- | --- | --- |
| finops | 22 s | nothing, it is read only | `lnl-worker` fails FIN-01 (cost centre `tbc`), FIN-02 (`t4g.small`) and FIN-03 (public address nothing points at) |
| sre | 31 s | `approve? [y/N]` before filing the issue: type `y` | `lnl-legacy` fails SRE-01 (HIGH) and an issue is filed in `ESCALATION_REPO`. SRE-03 and SRE-04 are reported and not escalated |
| iac | 33 s | `approve? [y/N]` before the `INSERT`: type `y` | `lnl-app` and `lnl-api` unchanged, `lnl-www` created |

Type `n` at a prompt to show a refusal: the statement is not sent and the agent reports it as a proposal. Run the IaC agent a second time to show it changes nothing (26 s).

### Drift beat, if there is time

```bash
cd "$DEMO" && bash agents/drift.sh
```

`lnl-api` now points at 203.0.113.99, an address nothing runs on.

```bash
cd "$DEMO/agents/sre" && node ../agent.ts
```

About 43 s. It files a second issue for `lnl-api` (type `y`) and reports the `lnl-legacy` issue as ALREADY OPEN.

```bash
cd "$DEMO/agents/iac" && node ../agent.ts
```

About 38 s. It proposes the `UPDATE` that puts `lnl-api` back (type `y`), then reads the record again to confirm.

### To run the agents again from a clean start

```bash
cd "$DEMO" && bash agents/cleanup.sh
```

It removes `lnl-www` and closes the issues the SRE agent filed. It is safe to run twice.

## 4. Teardown

```bash
cd "$DEMO" && bash agents/cleanup.sh
stackql-deploy teardown stack demo
```

About 79 s. Both instances are terminated and the three records are deleted.

## If something goes wrong

- **A build or teardown stops part way:** run the same command again. Each run reads what exists first.
- **An agent stalls or wanders:** Ctrl+C and run it again. Each run is independent.
- **Terminated instances still show up:** AWS lists a terminated instance for about an hour, so after a rehearsal teardown the primer shows the old `lnl-` instances as `terminated` beside the new ones.
- **The SRE agent reports its new issue as pending:** GitHub can take a few seconds to list a new issue. The issue is there.
