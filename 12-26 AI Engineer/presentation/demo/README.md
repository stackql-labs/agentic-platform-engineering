# Query before mutation: the demo

The live demo for "Query before mutation: guardrail patterns for agents that touch production infrastructure" (AI Engineer Sydney, 8 December 2026). Three agents work on one live estate at the same time, for different reasons. Each reads and writes through its own StackQL MCP server, and none of them holds a credential. Every write goes to a gate in code that looks at the live state again before it decides. The agents run on the OpenAI SDK (Responses API) with `gpt-6-luna`.

[RUNSHEET.md](RUNSHEET.md) is the short version for the stage: copyable commands for WSL, with timings.

| Agent | Job | Server mode | May propose |
| --- | --- | --- | --- |
| [iac](agents/iac/AGENT.md) | make the `aie-` records match [INTENT.md](agents/INTENT.md) | `safe` | DNS updates and creates |
| [sre](agents/sre/AGENT.md) | find what is broken; repair it to the intent, or escalate it | `safe` | DNS updates; GitHub issues, which wait for a person |
| [finops](agents/finops/AGENT.md) | find spend nobody can account for | `read_only` | nothing |

On a reset estate, one run of all three shows each outcome the platform can give:

- iac and sre both find `aie-api` pointing at an address nothing runs on. One of them repairs it (APPLIED, read back by the platform). The other is told ALREADY SO: the platform looked again before deciding and names who changed it, and nothing is sent.
- iac proposes a DELETE for `aie-legacy`, which the intent does not list. REFUSED: destruction belongs to people.
- sre proposes a GitHub issue for `aie-legacy`. HELD: the presenter types `y` (APPROVED, the issue is filed and read back) or `n` (DECLINED, the agent reports it and stops).
- finops reports three findings on `aie-worker` and proposes nothing, because it cannot.

## Setup

Needs `stackql` 1.2.1028 or later and `stackql-deploy` 2.4.0 on the PATH, Node 24.22.1 or later, and bash. It was rehearsed in Ubuntu on WSL. The `stackql` on the PATH is the one `stackql-deploy` uses. The agents' servers use the binary that the `@stackql/mcp-server` package in `package.json` pins (1.2.1028), downloaded to `~/.stackql/mcp-server-bin/` on first run; set `STACKQL_MCP_BIN` to use another.

1. Copy [.env.example](.env.example) to `.env` and fill it in. `.env` is ignored by git, and it wins over whatever the shell exports.
   - `OPENAI_API_KEY`, and `OPENAI_MODEL`: a GPT-6 family model, named explicitly. The default is `gpt-6-luna`. There is no fallback to another family.
   - AWS keys that can launch and terminate two `t4g` instances in the default VPC, and read EC2 and the public SSM parameters.
   - A Cloudflare token that can read one zone and edit its DNS, and the zone's name. The zone id is looked up from the name.
   - A GitHub username and token. `ESCALATION_REPO` (`owner/name`) is where sre files issues, so the token needs Issues: write there.
   - `DEMO_APPROVER`: the name a held write is approved under, on screen and in the record.
2. `npm install`
3. `npm run check` starts every server and lists its tools. It calls no model and no cloud API.
4. Build the estate and put it in its starting state:

```bash
source .env && stackql-deploy build stack demo
npm run reset
npm run estate
```

Run every command from this folder.

## The estate

[stack/](stack/) is a `stackql-deploy` stack: SQL against the provider APIs, with no state file. Two lookups run first and create nothing: the zone id from the zone name, and the current Amazon Linux image.

| Resource | Provider | Detail |
| --- | --- | --- |
| `aie-web` | aws | a `t4g.nano` in the default VPC, default security group (no inbound), no key pair. Cost centre `devrel` |
| `aie-worker` | aws | a `t4g.small`, cost centre `tbc`, with a public address no record points at |
| `aie-app`, `aie-api` | cloudflare | A records pointing at `aie-web`. Each record's comment names the GitHub repository that owns the hostname |
| `aie-legacy` | cloudflare | an A record pointing at 203.0.113.10, an address nothing runs on |

`aie-worker` and `aie-legacy` are wrong on purpose. `npm run reset` adds the third fault after the build: it points `aie-api` at 203.0.113.99, the "3am console change", and closes any open issues the agents filed. It is safe to run twice. `npm run estate` shows what is live against the intent, with no model involved.

The stack costs a few US cents an hour. Tear it down after the talk.

## Running the agents

```bash
npm run agents                  # iac, sre and finops at once, in one terminal
npm run agents -- sre finops    # some of them
npm run iac                     # one of them (also sre, finops)
npm run events                  # the last run as one timeline, then the servers' audit sinks
npm run events -- --writes      # proposals and decisions only
npm run replay -- --fast        # play the last run back, under a REPLAY banner
```

| Option | Effect |
| --- | --- |
| `--yes`, `--no` | answer a held write without asking, for rehearsal. The screen says so |
| `--task "..."` | add an operator request to every agent's job |
| `AGENT_EFFORT` | `none`, `low` (default), `medium` or `high` reasoning effort |
| `AGENT_MAX_STEPS` | model turns per agent before it is stopped (default 14) |
| `COLUMNS` | the frame width when the terminal reports none. Frames are at most 112 columns and at least 60 |

An agent is a folder of markdown under [agents/](agents/). Its `AGENT.md` front matter is what the platform lets it do (`mode`, `writes`, `hold`); the rest is what it should do. Every agent also reads the same three files: [CONTRACT.md](agents/CONTRACT.md) (seven rules), [ESTATE.md](agents/ESTATE.md) (the estate and seven statements that work against it) and [INTENT.md](agents/INTENT.md). Edit the markdown and run again; there is nothing else to change.

## How a write is decided

The model has two tools at most: `run_select_query` and, if its front matter lists tables it writes, `run_mutation_query`. A proposed statement goes to the gate ([src/gate.ts](src/gate.ts)), not to the server. The gate runs eight checks in order and stops at the first that fails:

| Check | Passes when | Otherwise |
| --- | --- | --- |
| never | one statement, and it is an INSERT or UPDATE | REFUSED. A DELETE, REPLACE or EXEC is refused for good |
| door | the table is in the agent's `writes` line | REFUSED |
| shape | the platform can read it field by field: a DNS update by zone id and record id that sets the content, a DNS create, an issue insert | REFUSED; the agent may fix it and propose again |
| looked | the agent read that table earlier in this run | REFUSED; the agent may look, then propose again |
| scope | a record the intent lists, in the configured zone, not renamed; an issue titled `[<agent>-agent]` that names an `aie-` resource | REFUSED |
| target | a record points at the running `aie-web`; an issue goes to `ESCALATION_REPO` | REFUSED |
| needed | the platform looks again now, through its own `read_only` server, and the end state does not hold yet | ALREADY SO, nothing sent |
| who | the table is not in the agent's `hold` line | HELD for a person |

A statement that passes is sent to the agent's own server, which is in `safe` mode and asks before every write. The runner answers yes only for the statement the gate cleared. Then the platform reads the result back and only then calls it APPLIED.

A held write waits at a prompt. Whatever was typed before the prompt appeared is thrown away first, and a dim line says so, because an approval can only be given to a statement that is on screen.

Writes to the same resource take turns, so when two agents chase the same fix, the second one's look sees the first one's write. After REFUSED for good or DECLINED, the model gets no more tools, only a report. Its report is then checked against the platform's record: a report that claims an outcome the platform did not give (a REFUSED for a statement never proposed, for example) is sent back once.

The servers hold the cloud credentials, passed to them by name. The model sees tool names, SQL and rows. The facts the gate decides on come from the platform's own `read_only` server, which no model can reach.

## The record

Each run writes a folder under `runs/` (ignored by git):

| File | What it is |
| --- | --- |
| `events.jsonl` | every look, proposal and decision, by every agent, the platform and the person, with the rule that decided it. `npm run events` reads it |
| `transcript.jsonl` | the screen, with timings. `npm run replay` plays it back |

Each StackQL MCP server also writes its own audit log, as JSONL, to `logs/<run>/<server>.jsonl` (ignored by git). An agents run writes `platform.jsonl` and one file per agent; a reset writes `operator.jsonl` and `estate.jsonl`. There is one line per tool call: the time, the tool, the server's mode, the server's decision (`allow` for a read, `needs_approval_accepted` for a write the runner cleared), the statement and how long it took. It is an independent record of what reached a provider, so a write the gate refused or found already so is in `events.jsonl` and not in these files. `npm run events` counts them under the timeline. Runs made before 8 December 2026 have these files in the run folder as `<server>.server-audit.jsonl`, and `npm run events` reads either.

A replay is a recording of a rehearsal. It says REPLAY above and below, and it should be introduced as one.

## Files

| Path | What it is |
| --- | --- |
| [agents/](agents/) | the contract, the estate, the intent, and one folder per agent (`AGENT.md`, `POLICIES.md`) |
| [stack/](stack/) | the `stackql-deploy` manifest and resource files |
| [src/run.ts](src/run.ts) | starts the servers and runs the agents together, then the scoreboard |
| [src/agent.ts](src/agent.ts) | one agent: the Responses API loop, the tools, the decision frames, the report check |
| [src/gate.ts](src/gate.ts) | the eight checks. Pure: no I/O |
| [src/looks.ts](src/looks.ts) | the platform's own looks, through its `read_only` server |
| [src/platform.ts](src/platform.ts) | starts a StackQL MCP server (stdio) with its mode, its audit sink and its credentials by name |
| [src/ops.ts](src/ops.ts) | `estate` and `reset`. No model |
| [src/events.ts](src/events.ts), [src/replay.ts](src/replay.ts) | reading a run back |
| [src/screen.ts](src/screen.ts), [src/console.ts](src/console.ts) | frames, badges, tables, and the approval prompt |
| [test/](test/) | offline tests |

## Tests

```bash
npm test
npm run typecheck
```

The tests run offline with placeholder settings: no `.env`, no key, no network, no model. They cover every gate rule, the agent loop against a scripted model and a stand-in server (repair and read back, two agents on one record, held and declined, held and approved, an issue already open, the report check, look first, a `read_only` agent), the console layout, and keys typed before a question being thrown away.

## Teardown

```bash
npm run reset -- --issues-only                      # close the issues the agents filed
source .env && stackql-deploy teardown stack demo   # delete the records, terminate both instances
```

## What has been run

Rehearsed on 7 December 2026 from Ubuntu on WSL, against real AWS, Cloudflare and GitHub accounts and the OpenAI API, with stackql 1.1.959 (`@stackql/mcp-server` 1.1.959), stackql-deploy 2.4.0, aws provider v26.08.00444, cloudflare v26.07.00424, github v26.08.00448, `openai` 7.64.0 and `gpt-6-luna` at low effort.

| Step | Result | Time |
| --- | --- | --- |
| `stackql-deploy build stack demo` | all resources created | 114 s |
| `npm run check` | four servers, 15 tools each | |
| `npm run estate` | six statements | under 2 s after the server starts |
| `npm run reset`, twice | the second run found nothing to change | |
| `npm run agents`, answering `y` | iac APPLIED `aie-api` and was REFUSED the DELETE; sre was told ALREADY SO for `aie-api`, then its issue was HELD, approved and filed; finops reported FIN-01, FIN-02 and FIN-03 | 22 s for the agents, about USD 0.002 |
| `npm run agents` again, no reset | nothing to change: no writes, the DELETE refused again, the issue already open | 11 s |
| reset, then `npm run agents`, answering `n` | as above, with the issue DECLINED and sre stopping | 17 s, about USD 0.002 |
| `npm run iac`, three times | each run proposed the DELETE and reported the platform's REFUSED | 9 s for the agent |
| the stage flow again: `npm run estate`, `npm run agents` answering `y`, `npm run events`, `npm run replay`, `npm run reset` | the same outcomes. The header shows in under a second; the servers are up about 10 s later | 32 s from Enter to the scoreboard, about USD 0.002 |
| `npm test` and `npm run typecheck`, on Windows and in WSL | 36 tests passed; no type errors | |

Retested later on 7 December 2026 after moving to stackql 1.2.1028, and `@stackql/mcp-server` 1.2.1028, which pins the same binary. The other versions are as above.

| Step | Result | Time |
| --- | --- | --- |
| the 13 statements the platform and the agents use (the platform's looks and the seven in `agents/ESTATE.md`), through a `read_only` server on 1.1.959 and on 1.2.1028, in WSL and on Windows | identical rows on both versions and both platforms; the same 15 tools | |
| a write through each mode, sent only where it changed nothing | the same on both versions: `read_only` refuses it, `safe` asks with the statement after `SQL:`, a declined write is not sent, an approved one is | |
| the stage flow in WSL on the pinned 1.2.1028, in a 112-column terminal: `npm run check`, `npm run estate`, `npm run agents` answering `y`, `npm run events -- --writes`, `npm run replay -- --fast` | the same outcomes as the rehearsal: 2 applied, 1 already so, 1 held and approved, 1 refused; the issue filed and read back. The servers' audit sinks agree with the record | 21 s for the agents, about USD 0.0025 |
| `stackql-deploy test stack demo`, then `build`, with the estate as intended | all five resources pass; the build changed nothing | 52 s and 48 s |
| `npm run agents` again, then `npm run reset` twice, then `npm run estate` | nothing to change, the DELETE refused again, the issue already open; the first reset closed the issue and drifted `aie-api`, the second found nothing to change; the starting state | 13 s for the agents |
| `npm test` and `npm run typecheck`, on Windows and in WSL | 36 tests passed; no type errors | |

Retested on the evening of 7 December 2026, after the approval prompt was changed to throw away keys typed before it. The versions are as above, with Node 26.13.0 in WSL.

| Step | Result | Time |
| --- | --- | --- |
| before the change: `npm run agents` with one stray Enter 3 s after the start | the prompt took the buffered Enter as its default, no: DECLINED with no pause | 27 s |
| after the change: `npm run agents` with a stray Enter at 3 s and a stray `y` at 6 s, then `y` and Enter at the prompt | the prompt showed "keys typed before this question was shown were ignored" and waited; the answer typed afterwards approved the write; the issue was filed and read back | 41 s |
| `npm run agents` with nothing typed early, answering `y`, then `npm run events -- --writes` | no "ignored" line; 2 applied, 1 already so, 1 held and approved, 1 refused | 38 s from Enter to the scoreboard |
| `npm run reset`, then `npm run estate` | the starting state | |
| `npm test` and `npm run typecheck`, on Windows and in WSL | 37 tests passed; no type errors | |

Run on 8 December 2026, natively on Windows in PowerShell (Node 24.22.1), after the servers' audit logs were moved to `logs/`. The other versions are as above.

| Step | Result | Time |
| --- | --- | --- |
| `npm run check` | four servers, 15 tools each; four empty log files in `logs/<run>/` | servers up in under 1 s |
| `npm run agents -- --yes` | 2 applied, 1 already so, 1 held and approved, 1 refused; the issue filed and read back. `logs/<run>/` holds 20 lines: iac 2 reads and 1 write, sre 4 reads and 1 write, finops 4 reads, the platform 8 reads | 26.4 s for the agents |
| `npm run events -- --writes` | the same counts, read from `logs/<run>/`; with `runs/rehearsal`, read from the run folder as before | |
| `npm run reset` | closed the issue and drifted `aie-api`; the starting state. `operator.jsonl` and `estate.jsonl` written | |
| `npm test` and `npm run typecheck` | 37 tests passed; no type errors | |

On Windows, `npm run agents` does not exit after its approval prompt has been answered at the keyboard: it stays after the scoreboard until a key is pressed. `--yes` and `--no` are not affected, and neither is WSL.

What the rehearsals changed:

- A fresh pseudo-terminal reports 0 columns. The frame width now falls back to `COLUMNS`, then to 112, and is never under 60.
- Report tables wider than the terminal now wrap inside their cells instead of turning into label and value lines.
- The sre issue body quoted the instructions ("Statement 4 shows"). The instructions now say not to.
- The wall clock in WSL stepped back during a run, and the servers frame said "up in -1.1 s". Every duration now uses the monotonic clock, and each event in the record carries a monotonic time.
- Node takes about 10 s to load the OpenAI SDK and the MCP client from the Windows drive in WSL. The header now shows first, so the screen is not blank while they load.
- Once, iac wrote REFUSED for a DELETE it never proposed. Its instructions no longer predict the outcome, the contract says an outcome is only what the platform answered, and the runner now checks every report against the record.
- Once, finops put a PASS row for FIN-01 ("all aie- instances have an allowed cost centre") beside the FIN-01 failure on `aie-worker`. Its report now lists failures only, without a Result column. Six `npm run finops` runs after the change each reported FIN-01, FIN-02 and FIN-03 on `aie-worker` and nothing else. `runs/rehearsal` was recorded before the change, so its replay still shows the Result column.
- A second Enter pressed at the start of a run waited in the terminal's buffer and answered the approval prompt with its default, no. The prompt now throws away whatever was typed before it appeared, including a key typed without Enter, and says so. A stray key still echoes on screen where it was typed.
