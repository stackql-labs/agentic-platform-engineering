# Workshop runsheet - Building Agents That Safely Operate Real Cloud Infrastructure

Dec 3, 2026 · @Jeffrey Aven

## Summary

The afternoon runs 1:30-5:00 pm as three sessions: 180 working minutes plus a 30 minute break, assumed at 3:00 pm. Half of the working time is hands-on.

Each session keeps the lecture, demo, hands-on order from the draft outline. The changes from that outline:

- Session 1 is 30 minutes and its exercise is a code-along on the quickstart agent. The research agent build is dropped. It does not feed the labs the listing promises, and agent basics are revision for an AI Engineer audience.
- Session 2 ends with the read-only inventory and audit agent, the first deliverable in the web copy.
- Session 3 gets 90 minutes. It carries the specialisation tracks and the propose -> approve -> execute -> verify step.
- Each lab extends the previous one, so participants leave with one working agent.

## Runsheet at a glance

Times are Sydney time on Wednesday 9 December 2026. Jeff leads every block; Kieran's part in each is in the facilitation section.

| Time | Min | Session | Block | Format |
| --- | --- | --- | --- | --- |
| 1:30-1:45 | 15 | 1. Agent building with the OpenAI Agents SDK | Welcome, setup check, agents, tools and the agentic loop | Lecture |
| 1:45-2:00 | 15 | 1 | Quickstart agent, one function tool, traces | Demo and code-along |
| 2:00-2:15 | 15 | 2. MCP and tool use with StackQL | MCP, StackQL, StackQL MCP | Lecture |
| 2:15-2:30 | 15 | 2 | StackQL MCP in Codex CLI, then in the Agents SDK | Demo |
| 2:30-3:00 | 30 | 2 | Lab 1: read-only inventory and audit agent | Hands-on |
| 3:00-3:30 | 30 |  | Break |  |
| 3:30-3:45 | 15 | 3. Agentic platform engineering | IaC, SRE and XOps patterns, observe to act | Lecture |
| 3:45-4:00 | 15 | 3 | One track end to end with an approval gate | Demo |
| 4:00-4:30 | 30 | 3 | Lab 2: choose a track, find issues, recommend a response | Hands-on |
| 4:30-4:45 | 15 | 3 | Lab 3: propose, approve, execute, verify | Hands-on |
| 4:45-5:00 | 15 |  | Show and tell, repo, credits, Q&A | Wrap-up |

Lecture is 45 minutes, demo 30, hands-on 90 including the code-along, wrap-up 15. Labs 2 and 3 run as one 45 minute block, so fast finishers move on without waiting.

## Session 1: Agent building with the OpenAI Agents SDK (1:30-2:00)

By 2:00 every participant has a running agent with one tool, which Session 2 extends.

### Lecture, 1:30-1:45

Kieran runs the setup check while Jeff presents: workspace open, API key set, smoke test passing.

- Welcome, outcomes for the afternoon, how the three sessions build one agent.
- Agents, tools and the agentic loop: the model picks a tool, the tool runs, the result returns, and the loop repeats until a final answer.
- Where the OpenAI options sit: the Agents API is a managed harness run by OpenAI, the Agents SDK runs the loop inside your application ([Agents SDK overview](https://developers.openai.com/api/docs/guides/agents/sdk)).
- Why the SDK for this workshop: the MCP server process, the cloud credentials and the approval decision all stay on the participant's side.
- SDK primitives used this afternoon: `Agent`, `Runner`, function tools, MCP servers, approvals, traces.

### Demo and code-along, 1:45-2:00

Jeff types and participants run the same files from the repo, following the [Agents SDK quickstart](https://developers.openai.com/api/docs/guides/agents/quickstart?lang=python).

1. Run the quickstart agent: create an `Agent`, call `Runner.run`, print `final_output`.
2. Add one `@function_tool` that returns a canned instance list as JSON, then ask the agent what is running.
3. Open the trace and read the loop: model call, tool call, model call.

Checkpoint: the agent answers from the stub tool. The stub sets up Session 2: one hand-written tool answers one question, and StackQL MCP replaces it with live queries.

## Session 2: MCP and tool use with StackQL (2:00-3:00)

This session produces the first deliverable in the web copy: a read-only agent that reports what is deployed in the participant's sandbox.

### Lecture, 2:00-2:15

Three short introductions, ending on the read and write split that the guardrails depend on.

- MCP: servers expose tools, clients list and call them, over stdio or streamable HTTP.
- StackQL: cloud and SaaS providers as data sources accessed via SQL. SELECT observes; INSERT, UPDATE, DELETE and EXEC change.
- StackQL MCP tool surface: discovery (`list_services`, `list_resources`, `list_methods`, `describe_method`), read (`validate_select_query`, `run_select_query`) and write (`run_mutation_query`, `run_lifecycle_operation`).
- Guardrail hooks: the server's read-only mode, and a client-side allow-list of tools.

### Demo, 2:15-2:30

Both halves use OpenAI tooling against the same MCP server.

1. Codex CLI: the repo ships a project-scoped `.codex/config.toml` that registers the StackQL server with `enabled_tools` limited to discovery and read ([Codex MCP docs](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)). Ask what is deployed in the sandbox. No code is written.
2. Agents SDK: replace the Session 1 stub with `MCPServerStdio` pointing at the same command, passed to the agent as `mcp_servers` ([Agents SDK MCP guide](https://openai.github.io/openai-agents-python/mcp/)).
3. Add `create_static_tool_filter` with the same allow-list, and start the server in read-only mode.
4. Ask the agent to delete something, then show the refusal and the trace.

### Lab 1, 2:30-3:00: read-only inventory and audit agent

Participants repeat demo steps 2 and 3 against their own sandbox, then extend the agent.

- Instructions that make the agent discover before it queries: services, resources, method signature, validate, select.
- An inventory report: compute, storage, network and identity resources by region, as a table.
- Two audit checks, for example untagged resources and resources outside the approved region.

Checkpoint: the report matches the seeded sandbox, and a delete request is refused. Stretch goal: return the inventory as structured output for Session 3 to consume.

The break is the catch-up buffer. Anyone behind copies the Lab 1 solution before 3:30.

## Session 3: Agentic platform engineering (3:30-5:00)

This session covers the rest of the web copy: a specialised agent that finds issues, recommends a response, and makes one approved change.

### Lecture, 3:30-3:45

One slide per pattern, each ending on the same loop: observe -> diagnose -> propose -> approve -> execute -> verify.

- Agentic platform engineering: agents that operate the estate from live state, queried at the time of the decision.
- IaC pattern: the agent proposes a declarative change that a human can review, with stackql-deploy as the example.
- SRE pattern: detect, correlate with live state, propose a remediation, verify recovery.
- XOps patterns: FinOps, DevSecOps and CSPM, and entitlements review run the same loop with different queries and policies.
- Guardrails in layers: cloud IAM scope, MCP server mode, agent-side tool filter and approval. Query before mutation.

### Demo, 3:45-4:00

The FinOps track runs end to end in the Agents SDK.

1. The agent finds unattached volumes and estimates the monthly cost.
2. It proposes a delete. The write tools carry `require_approval`, so the run pauses with an interruption and nothing executes ([human-in-the-loop guide](https://openai.github.io/openai-agents-python/human_in_the_loop)).
3. The terminal shows the tool name and the SQL. Jeff approves and the run resumes from its saved state.
4. The agent re-runs the SELECT and reports before and after.
5. A second proposal is rejected, to show the agent handling a refusal.

### Lab 2, 4:00-4:30: choose a track

Each track is a folder in the repo with agent instructions, seed queries and a finding planted in every sandbox. The agent reports findings with evidence and a recommended response. Nothing is executed yet.

| Track | Planted finding (example) | Agent reports | Change proposed in Lab 3 |
| --- | --- | --- | --- |
| FinOps | Unattached volumes, idle oversized instance | Estimated monthly waste, owner tag | Delete the volume or stop the instance |
| SRE | Stopped instance behind a service | Impact and likely cause | Start the instance |
| CSPM | Publicly readable bucket, SSH open to 0.0.0.0/0 | Severity and exposure | Block public access or revoke the rule |
| Entitlements | Admin policy on an unused identity, stale access key | Least-privilege gap | Detach the policy or deactivate the key |

The findings are examples. Map them to the provider chosen for the sandboxes.

Checkpoint: a findings report with at least one recommended response. Stretch goal: a triage agent that hands off to the track specialists.

### Lab 3, 4:30-4:45: observe to act

The approval loop ships in the starter code, so the lab is a configuration change and a run.

1. Switch to the write credentials, take the server out of read-only mode, and add the write tools to the allow-list with approval required.
2. Ask the agent to fix the finding from Lab 2.
3. Read the proposed SQL at the prompt, approve, and check the verification query.
4. Ask again and reject.

Checkpoint: one approved change, verified by a SELECT.

### Wrap-up, 4:45-5:00

Jeff closes the session. Kieran starts the sandbox teardown after 5:00.

- Two or three volunteers show their agent, one per track if possible.
- Recap of the guardrail layers.
- Repo link, the credit redemption deadline, and when sandbox credentials are revoked.
- Acknowledgement that the workshop is supported by OpenAI, then Q&A.

## Before the day

Setup failures are the main threat to the 15 minute opening block, so everything here should be done and tested by Monday 7 December.

### Environment and repo

One prepared workspace per participant removes local installs from the day.

- [ ] Workspace: a devcontainer or Codespace in the repo with Python, `openai-agents`, the StackQL MCP server and Codex CLI installed, plus a one-command smoke test.
- [ ] Sandboxes: one isolated account or project per participant, seeded with a baseline inventory and all four planted findings. Build 30 plus 5 spares.
- [ ] Credentials: a read-only identity for Session 2, and a write identity scoped to the planted resources for Lab 3.
- [ ] Repo: a starter and a solution for each lab, one folder per track, MIT licence, pinned dependency versions and a pinned model name.
- [ ] Codex CLI: set to API key authentication as Tom's note describes, with the project-scoped config trusted.
- [ ] Dry run: Kieran runs every lab from a clean workspace on a new OpenAI account, timed against the runsheet.
- [ ] Recordings of the three demos, as the fallback for network trouble.

### OpenAI credits

Tom's instructions make each link single-use, one per person, sent privately, and redeemed by signing in at platform.openai.com.

- [ ] Count the links in Tom's file against registrations, with spares.
- [ ] Prework email: ask participants to have a platform.openai.com login ready, and send each one a link privately.
- [ ] Confirm with Tom that the 12/10/26 deadline means 10 December, the day after the workshop.
- [ ] Test what a new organisation holding only redeemed credits gets. Usage tiers are earned by credit purchases, and the [rate limits guide](https://developers.openai.com/api/docs/guides/rate-limits) does not say whether granted credits count.
- [ ] Fallback keys: a few project-scoped keys from a StackQL-owned OpenAI organisation, for anyone who cannot redeem on the day.

## Facilitation roles

Jeff presents and Kieran keeps the room moving, so no participant waits on the presenter for a setup fix.

| Block | Jeff | Kieran |
| --- | --- | --- |
| Before 1:30 | AV check, repo and runsheet on screen | Door: sandbox credentials and any undelivered credit links, handed over privately |
| Lectures | Presents | Setup check in Session 1, then one-on-one fixes |
| Demos | Drives | Watches the room, flags anyone who has fallen behind |
| Labs | Roams, answers design and prompt questions | Roams, fixes environment and credential issues, watches sandbox activity |
| Break | Resets for Session 3 | Brings stragglers to the Lab 1 checkpoint |
| Wrap-up | Leads show and tell and Q&A | Starts sandbox teardown after 5:00 |

With 30 participants and two facilitators, the checkpoints and lab solutions carry most of the support load.

## Risks and fallbacks

Each fallback has to exist before the day. None can be improvised inside a 15 minute block.

| Risk | Fallback |
| --- | --- |
| Venue Wi-Fi degrades | Recorded demos, and pairs on the connections that work |
| A participant cannot redeem credits or hits rate limits | Fallback key, or pair with a neighbour |
| OpenAI API outage | Recorded runs and traces, with local inference as the last resort |
| An agent changes something outside the lab | Write identity scoped to the planted resources, spare sandboxes |
| Labs run long | Lab solutions; trim show and tell before trimming Lab 3 |

## Open decisions

Each of these changes the plan if it lands differently.

- [ ] Break time: confirm with Web Directions. The plan assumes 3:00-3:30, and the blocks either side slide with it.
- [ ] Model access wording: the web copy says no personal model account is required, but redeeming a credit link needs a platform.openai.com sign-in. Either the fallback keys cover anyone without an account, or the copy changes.
- [ ] Cloud provider for the sandboxes, if not already fixed. It sets the planted findings and the seed queries.
- [ ] Published session titles: Tom's note keeps OpenAI out of the event title and rules out co-hosting language. "Supported by OpenAI" is the approved wording.
- [ ] Session 1 exercise: restoring a separate research agent build costs 15 minutes, which would come out of Lab 2.

## Sources

OpenAI documentation pages opened on 3 December 2026.

- [Agents SDK quickstart](https://developers.openai.com/api/docs/guides/agents/quickstart?lang=python)
- [Agents SDK overview](https://developers.openai.com/api/docs/guides/agents/sdk)
- [Agents SDK MCP guide](https://openai.github.io/openai-agents-python/mcp/)
- [Agents SDK human-in-the-loop guide](https://openai.github.io/openai-agents-python/human_in_the_loop)
- [Codex MCP docs](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- [Rate limits guide](https://developers.openai.com/api/docs/guides/rate-limits)
