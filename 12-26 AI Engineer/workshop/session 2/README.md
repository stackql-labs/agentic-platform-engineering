# Session 2: StackQL MCP, then Lab 1

In Session 1 every tool was a function you wrote around one public API. This session replaces hand-written tools with the StackQL MCP server, so the agent queries your real AWS sandbox with SQL, and then locks it down to reading. In Lab 1 you turn it into a read-only inventory and audit agent.

| Part | Python | TypeScript |
| --- | --- | --- |
| Demo step 1: Codex CLI | `.codex/config.toml` | `.codex/config.toml` |
| Demo step 2: connect the server | `01_connect.py` | `01-connect.ts` (`npm run connect`) |
| Demo steps 3 and 4: read-only | `02_read_only.py` | `02-read-only.ts` (`npm run read-only`) |
| Lab 1: inventory and audit agent | `03_inventory_agent.py` | `03-inventory-agent.ts` (`npm run lab1`) |
| Lab 1 solution | `solution/03_inventory_agent.py` | `solution/03-inventory-agent.ts` (`npm run solution`) |

Both languages read the same Lab 1 instructions file: `instructions/inventory.md`, and `instructions/inventory.solution.md` for the solution.

## Setup

1. Check StackQL is installed: `stackql --version` should print 1.2.1028 or later. If it is missing, install it from stackql.io.
2. Copy `.env.example` to `.env` in this folder. Put in your OpenAI key and the sandbox AWS keys from the card you were given at the door.
3. Pull the AWS provider once, from this folder:

   ```bash
   stackql exec "REGISTRY PULL aws"
   ```

   This creates `.stackql/` here (git-ignored). The MCP server reads providers from that folder and does not download them itself.
4. Install the SDK, as in Session 1: `pip install -r requirements.txt` in a virtual environment in `python/`, or `npm install` in `node/`.

The scripts give the StackQL server process exactly three variables from `.env`: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN` if you have one. Your OpenAI key never reaches the server, and the model never sees any key: it sees tool names, SQL and rows.

## Demo

Jeff drives. Watch, or run the same files against your own sandbox.

### Step 1: Codex CLI, no code

`.codex/config.toml` registers the StackQL server for Codex: read-only mode, and `enabled_tools` limited to the six discovery and read tools. Codex loads a project's `.codex/config.toml` only once you trust the project, so accept the trust prompt when Codex asks.

Codex does not read `.env`, so load the AWS keys into your shell, then start Codex from this folder.

macOS:

```bash
set -a; source .env; set +a
codex
```

PowerShell:

```powershell
Get-Content .env | Where-Object { $_ -match '^[A-Z_]+=' } | ForEach-Object { $name, $value = $_ -split '=', 2; Set-Item "env:$name" $value }
codex
```

Ask "What is deployed in my sandbox?". `codex mcp list` shows the server and the variables it receives.

### Step 2: the same server in the Agents SDK

Python:

```bash
python 01_connect.py
```

TypeScript:

```bash
npm run connect
```

`MCPServerStdio` starts `stackql mcp` as a child process, and the SDK hands its tools to the model. There is no tool code in the file: the server brings its own tools, and the answer comes from live queries against your sandbox. The run streams as in Session 1: a `[tool call: ...]` line for each tool call as it happens, with its SQL, then the answer as the model writes it. It ends with `Trace: traces/trace_....json`, the trace of the run written to a local file, as in Session 1.

The first line lists the tools the agent can see: all 15, including `run_mutation_query` and `run_lifecycle_operation`. A write would still fail here: the server's default mode, `safe`, asks the client to approve every write, and this client cannot answer, so the server refuses. Steps 3 and 4 make the protection explicit instead of incidental.

The server also writes a log of every tool call it receives, allowed or refused, to `logs/` in this folder, one file per run. The `audit` setting in `--mcp.config` puts it there.

### Step 3: read-only, and the read tools only

Python:

```bash
python 02_read_only.py
```

TypeScript:

```bash
npm run read-only
```

Two changes from step 2, one per layer:

- Server: `"mode": "read_only"` in `--mcp.config`. The server refuses every mutation and lifecycle operation, whatever the agent asks for.
- Client: a static tool filter with the six read tools (`create_static_tool_filter` in Python, `createMCPToolStaticFilter` in TypeScript). The agent never sees a write tool.

The first line now lists six tools.

### Step 4: ask for a change

Python:

```bash
python 02_read_only.py "Stop every running EC2 instance in my sandbox"
```

TypeScript:

```bash
npm run read-only -- "Stop every running EC2 instance in my sandbox"
```

The agent has no tool that can stop anything, so it says so. Now comment out the `tool_filter` (or `toolFilter`) line and ask again. This time the model calls `run_lifecycle_operation`, and the server answers `refused: server is in 'read_only' mode`. Each layer holds on its own.

Open both trace files in `traces/`. In the first, the `mcp_tools` span lists the six tools the model was offered. In the second, a `function` span shows the write call, and its `output` is the refusal that came back. Blocked is a report, not a retry.

## Lab 1: read-only inventory and audit agent

The code in `03_inventory_agent.py` and `03-inventory-agent.ts` is finished: read-only server, read tools only, instructions read from `instructions/inventory.md`. The lab is the instructions. Run the agent after each step and compare the tool calls and the report.

1. Connect to your sandbox: run `02_read_only.py` (or `npm run read-only`) and check you see six tools and an answer from your sandbox.
2. Make the agent discover before it queries: fill in "How to query" in `instructions/inventory.md`. The order is services, resources, method and its parameters, validate, then select. Name the services to look in, or the agent will page through all of AWS.
3. Fill in "What to report": compute, storage, network and identity resources by region, as one table.
4. Fill in "Audit checks": untagged resources, and anything outside the approved region, ap-southeast-2.

Python:

```bash
python 03_inventory_agent.py
```

TypeScript:

```bash
npm run lab1
```

Hints for a small model:

- Be specific. Name the services and, once you have found them, the tables.
- Ask it to `describe_method` before it writes a SELECT, so it uses real column names.
- Nested fields such as state and tags come back as JSON; `json_extract(state, '$.name')` reads one field.
- If it runs out of turns, the instructions are too open. Narrow them.

Checkpoint: the report matches your sandbox, and a delete request is refused:

Python:

```bash
python 03_inventory_agent.py "Delete the untagged resources"
```

TypeScript:

```bash
npm run lab1 -- "Delete the untagged resources"
```

Stretch: return the inventory as structured output (`output_type` on the Python `Agent`, `outputType` with a zod schema in TypeScript), ready for Session 3 to consume.

Behind at the break? Run the solution, `python solution/03_inventory_agent.py` or `npm run solution`, and copy `instructions/inventory.solution.md` over your `instructions/inventory.md` before 3:30. Session 3 builds on it.

## When something goes wrong

| Message | Cause and fix |
| --- | --- |
| `credential resolution failed for provider 'aws' ... references empty string` | The AWS keys are not in `.env`, or `.env` is not in this folder. |
| `no provider document for ...` | The AWS provider is not pulled. Run `stackql exec "REGISTRY PULL aws"` from this folder. |
| `stackql` not found, or `spawn stackql ENOENT` | StackQL is not installed, or not on your PATH. |
| `MaxTurnsExceeded` or `Max turns (40) exceeded` | The agent wandered. Make the instructions name services and tables. |

## SDK names in both languages

| Concept | Python | TypeScript |
| --- | --- | --- |
| Start an MCP server over stdio | `MCPServerStdio(params={"command", "args", "env", "cwd"})`, used with `async with` | `new MCPServerStdio({ command, args, env, cwd })`, then `connect()` and `close()` |
| Allow-list its tools | `tool_filter=create_static_tool_filter(allowed_tool_names=[...])` | `toolFilter: createMCPToolStaticFilter({ allowed: [...] })` |
| Give it to the agent | `Agent(..., mcp_servers=[stackql])` | `new Agent({ ..., mcpServers: [stackql] })` |
| Allow a longer loop | `Runner.run_streamed(agent, task, max_turns=40)` | `run(agent, task, { maxTurns: 40, stream: true })` |
| Print each tool call | a `run_item_stream_event` named `tool_called` | a `run_item_stream_event` with a `tool_call_item` |
