# Cloud Lunch and Learn: demos

Three demos for the session, in the order they are shown. One `.env` file serves all of them. [RUNSHEET.md](RUNSHEET.md) is the short version for the night: copyable commands for WSL, with timings.

| Demo | Folder | What it shows |
| --- | --- | --- |
| 1. `stackql-deploy` | [stack/](stack/) | a small estate across AWS, Cloudflare and GitHub, built from SQL with no state file |
| 2. StackQL primer | [primer/](primer/) | `stackql shell`, `exec` and `srv` against that estate: joins, CTEs, window functions, csv, json and jsonl |
| 3. Agents | [agents/](agents/) | an IaC agent, a FinOps agent and an SRE agent, each run from its own folder, on the Anthropic SDK and the StackQL MCP server |

## Setup

Needs `stackql` 1.1.959 or later and `stackql-deploy` 2.4.0 on the PATH, Node 24.22.1 or later, and a bash shell for the `source .env` lines. It was rehearsed in Ubuntu on WSL, which also has `psql` and `jq`.

1. Fill in [.env](.env). It is ignored by git; [.env.example](.env.example) is the committed copy.
   - `ANTHROPIC_API_KEY` for the agents. The model is `claude-sonnet-5-5` (`ANTHROPIC_MODEL`).
   - AWS keys that can launch and terminate two small EC2 instances and read EC2 and SSM public parameters.
   - A Cloudflare token that can read one zone and edit its DNS, and the zone's name. The zone id is looked up from the name, so it is not in `.env`.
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

Two lookups run first and create nothing: the Cloudflare zone id from the zone name, and the current Amazon Linux image.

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
bash agents/cleanup.sh                              # removes lnl-www and closes the issues the SRE agent filed
source .env && stackql-deploy teardown stack demo   # removes the records and terminates both instances
```

## What has been run

Rehearsed end to end on 2 December 2026 from Ubuntu on WSL, against real AWS, Cloudflare and GitHub accounts and the Claude API, with stackql 1.1.959, stackql-deploy 2.4.0, aws provider v26.08.00444, cloudflare v26.07.00424, github v26.08.00448 and `claude-sonnet-5-5`.

| Step | Result | Time |
| --- | --- | --- |
| `stackql-deploy build` | all six resources created on the first run | 77 s |
| `stackql-deploy test` | every resource passed | 47 s |
| `stackql-deploy build` again | nothing created or changed | 46 s |
| primer, all 16 statements in `shell.iql` | every one returned rows, in `stackql exec` and pasted into `stackql shell` | 1 to 11 s each |
| `exec` formats, the templated file, `srv` with the Node client and `psql` | all returned the expected rows | |
| finops and sre agents, started together | finops found FIN-01, FIN-02 and FIN-03 on `lnl-worker`. sre found SRE-01 on `lnl-legacy` and filed an issue after approval | 22 s and 31 s |
| iac agent | created `lnl-www` after approval. A second run changed nothing | 33 s and 26 s |
| drift beat | `drift.sh` broke `lnl-api`. sre filed a second issue and reported the first as already open. iac was declined once (reported as a proposal), then repaired the record after approval | 43 s, 32 s, 38 s |
| `cleanup.sh`, run twice | removed `lnl-www`, closed both issues. The second run found nothing to do | |
| `stackql-deploy teardown` | records deleted, both instances terminated | 79 s |

Not run: the pandas line in `primer/srv.sh` from WSL, where `pystackql` is not installed. It was run from Windows against public GitHub data only.

What the rehearsal changed:

- The join of `aws.ec2.instance_status` to `aws.ec2.tags` now filters the tags to instances at the API. Without the filter, StackQL asked EC2 for the status of every tagged route table, subnet and VPC, and printed the refusals beside the correct rows.
- The runner waits three seconds after a write, and the SRE agent re-reads the issue list once more if its new issue is not there yet. GitHub took several seconds to list a new issue.
- `ESCALATION_REPO` can be `owner/name` or a pasted GitHub URL.
- `cleanup.sh` also closes the issues the SRE agent filed.

## Notes

- The agents use the Anthropic SDK and `claude-sonnet-5-5` because this session asked for it. The other demos in this repository use the OpenAI SDK.
- The runner asks the API to retry a turn on a fallback model if the model declines it on safety grounds (the `server-side-fallback-2026-07-01` beta). That is to keep a live demo from stopping; `AGENT_FALLBACKS=off` removes it.
- `stackql-deploy` pulls the providers into `.stackql/` here, and `stackql shell`, `exec` and `srv` run from this folder use that copy. The agents' server uses `~/.stackql`.
