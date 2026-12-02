# Cloud Lunch and Learn: demos

Three demos for the session, in the order they are shown. One `.env` file serves all of them.

| Demo | Folder | What it shows |
| --- | --- | --- |
| 1. `stackql-deploy` | [stack/](stack/) | a small estate across AWS, Cloudflare and GitHub, built from SQL with no state file |
| 2. StackQL primer | [primer/](primer/) | `stackql shell`, `exec` and `srv` against that estate: joins, CTEs, window functions, csv, json and jsonl |
| 3. Agents | [agents/](agents/) | an IaC agent, a FinOps agent and an SRE agent, each run from its own folder, on the Anthropic SDK and the StackQL MCP server |

## Setup

Needs `stackql` 1.1.959 or later and `stackql-deploy` 2.4.0 on the PATH, Node 24.22.1 or later, and Git Bash for the `source .env` lines.

1. Fill in [.env](.env). It is ignored by git; [.env.example](.env.example) is the committed copy.
   - `ANTHROPIC_API_KEY` for the agents. The model is `claude-sonnet-5-5` (`ANTHROPIC_MODEL`).
   - AWS keys that can launch and terminate two small EC2 instances and read EC2 and SSM public parameters.
   - A Cloudflare token with DNS edit on one zone, with the zone's id and name.
   - A GitHub username and token. Public read is enough for demos 1 and 2.
   - `ESCALATION_REPO` (`owner/name`) if the SRE agent should file issues. Its token then needs Issues: write on that repository. Leave it empty and the agent reports the escalation instead of filing it.
2. `npm install` in this folder (the agents, and the Node client in the primer).
3. `npm run check` starts a StackQL MCP server and lists its tools without calling the model or a cloud.

Run every command below from this folder.

## 1. The stack

```bash
source .env && stackql-deploy build stack demo
source .env && stackql-deploy test stack demo
```

| Resource | Provider | Detail |
| --- | --- | --- |
| `lnl-web` | aws | a `t4g.nano` in the default VPC, default security group (no inbound), no key pair |
| `lnl-worker` | aws | a `t4g.small`, cost centre `tbc`, with a public address no record points at |
| `lnl-app`, `lnl-api` | cloudflare | A records pointing at `lnl-web`. Each record's comment names the GitHub repository that owns the hostname |
| `lnl-legacy` | cloudflare | an A record pointing at 203.0.113.10, an address nothing runs on |

`lnl-worker` and `lnl-legacy` are wrong on purpose: they are what the FinOps and SRE agents find. GitHub is read only. The stack costs a few US cents an hour, so tear it down after the session.

A second `build` changes nothing. Every run asks the providers what exists before it writes.

## 2. The primer

```bash
source .env
stackql shell
```

Paste statements from [primer/shell.iql](primer/shell.iql) one at a time.

| # | Statement | Shows |
| --- | --- | --- |
| 1, 2 | `SHOW PROVIDERS`, `SHOW SERVICES`, `SHOW RESOURCES`, `SHOW METHODS`, `DESCRIBE` | providers are documents; SQL verbs map to API methods |
| 3 | EC2 instances | one provider, read live |
| 4 | instance name and state | a join inside one provider |
| 5 | A records in the zone | a second provider, same language |
| 6 | hostname to instance | a join across two providers |
| 7 | hostname, instance and owning repository | three providers, two CTEs, a LEFT JOIN that keeps `lnl-legacy` |
| 8 | instances and records in one result | `UNION ALL` across providers |
| 9, 10 | repositories by language, instances by region | `GROUP BY`, `HAVING`, four regions in one statement |
| 11, 12, 13 | stars ranked within a language, days between releases, releases per month | `RANK`, `SUM OVER`, `LAG`, `ROW_NUMBER`, a running total over a CTE |

Then [primer/exec.sh](primer/exec.sh) for one-shot statements and output formats (table, json, jsonl, csv, a file, a pipeline, a templated statement from a file), and [primer/srv.sh](primer/srv.sh) for the Postgres wire protocol server with a Node client and pandas. Both files are paste blocks, not scripts to run whole.

## 3. The agents

Each agent is a folder of markdown, and one runner ([agents/agent.ts](agents/agent.ts)) serves all three. Start them in separate terminals, at the same time if you like:

```bash
cd agents/finops && node ../agent.ts
cd agents/sre    && node ../agent.ts
cd agents/iac    && node ../agent.ts
```

| Agent | Files | Server mode | What it does |
| --- | --- | --- | --- |
| [iac](agents/iac/) | `AGENT.md`, `INTENT.md`, `POLICIES.md` | `safe` | makes the zone's `lnl-` records match `INTENT.md`. First run creates `lnl-www`; a second run changes nothing |
| [finops](agents/finops/) | `AGENT.md`, `POLICIES.md` | `read_only` | scans for spend nobody can account for and recommends fixes |
| [sre](agents/sre/) | `AGENT.md`, `POLICIES.md` | `safe` | scans for what is broken, recommends fixes, and files a GitHub issue for each HIGH finding |

[agents/ESTATE.md](agents/ESTATE.md) is shared: what the estate is and the statements that work against it. Edit any of the markdown and run the agent again; there is nothing else to change.

What the agents should find on a freshly built stack:

| Agent | Finding |
| --- | --- |
| finops | `lnl-worker` has a cost centre that is not approved (FIN-01), is larger than dev allows (FIN-02), and holds a public address no record points at (FIN-03) |
| sre | `lnl-legacy` points at nothing (SRE-01, HIGH, escalated); its owner repository has not been pushed to since February 2025 (SRE-03); `lnl-worker` has no hostname (SRE-04) |
| iac | `lnl-app` and `lnl-api` match; `lnl-www` is missing and is created after approval; `lnl-legacy` is reported as not in the intent |

### Who can do what

Three things stand between the model and a write, and none of them is the prompt:

- **The server mode.** `read_only` refuses every write. `safe` holds every write and asks.
- **The gate in code** ([agents/policy.ts](agents/policy.ts)). Only `INSERT` and `UPDATE`, only on the tables in the agent's `writes` line, only naming something in its `scope`. A `DELETE` is refused before the server sees it.
- **A person.** The runner prints the statement and waits for `y`. `--yes` approves without asking, for rehearsal.

The server holds the cloud credentials. The model sees tool names, SQL and rows. Each run writes the server's audit log and the agent's report to `runs/` in the agent's folder.

### A drift beat, if there is time

```bash
bash agents/drift.sh                      # points lnl-api at an address nothing runs on
cd agents/sre && node ../agent.ts         # SRE-01 fails for lnl-api and is escalated
cd agents/iac && node ../agent.ts         # the IaC agent proposes the UPDATE that puts it back
```

`source .env && stackql-deploy build stack demo` repairs it as well.

### Options

| Option | Effect |
| --- | --- |
| `node ../agent.ts --check` | start the server and list the tools; call no model |
| `node ../agent.ts --yes` | approve the agent's writes without asking |
| `node ../agent.ts "only look at lnl-api"` | add an operator request to the task |
| `AGENT_EFFORT` | `low`, `medium` (default) or `high` |
| `AGENT_FALLBACKS=off` | do not let the API retry a declined turn on a fallback model |
| `tools:` in an `AGENT.md` front matter | the server tools the model is given. Default: `run_select_query`, plus `run_mutation_query` in `safe` mode |

## Teardown

```bash
bash agents/cleanup.sh                              # removes lnl-www, which the IaC agent created
source .env && stackql-deploy teardown stack demo   # removes the records and terminates both instances
```

Close any issues the SRE agent filed.

## What has been run, and what has not

Written on 2 December 2026 with stackql 1.1.959, stackql-deploy 2.4.0, aws provider v26.08.00444, cloudflare v26.07.00424 and github v26.08.00448. Nothing here has been run against a cloud account or the Claude API yet.

Checked without credentials:

- Every statement in the primer, the stack and the agents' markdown parses and plans. The GitHub statements ran for real against public data; the AWS and Cloudflare statements stop at the missing credential, which is after planning.
- `stackql-deploy build stack demo --dry-run` renders every resource.
- `exec` output formats, the templated statement from a file, `stackql srv` with the Node client and with pandas, all against public GitHub data.
- The runner end to end against a local stand-in for the model: the real StackQL MCP server, a public GitHub query, a refused `DELETE`, an out-of-scope write refused, and an approved write (aimed at a repository that does not exist) passing through the server's approval request.
- `npm run typecheck` and `npm test` (the write gate) pass.

Still to do in rehearsal:

- Build, test and tear down the stack. The instance and DNS statements come from the November `stackql_intro` stack, which was built and removed with stackql 1.0.888; the tags and the second instance are new. The DNS `update` statement is new: the November one named a table with no update method and had never run.
- Run the primer statements 3 to 8 and 10, and check the columns have values. In November `aws.ec2.instances` returned no `instance_id`, which is why the statements read ids from `aws.ec2.instance_status` and addresses from `aws.ec2.network_interfaces`.
- Run each agent once with a real key, and time it.
- `agents/drift.sh` and `agents/cleanup.sh`.

## Notes

- The agents use the Anthropic SDK and `claude-sonnet-5-5` because this session asked for it. The other demos in this repository use the OpenAI SDK.
- The runner asks the API to retry a turn on a fallback model if the model declines it on safety grounds (the `server-side-fallback-2026-07-01` beta). That is to keep a live demo from stopping; `AGENT_FALLBACKS=off` removes it.
- `stackql-deploy` pulls the providers into `.stackql/` here, and `stackql shell`, `exec` and `srv` run from this folder use that copy. The agents' server uses `~/.stackql`.
