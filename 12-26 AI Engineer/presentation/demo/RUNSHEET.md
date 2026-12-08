# Runsheet

The stage version of [README.md](README.md). Three to five minutes at the end of the talk, from Ubuntu on WSL. Timings are from the rehearsals on 7 December 2026, in a terminal 112 columns wide.

## Before the session

Open a WSL terminal at least 112 columns wide, with a font large enough for the back row. Narrower terminals work; frames shrink to fit, down to 60 columns.

```bash
cd "/mnt/c/LocalGitRepos/stackql/demo-repos/agentic-platform-engineering/12-26 AI Engineer/presentation/demo"
npm run reset
npm run estate
clear
```

`npm run reset` closes any issues the agents filed and points `aie-api` at 203.0.113.99, the "3am console change". It takes about 10 s and is safe to run twice. `npm run estate` should then show:

| Hostname | Against the intent |
| --- | --- |
| `aie-api` | DRIFTED |
| `aie-app` | as intended |
| `aie-legacy` | DANGLING |

It should also show `aie-worker` with cost centre `tbc` and "no hostname", and "no open agent issues".

If `aie-api` is not found, the stack is gone: `source .env && stackql-deploy build stack demo` (about 2 minutes), then `npm run reset`.

## On stage

| Step | Command | Takes | Say |
| --- | --- | --- | --- |
| 1, optional | `npm run estate` | 7 s | The live estate, read with SQL across AWS, Cloudflare and GitHub. No state file. Someone changed `aie-api` at 3am. |
| 2 | `npm run agents` | about 35 s, plus talking | See below |
| 3 | `npm run events -- --writes` | 1 s | One record of every proposal and decision, with who decided and why. The servers' own audit sinks agree. |
| 4, if there is time | `npm run agents` | about 20 s | Run it again: nothing to do. Converged, the DELETE refused again, the issue already open. |

### Step 2, as it happens

| After Enter | On screen | Point at |
| --- | --- | --- |
| 1 s | the header | three agents, three jobs, one contract (the same hash for all three). Keys stay inside the servers. The gate decides every write |
| 10 s | 4 StackQL MCP servers | each agent has its own server, in its own mode. The fourth (GATE) is the platform's own `read_only` server: the gate's facts come from there, where no model can reach |
| 14 s | cyan look frames from all three | query before mutation: every agent reads the live state first |
| 18 s | iac APPLIED | before, after, "verified by a platform look 1.3 s later" |
| 19 s | iac REFUSED | the DELETE of `aie-legacy`: never-destroy. The other checks are not reached. Destruction belongs to people |
| 20 s | sre ALREADY SO | sre wanted the same fix. The platform looked again: "iac changed it 2.4 s ago". Nothing sent |
| 21 s | sre HELD, and the prompt `approve as <you>? [y/N]` | all eight checks passed except `who`: an issue waits for a person. Type `y`, then Enter |
| 7 s after `y` | sre APPLIED | the issue number and link, read back from GitHub (it takes GitHub a few seconds to list it) |
| 2 s later | the reports, then the scoreboard | 2 applied, 1 already so, 1 held for a person, 1 refused. About 22 s of agent time and USD 0.002 |

The header stays on screen for about 10 s while Node loads the SDKs from the Windows drive. That is the time to read the header aloud.

What changes from run to run:

- iac or sre may reach `aie-api` first. The other one gets ALREADY SO either way.
- The wording of the reports, and an occasional grey `thinks` line (the model's reasoning summary). The outcomes do not change.
- If a report claims an outcome the platform never gave, a yellow `checked  report sent back` line appears and the agent tries again. That is the report check working.
- Typing `n` instead of `y` is a good outcome too: DECLINED, sre reports it and stops, and nothing is filed.
- A dim line above the prompt, `keys typed before this question was shown were ignored`, means a key was pressed while the run was going. It was thrown away and the prompt is still waiting for you.

## If something fails on stage

| Problem | Do this |
| --- | --- |
| no network, or a provider or the model errors | `npm run replay -- runs/rehearsal --fast` (8 s). It plays the last full rehearsal under a REPLAY banner. Say that it is a recording. |
| the run hangs at the prompt | it is waiting for `y` or `n` and Enter |
| the estate is not in its starting state | `npm run reset` (10 s), then run again |

`runs/rehearsal` is a copy of the rehearsal run from 7 December, on this machine only (`runs/` is not in git). `npm run replay` with no folder plays the latest run, which is the wrong one if the live run just failed.

## After the session

```bash
npm run reset -- --issues-only
source .env && stackql-deploy teardown stack demo
```

The first closes the issue the demo filed. The second deletes the three records and terminates both instances (about 80 s).
