# Runsheet: Query before mutation

AI Engineer Sydney, Tuesday 8 December 2026, 12:40 PM. 18 minutes, 21 slides, one live demo at slide 19. This sheet has the clock, what to say on each slide, the demo script, and what to do when something goes wrong. It comes from a rehearsal on 7 December 2026: every slide was read and rendered, and the demo was run live seven times from Ubuntu on WSL. Two things the rehearsal found were fixed the same evening and retested: the approval prompt, and the speaker notes on five slides. The results are at the end.

The demo's own short sheet is [demo/RUNSHEET.md](demo/RUNSHEET.md) and its reference is [demo/README.md](demo/README.md). Where the timings differ, use the ones here: they are the newest.

## The clock

The plan ends at 17:30 and leaves 30 seconds spare. Put a phone timer where you can see it and check it at these four points.

| Timer shows | You should be |
| --- | --- |
| 5:45 | leaving slide 10 (the list of eight) |
| 11:45 | on slide 19, switching to the demo |
| 16:30 | back in the deck on slide 20 |
| 17:30 | finished |

If you are behind:

| At | Behind by | Do this |
| --- | --- | --- |
| slide 10 | 30 s or more | one sentence each on slides 13, 14 and 15 (saves about 60 s) |
| slide 19 | 30 s or more | skip the two files, go straight to the terminal (saves 40 s) |
| slide 19 | 90 s or more | also skip the record command; read the scoreboard and go back to the deck (saves 60 s more) |
| slide 20 | any | say the ordered checklist only, then thank you |

The speaker notes under slides 3 and 4 carry clock times from an older plan ("0:30 to 2:15", "2:15 to 4:00"). Ignore them.

## Before the talk

Three passes. Each one is short, and the last one sets up the screen.

### In the morning, before you leave (5 minutes)

```bash
cd "/mnt/c/LocalGitRepos/stackql/demo-repos/agentic-platform-engineering/12-26 AI Engineer/presentation/demo"
npm run check     # 10 s. No model, no cloud. Expect four servers, 15 tools each
npm run estate    # 7 s. Reads AWS, Cloudflare and GitHub
```

`npm run estate` should show this. It did at 20:46 on 7 December, after the last rehearsal run.

| Row | Expect |
| --- | --- |
| `aie-api` | DRIFTED, pointing at 203.0.113.99 |
| `aie-app` | as intended |
| `aie-legacy` | DANGLING, not in the intent |
| `aie-worker` | cost centre `tbc`, no hostname |
| issues | no open agent issues |

If `aie-api` is not found, the stack is gone: `source .env && stackql-deploy build stack demo` (about 2 minutes), then `npm run reset`.

### At the venue, on the network you will present on (30 to 45 minutes before)

One full dress run. It proves that OpenAI, AWS, Cloudflare and GitHub are all reachable from that network, and it tells you how slow the model is today.

```bash
npm run estate
npm run agents              # answer y. Note how many seconds pass before the prompt
npm run events -- --writes
npm run reset               # 10 s. Closes the issue and drifts aie-api again
```

If the venue network fails or the prompt takes more than a minute, move to your phone hotspot and do the dress run again there.

### Five minutes before you go on

1. Laptop: on power, sleep off, notifications off, display set to duplicate so the projector shows what you see.
2. VS Code: close every tab, then open two files and zoom in until the back row could read them. Hide the sidebar. Check that `.env` is not open anywhere.
   - [demo/agents/CONTRACT.md](demo/agents/CONTRACT.md) (17 lines, fits one screen)
   - [demo/src/gate.ts](demo/src/gate.ts), scrolled to the top (the comment on lines 1 to 23)
3. Windows Terminal, Ubuntu, three tabs, each one in the demo folder. `tput cols` should say 112 or more. Less than that still works (frames shrink, down to 60), but look at it first.
4. Tab 1: run `npm run reset`, then `clear && npm run estate`. Then type `npm run agents` and do not press Enter. The estate table stays on screen above it.
5. Tab 2: type `npm run events -- --writes` and do not press Enter.
6. Tab 3, the fallback: type `npm run replay -- runs/rehearsal` and do not press Enter.
7. Go back to tab 1. Put PowerPoint in presenter view on slide 1.

If the estate table appears in step 4, the cloud keys, the network and the WSL clock are fine. It does not call the model; the dress run covered that.

If `npm run estate` fails with an AWS signature or expiry error after the laptop has slept, the WSL clock has drifted. The usual fixes are `sudo hwclock -s`, or `wsl --shutdown` from PowerShell and reopening the tabs. Neither was needed or tried in this rehearsal.

## Slides

Two or three things to say per slide, none of them the words on the slide. Times are the budget for the slide and the timer reading when you leave it. "Note" lines are for you, not for the room.

### 1. Title - 0:20 (leave at 0:20)

- I maintain StackQL, an open source project that queries and changes cloud APIs with SQL.
- Plan and apply was safe because a person paused between the two. Give an agent write access and that pause is gone.
- Eight patterns that put the pause back into the system, then a live run where a write is blocked.

### 2. Platform engineering - 0:35 (leave at 0:55)

- Platform engineering sits where infrastructure as code, the ops disciplines and SRE overlap. Its product is the golden path: the route a team can take without asking anyone.
- Every overlap on this slide was designed with a person in the loop: a reviewer for GitOps, an on-call engineer for drift, a release manager for progressive delivery.
- The question for the next 17 minutes: what happens to the golden path when the thing walking it is a model?

### 3. Agentic platform engineering - 0:50 (leave at 1:45)

- An agent in this talk is not a chat window. It is a program with a goal and the tools your on-call engineer already has.
- Take the example. The site is turning people away. The model's contribution is the question on the second row: a surge, or did someone lower the limit? That question decides what it queries next.
- The platform team's contribution is the last row: how far it may go. Query is first and Act is last, and this talk is about the gap between Propose and Act.

### 4. What jobs would you give it? - 0:40 (leave at 2:25)

- Nothing exotic: each row is something a team lead could hand an engineer on Monday.
- Look at the right-hand column. Three of the four bring back a document: a report, a proposed edit, a pull request. Read and propose is where most teams should start.
- Only the SRE row ends with a change to production. One of the three agents in the demo has that job.

### 5. Agentic IaC, SRE, audit and XOps - 0:40 (leave at 3:05)

- Nobody is typing a prompt. This is a workload: it runs on a schedule or an event, against the live estate, and you measure it like one: findings, fixes, cost per run.
- Trust is progressive. Start it read-only, then let it propose, then let it act inside a policy. The fourth chevron is a different colour for a reason.
- The phrase under Act is the one to remember: autonomous within policy, gated beyond it. The demo shows both halves.

### 6. What IaC was built for - 0:40 (leave at 3:45)

- Terraform dates from 2014. These assumptions were right for the time. This is not a criticism.
- In the diagram every arrow starts at one engineer: author, review, plan, apply. One writer, one direction, and a pull request as the safety mechanism.
- A state file is accurate under those assumptions, because the tool is the only thing that writes. Hold that thought.

### 7. AI changes everything - 0:40 (leave at 4:25)

- Same diagram, three more writers: a security agent, a cost agent, a copilot in the IDE. None of them goes through review, plan and apply. They write straight to the cloud.
- All four assumptions flip. The one that hurts is "one writer": state locking protects the tool from itself, not from the other three.
- So the state file is now a record of what one of four writers believed, some time ago.

### 8. Drift isn't an error - 0:40 (leave at 5:05)

- In 2015 drift was a spike on a flat line: alarm, page, reconcile, back to flat.
- With several writers there is no flat line to go back to. It is a waveform, and it is the only telemetry about what is really running.
- So the job changes from detect to decide: repair it, escalate it, or accept it. Those three verbs are in the SRE agent's prompt in the demo.

### 9. IaC in the agent era - 0:20 (leave at 5:25)

- The live, queryable infrastructure is the context you give the model. Not a file that describes it.
- Code keeps one job: declaring intent. It stops being the record of what exists.

### 10. The eight requirements - 0:20 (leave at 5:45)

- Eight patterns. None is new by itself. Together they are the contract between a platform and its agents.
- I will spend longest on 1, 6, 7 and 8. The order to adopt them in comes at the end.

Note: do not read the list. Timer check: 5:45.

### 11. 01 Query before mutation - 1:00 (leave at 6:45)

- A state file answers "what did my tool write last time". The API answers "what exists". With several writers those two answers drift apart in minutes.
- The rule: no write unless you have read the thing you are about to change, in this run. On the diagram: select, compare, and mutate only if there is drift.
- It has to be enforced, not requested. In the demo the gate refuses a write to a table the agent has not read in this run, and then the platform reads it again itself before deciding. It is the cheapest of the eight, and it prevents the most damage.

### 12. 02 Idempotent assertions - 0:45 (leave at 7:30)

- Agents retry, run in parallel and resume after a timeout without knowing whether the last call landed.
- A step, such as "create" or "add one", does damage the second time. An assertion, "this record points at that address", does not. On the diagram the same assert runs three times and two of them are no-ops.
- In the demo two agents go for the same fix. The second is told ALREADY SO and nothing is sent.

### 13. 03 Bi-temporal view - 0:35 (leave at 8:05)

- Three questions kept apart: what is, from the API now; what was, the trail of observations; what should be, the declared intent.
- A state file blends "was" and "should be" into one document and has no "is".
- Keep them separate and drift becomes a query: what changed, when, against which intent. In the demo the intent is an 18-line markdown file and "what is" is a live query.

### 14. 04 Agents as event sources - 0:35 (leave at 8:40)

- Every proposal and every decision is an event, whoever made it: an agent, the platform or a person.
- Each event carries who, what, and which rule decided. "What happened" and "why" are one record, not a log you match to a ticket afterwards.
- Audit, replay and metrics read that one log. In the demo it is a single command.

### 15. 05 Bi-plane access - 0:30 (leave at 9:10)

- IaC tools stop at the control plane: create the cluster, create the topic. What is in the topic is another tool, another credential and often another team.
- An agent working an incident needs both in one decision: the configuration and what is flowing through it.
- The provider APIs are already converging. The wall is mostly organisational.

Note: this is the one pattern the demo does not show. Do not say it does.

### 16. 06 Policy gates - 0:55 (leave at 10:05)

- The pull request bounded what a person could do by accident. An agent does not raise a pull request for each change, so the bound has to move out of a meeting and into code.
- A gate is deterministic code between propose and act. It is not a prompt: the model cannot talk its way past it, and you can unit test it.
- The four on the slide are examples. The gate in the demo has eight checks, in order, and the first "no" ends it. Pass or fail, the decision is recorded.

### 17. 07 Scoped credentials and surfaces - 0:50 (leave at 10:55)

- Two separate bounds. The credential: what the token can reach. The surface: which statements the tools will accept.
- The model never holds the key. The key lives in the server process. The model sees tool names, SQL and rows.
- The limit: a broad token turns every other guardrail into advice. The credential is the backstop for the day the policy is wrong.

Note: the diagram still says "one zone, WAF edit" and the quote says "one statement". Both are from an earlier demo. Tomorrow's demo edits DNS records in one zone, and its gate refuses every REPLACE. Say "one zone" and leave WAF and REPLACE out. The speaker notes now say the same.

### 18. 08 Recovery paths - 0:50 (leave at 11:45)

- Two things go wrong and they need opposite responses. Failed is an event, a timeout or a 500: read again and re-assert, which is safe because of pattern 2.
- Blocked is a decision: a policy or a person said no to that statement. The agent reports the exact statement and stops. An agent that rephrases until something gets through is working around the gate.
- Recovery from a block belongs to a person. And the limit: a "y" typed at a terminal is not an authenticated approval service. In production that is your change system.

Note: the demo shows a refusal that is reported and not retried, and a hold that a person approves. It does not show an operator re-asserting the declaration, so do not promise both recovery routes.

### 19. Demo - 4:45 (leave at 16:30)

- Three agents, one small live estate across AWS, Cloudflare and GitHub, all running at once. Someone changed a DNS record at 3am.
- Say it while you switch windows. The script is in the next section.

Note: the speaker notes under this slide are now a short cue card for the demo. Timer check: 11:45.

### 20. Key takeaways - 0:45 (leave at 17:15)

- Tie each line to what was just on screen. There was no state file in that demo: the API was the state. The agents had write access, through a gate and without keys. Every read and every write was SQL against provider APIs.
- The order to adopt them in, cheapest first: read before every write. Keep scoped keys out of the model. A never-destroy rule and a gate in code. Assertions instead of steps. Blocked means report. One record.
- The first two cost the least, and you can do both before you let any agent write.

Note: the abstract promises "an ordered checklist". It is not on any slide, so the second bullet is where the room gets it. The order is a suggestion built from your own notes (slide 11 calls query before mutation the cheapest; slide 17 says a broad token makes the rest advisory). Change it if you rank them differently.

### 21. Thank you - 0:15 (leave at 17:30)

- The QR code goes to the StackQL repository on GitHub.
- The demo is markdown prompts, one gate file and the record. I am around after the session.

Note: the QR code decodes to `github.com/stackql/stackql`, not to the demo. If you want to send people to the demo, say the repository name, and check first that the demo folder is pushed.

## The demo

4:45 on the clock, from 11:45 to 16:30. The run itself took 31 to 66 seconds in rehearsal. Followed as written, the script below ends at about 15:00, so about 90 seconds of this budget is slack for a slow model or a slow window switch. What the room should take away: the prompt says what the model should do, the gate decides what it can do, and one write is blocked on screen.

### What to show before the run (40 seconds)

Two files, already open. Do not open anything else on stage.

| File | Point at | Say |
| --- | --- | --- |
| [demo/agents/CONTRACT.md](demo/agents/CONTRACT.md) | rule 1, rule 5, rule 6 | This is the prompt all three agents share. Seven rules. Rule 1 is the title of the talk. This is what the model should do. None of it is enforcement. |
| [demo/src/gate.ts](demo/src/gate.ts), lines 8 to 15 | `looked`, `needed`, `who` | This is what it can do: eight checks in code, in order, and the first "no" ends it. `looked` is query before mutation, enforced. `needed` is the platform looking again for itself. `who` is where a person comes in. |

Leave these out. The run's own header shows each agent's mode and what it may propose, so the `AGENT.md` front matter does not need a tab. [demo/agents/iac/AGENT.md](demo/agents/iac/AGENT.md) is worth knowing but not showing: its step 4 tells the agent to propose the DELETE so that the gate's answer is on the record. If someone asks whether the agent chose to delete, that is the answer.

### The run, by what is on screen

Narrate by the cue, not by the second. The times are seconds after Enter, and the range is from six live runs of this scenario on 7 December.

| Cue on screen | Seen at | Say |
| --- | --- | --- |
| The estate table, already there | before Enter | This was read live a few minutes ago, with SQL, across three providers. No state file. `aie-api` is drifted: the 3am change. `aie-legacy` points at nothing and is not in the intent. |
| Press Enter once. Then hands off the keyboard | 0 s | A key pressed during the run cannot answer the prompt any more, but it still echoes on screen |
| The header frame | 0.3 s, stays about 10 s | Three agents, three jobs, one contract: the same hash for all three. Look at the server line: iac and sre are in safe mode, finops is read_only and may propose nothing. The keys stay inside the servers. |
| "4 StackQL MCP servers up" | 9 to 11 s | Four servers for three agents. The fourth, GATE, is the platform's own read-only connection. No model can reach it. That is where the gate gets its facts. |
| Nothing new | lasts 4 to 10 s | Fill: each agent now makes its first model call. The first thing each one does is read. |
| Cyan "look" frames scroll past | 13 to 20 s | Query before mutation. Every agent reads first: SQL against the live AWS, Cloudflare and GitHub APIs. |
| Green APPLIED, red REFUSED, green ALREADY SO scroll past | 19 to 29 s | Do not try to read them as they move. Say: decisions are coming back from the gate. We will read them in one place in a moment. |
| Yellow HELD frame and `approve as <name>? [y/N]` | 23 to 53 s, usually 25 to 30 | The screen stops here for as long as you like. See below. |
| After `y`: nothing new | lasts 7 to 11 s | The platform sends it through the agent's own server, then reads GitHub back before it will call it APPLIED. GitHub takes a few seconds to list a new issue. |
| Green APPLIED with an issue link, then reports, then the scoreboard | 2 to 4 s later | Read the "writes" line off the scoreboard: 2 applied, 1 already so, 1 held for a person, 1 refused. Wall time and cost are on the next line: a fraction of a cent. |

At the HELD prompt, say:

- This is the SRE agent asking to open a GitHub issue about the dangling record. It may not delete it, so it escalates.
- Read down the checks. Seven say ok. The eighth, `who`, says this table waits for a person.
- The statement at the top of the frame is exactly what I am approving. Not the agent, not a plan: this statement.

Then type `y` and Enter.

Do not read the agents' reports aloud. They are written by a small model at low effort and the wording changes every run. In one of the six runs two reports had a wrong line: finops listed a check that passed among its failures, and sre wrote that SRE-03 had passed when it had not. The decisions above them are the platform's and were the same in every run.

### The record (60 seconds)

Switch to tab 2 and press Enter on `npm run events -- --writes`. It takes half a second, fits on one screen, and has the same shape every run. This is where you make the points, top to bottom.

| Lines | Say | Pattern |
| --- | --- | --- |
| IAC proposes UPDATE, then APPLIED with "203.0.113.99 => ..." | The 3am change, repaired. Within policy, so no person was needed. Before and after are both in the record, and the "after" is the platform's own read, not the agent's word. | 01, 06 |
| IAC proposes DELETE, then REFUSED "rule never-destroy" | This is the blocked write. The gate stopped at its first check. The agent reported the exact statement for a person and did not try again. | 06, 08 |
| SRE proposes the same UPDATE, then ALREADY SO "iac changed it N s ago" | Two agents, the same fix, at the same time. The platform looked again, saw it was already true, named who did it, and sent nothing. | 02 |
| SRE proposes INSERT issue, HELD, PERSON APPROVED, APPLIED | Outside what policy can decide alone, so it waited for me. My approval is an event in the same record as the agents' proposals. | 08, 04 |
| "the servers' own audit sinks" | An independent count, kept by each server, of what reached a provider. iac one write, sre one write, finops none, the platform reads only. It agrees with the record. | 04, 07 |

Then go back to the deck. Timer check: 16:30.

### What changes from run to run

- The order of the decision frames. In one run of six, REFUSED appeared after the prompt instead of before it. This is why the points are made on the record screen, where the order does not matter.
- Which agent repairs `aie-api`. It was iac in all six runs. If sre gets there first, iac is the one told ALREADY SO. Same point.
- How long the prompt takes: 23, 25, 26, 26, 30 and 53 seconds. The 53 was one model call that took 33 seconds, with nothing new on screen for 31 of them.
- The wording of the reports, and an occasional grey "thinks" line.

### Left out on purpose

- Running the agents a second time. It shows convergence (nothing applied, the DELETE refused again), but in rehearsal the sre report on the second run listed two failures that were not real. The gate's decisions were right; the report text was wrong, on a projector. Not worth the 25 seconds.
- `npm run estate` live. Its output is already on screen from before the talk.
- Typing `n`. It works and it is a good outcome (DECLINED, nothing filed, the agent stops). `y` shows more.

## If something goes wrong

| What you see | Do this | Say |
| --- | --- | --- |
| A dim line above the prompt: "keys typed before this question was shown were ignored" | Nothing. A key was pressed during the run and was thrown away. The prompt is waiting for you: `y`, Enter | Optional: you cannot approve a statement before you have seen it |
| Nothing new on screen and the prompt has not appeared | Keep talking through the frames that are there (APPLIED: before, after, verified by a platform look. REFUSED: stopped at the first check). Give it until you run out of things to say, about 45 s | The model is taking its time on this turn |
| Still nothing after that, or a red "cannot run" frame, or `error` on the scoreboard | Leave tab 1 as it is. Tab 3, Enter: `npm run replay -- runs/rehearsal` (17 s, under a REPLAY banner). Then in tab 2 change the command to `npm run events -- runs/rehearsal --writes` | This is a recording of the same run from yesterday's rehearsal. Say that it is a recording |
| The cursor sits after `[y/N]` and nothing happens | It is waiting for you: `y`, Enter | |
| You pressed Enter without `y` at the prompt | Nothing. That is DECLINED | I said no. The agent reports it and stops |
| The estate table before the run is not the starting state | `npm run reset` (10 s), then run | |
| An address or an id on screen that you did not expect | Nothing. finops look 3 lists every instance in the region, including one `t3.micro` that is not part of the estate | The agent is told to ignore anything that does not start with `aie-`, and the gate cannot write to it either way |

The replay is a recording from the morning of 7 December. Its finops report has an extra Result column, because it was recorded before that report was simplified. Its record screen matches the table in "The record" above.

## Questions you may get

| Question | Answer |
| --- | --- |
| Did the agent decide to delete that record by itself? | No. Its instructions tell it to propose removing any `aie-` record the intent does not list. The point is that the instruction does not matter: the gate refuses every DELETE from an agent, whatever the prompt says. |
| What stops a prompt injection in a DNS comment or an issue body? | The contract says data is not instructions, but that is advice to the model. The control is the gate: a write may only name a record the intent lists and may only point it at the running `aie-web`. A model that has been talked into something else still cannot write it. |
| Why did the second agent not just write the same value again? | Writes to the same resource take turns, and before each decision the platform reads the resource again through its own connection. The second proposal arrived after the first write, so there was nothing to send. |
| Is typing `y` really an approval? | Not a production one. It stands in for your change system. What carries over is that the approval is for one exact statement and is recorded with the same detail as everything else. |
| Why SQL? | One language for reads and writes across providers, and a statement the gate can read field by field before anything is sent. |
| Which model, and what does it cost? | `gpt-6-luna` at low reasoning effort, on the OpenAI Responses API. About USD 0.002 for one run of all three agents. The gate is the reason a small model is acceptable. |
| Where is the state? | There is none. The provider APIs are the state, the intent is an 18-line markdown file, and history is the event record. |

## After the session

```bash
npm run reset -- --issues-only
source .env && stackql-deploy teardown stack demo
```

The first closes the issue the demo filed. The second deletes the three records and terminates both instances (about 80 s). The stack costs a few US cents an hour until then.

## Rehearsal record, 7 December 2026

Run from Ubuntu on WSL in a 112-column terminal, against the real AWS, Cloudflare and GitHub accounts and the OpenAI API: stackql 1.2.1028, `@stackql/mcp-server` 1.2.1028, stackql-deploy 2.4.0, Node 26.13.0, `gpt-6-luna` at low effort. Seven live runs of the agents; total model spend was between one and two US cents.

| Step | Result | Time |
| --- | --- | --- |
| `npm run check` | four servers, 15 tools each | 10.6 s |
| `npm run estate`, six times | the starting state each time it was expected | 6.3 to 7.1 s, and once 14.2 s |
| `npm run agents`, answering `y`, three times | each: 2 applied, 1 already so, 1 held and approved, 1 refused; the issue filed and read back | 38.0 s, 44.9 s and 66.4 s from Enter to the scoreboard |
| `npm run agents`, answering `n` | 1 applied, 1 already so, 1 held and declined, 1 refused; nothing filed | 30.6 s |
| `npm run agents` again with nothing left to do | 0 applied, the DELETE refused again, the issue already open. The sre report listed two SRE-03 failures that were not real | 23.4 s |
| `npm run events -- --writes`, after each run | ten events on one screen; the servers' audit counts agree | 0.5 s |
| `npm run replay -- runs/rehearsal`, and with `--fast` | plays under a REPLAY banner | 16.7 s and 7.9 s |
| `npm run events -- runs/rehearsal --writes` | the record for the recorded run | 0.3 s |
| `npm run reset`, seven times, once with nothing to change | closed each issue and drifted `aie-api`; the run with nothing to change said so | 8 to 16 s |

The stage scenario (a reset estate, all three agents) gave the same gate decisions in all six runs. Of the eighteen agent reports from those runs, sixteen were right and two, in the same run, had one wrong line each. The second run with nothing left to do had a wrong sre report as well. Earlier rehearsals, and what they changed, are in [demo/README.md](demo/README.md).

The estate was left in its starting state at 21:02: `aie-api` drifted, no open agent issues. Four issues were filed by the runs that answered `y` and closed by the resets.

### What was fixed, and the retest

| Found | Fix | Retest |
| --- | --- | --- |
| One stray Enter, 3 s after the start, waited in the terminal's buffer and answered the approval prompt with its default: DECLINED with no pause (26.6 s) | [demo/src/screen.ts](demo/src/screen.ts): the prompt throws away whatever was typed before it appeared, including a key typed without Enter, and shows a dim line saying so. Input from a pipe is left alone | Live, with a stray Enter at 3 s and a stray `y` at 6 s: the line appeared, the prompt was still waiting 6 s later, and `y` then Enter approved the write; the issue was filed and read back (41.1 s). Live, with nothing typed early: no such line, the usual outcomes (38.0 s). One new offline test; 37 tests pass and the type check is clean on Windows and in WSL |
| Speaker notes on slides 2, 5 and 19 were copies of other slides' notes; slide 17's said "WAF edit" and "one REPLACE"; slide 18's said "The demo shows both" | The notes on those five slides were rewritten in the deck. Slides 2, 5 and 19 now carry the lines from this sheet | Only the five notes parts of the file changed; the other 128 are byte-identical. PowerPoint opens it without repair, reads the new notes back, and renders all 21 slides pixel-identical to before |

A stray key still echoes on screen where it was typed, so "press Enter once, then hands off" still makes for a cleaner screen. The deck before the change is the committed version: `git checkout -- "Query Before Mutation - AI Engineer Sydney 2026.pptx"` restores it.

### What is still open in the deck

None of these stops the talk.

| Slide | What |
| --- | --- |
| 3, 4 | the notes carry clock times from an older, longer plan ("0:30 to 2:15", "2:15 to 4:00") |
| 10 | two headings that say the same thing ("...REQUIREMENTS", "...REQUIRES....") |
| 17 | the diagram label "one zone, WAF edit" and the quote's "one statement" describe an earlier demo. The notes now say so |
| 20 | the ordered checklist the abstract promises is not on the slide |
| 21 | the QR code goes to `github.com/stackql/stackql`, not to the demo |

## Demo voiceover

Six lines to say while the recording plays. They follow the order things happen on screen, and they work over either clip.

- **Three agents, one live estate, all at once.** This is this morning's run, recorded. No state file, and no cloud keys in any model.
- **Everyone reads first.** Query before mutation: each agent looks at the live state, with SQL, before it proposes anything.
- **The drift is repaired.** Someone changed a DNS record at 3am. It is within policy, so no person is needed, and the platform reads it back before it calls it applied.
- **The delete is refused.** Destroying is a decision for a person. The gate says no, whatever the prompt says.
- **Two agents, the same fix, one write.** The platform looks again before it decides, sees it is already so, and sends nothing.
- **The escalation waits for a person.** It is approved, then filed. Every proposal and every decision is in one record.
