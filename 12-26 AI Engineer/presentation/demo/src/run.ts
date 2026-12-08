/**
 * Every agent at once, in one terminal, on one estate.
 *
 *   npm run agents                  iac, sre and finops together
 *   npm run agents -- sre finops    just those
 *   npm run sre                     one agent
 *   npm run check                   start every server, list the tools; no model, no cloud call
 *
 *   --yes / --no                    answer the held write for rehearsal, and say so on screen
 *   --task "..."                    add an operator request to every agent's job
 *
 * Each agent gets its own StackQL MCP server, in its own mode, with its own audit sink. The
 * platform gets one more, read_only, for its own looks. The model gets tools, never keys.
 */
import path from 'node:path';

import type { Stats } from './agent.ts';
import { cfg, cost, newRunDir, requireModel, requireSettings } from './config.ts';
import { badge, bold, cyan, dim, green, grey, magenta, red, yellow } from './console.ts';
import { openLedger, record } from './ledger.ts';
import { Looks } from './looks.ts';
import type { Platform } from './platform.ts';
import { frame, openTranscript, say, secs } from './screen.ts';
import { agentNames, contractHash, intendedHosts, loadAgent, SHARED, type AgentSpec } from './spec.ts';

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(name);
const taskAt = argv.indexOf('--task');
const operatorRequest = taskAt >= 0 ? (argv[taskAt + 1] ?? '') : '';
const names = argv.filter((a, i) => !a.startsWith('--') && !(taskAt >= 0 && i === taskAt + 1));
const approval: 'ask' | 'yes' | 'no' = flag('--yes') ? 'yes' : flag('--no') ? 'no' : 'ask';

const tag = (spec: AgentSpec) => badge(spec.name.toUpperCase().padEnd(6), spec.colour);
const modeWord = (mode: string) => (mode === 'read_only' ? green(mode) : mode === 'safe' ? yellow(mode) : red(mode));

/** a table name, short enough for a projector */
const short = (table: string) => table.replace(/^cloudflare\.dns\.zones_dns_records$/, 'new dns records').replace(/^cloudflare\.dns\.records$/, 'dns records').replace(/^github\.issues\.issues$/, 'github issues');

function header(specs: AgentSpec[]): void {
  const lines = [
    `${bold('estate  ')}  ${cfg.prefix}* on aws (EC2, ${cfg.region}), cloudflare (A records, ${cfg.zone}) and github (owner repos)`,
    `${bold('intent  ')}  ${intendedHosts().join(' and ')} point at the running ${cfg.webName}   ${dim('agents/INTENT.md')}`,
    `${bold('model   ')}  ${cfg.model}   ${dim(`OpenAI SDK, Responses API, reasoning effort ${cfg.effort}`)}`,
    `${bold('contract')}  sha256:${contractHash()}   ${dim(`${SHARED.join(' + ')}, the same for every agent`)}`,
    '',
    ...specs.flatMap((s) => {
      const writes = s.writes.length === 0 ? dim('nothing') : s.writes.map((t) => (s.hold.includes(t) ? `${short(t)} ${yellow('(a person decides)')}` : short(t))).join(', ');
      return [`${tag(s)}  ${bold(s.job)}`, `${' '.repeat(8)}  ${dim('server')} ${modeWord(s.mode)}   ${dim('may propose')} ${writes}`];
    }),
    '',
    `${bold('keys    ')}  AWS, Cloudflare and GitHub keys stay inside each StackQL server. The model sees none`,
    `${bold('gate    ')}  every write is read by ${cyan('src/gate.ts')}, then the platform looks again and decides:`,
    `${' '.repeat(8)}  ${green('APPLIED')}  ${green('ALREADY SO')}  ${yellow('HELD')} for a person  ${red('REFUSED')}`,
  ];
  frame(`query before mutation: ${specs.length} agent${specs.length === 1 ? '' : 's'}, one estate, all at once`, lines, { edge: magenta });
}

async function main(): Promise<void> {
  const specs = (names.length > 0 ? names : agentNames()).map(loadAgent);
  requireSettings();
  if (!flag('--check')) requireModel();
  if (specs.some((s) => s.hold.includes('github.issues.issues')) && !cfg.escalationRepo) {
    say(yellow('ESCALATION_REPO is not set: an escalation will be refused by the gate (wrong-repo).'));
  }

  const runDir = newRunDir(flag('--check') ? 'check' : 'agents');
  openTranscript(path.join(runDir, 'transcript.jsonl'));
  openLedger(path.join(runDir, 'events.jsonl'));
  header(specs);

  // the SDKs load after the header, so the screen has something on it while they do
  say(dim(`  starting ${specs.length + 1} StackQL MCP servers ...`));
  const [{ Locks, runAgent }, { sameStatement, startPlatform }, { default: OpenAI }] = await Promise.all([
    import('./agent.ts'),
    import('./platform.ts'),
    import('openai'),
  ]);

  // one server per agent, one for the platform's own looks; started together
  const armed = new Map<string, string>();
  const t = performance.now();
  const [platformServer, ...agentServers] = await Promise.all([
    startPlatform({ label: 'platform', mode: 'read_only', runDir }),
    ...specs.map((s) =>
      startPlatform({
        label: s.name,
        mode: s.mode,
        runDir,
        approve: (statement) => {
          const cleared = armed.get(s.name);
          return cleared !== undefined && sameStatement(statement, cleared);
        },
      }),
    ),
  ]);
  const servers: Platform[] = [platformServer, ...agentServers];
  const serverLine = (p: Platform, lead: string, given: string) =>
    `${lead}  ${modeWord(p.mode)}${' '.repeat(10 - p.mode.length)}${dim('model gets')} ${given}${' '.repeat(Math.max(1, 42 - given.length))}${dim(`audit ${path.basename(p.auditFile)}`)}`;
  frame(`${servers.length} StackQL MCP servers up in ${secs(performance.now() - t)}`, [
    serverLine(platformServer, badge('GATE  ', 240), 'nothing: the platform\'s own looks'),
    ...agentServers.map((p, i) => serverLine(p, tag(specs[i]), specs[i].writes.length > 0 ? 'run_select_query, run_mutation_query' : 'run_select_query')),
    '',
    dim(`Each server offers ${platformServer.tools.length} tools and holds ${platformServer.credentials.length} keys. MCP audit logs in ${path.relative(process.cwd(), path.dirname(platformServer.auditFile))}`),
  ], { edge: grey });

  try {
    if (flag('--check')) {
      frame('check', [green('every server started and listed its tools'), dim('no model was called and no provider was queried')], { edge: green });
      return;
    }

    const looks = new Looks(platformServer);
    const locks = new Locks();
    const model = new OpenAI({ timeout: 120_000, maxRetries: 2 });
    let task = `Today is ${new Date().toISOString().slice(0, 10)}. Do your job against the live estate now, then give your report.`;
    if (operatorRequest) task += `\n\nOperator request: ${operatorRequest}`;

    const started = performance.now();
    const results: Stats[] = await Promise.all(
      specs.map((spec, i) =>
        runAgent(
          {
            spec,
            platform: agentServers[i],
            looks,
            model,
            locks,
            approval,
            arm: (sql) => (sql === undefined ? armed.delete(spec.name) : armed.set(spec.name, sql)),
          },
          task,
        ),
      ),
    );
    scoreboard(specs, results, looks.count, performance.now() - started, runDir);
  } finally {
    await Promise.allSettled(servers.map((s) => s.close()));
  }
}

function scoreboard(specs: AgentSpec[], results: Stats[], platformLooks: number, ms: number, runDir: string): void {
  const head = ['looks', 'applied', 'already so', 'held', 'approved', 'declined', 'refused', 'time', 'cost'];
  const cell = (n: number, paint: (s: string) => string) => (n === 0 ? dim('0') : paint(bold(String(n))));
  const widths = head.map((h) => Math.max(h.length, 7));
  const pad = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - s.replace(/\x1b\[[0-9;]*m/g, '').length));
  const lines = [
    `${' '.repeat(8)}  ${head.map((h, i) => bold(h.padEnd(widths[i]))).join('  ')}`,
    ...results.map((r, i) => {
      const spent = cost(r.usage);
      const cells = [
        cell(r.looks, cyan),
        cell(r.applied, green),
        cell(r.noop, green),
        cell(r.held, yellow),
        cell(r.approved, green),
        cell(r.declined, red),
        cell(r.refused + r.failed, red),
        secs(r.ms),
        spent === undefined ? '-' : `$${spent.toFixed(4)}`,
      ];
      return `${tag(specs[i])}  ${cells.map((c, j) => pad(c, widths[j])).join('  ')}${r.error ? `  ${red('error')}` : ''}`;
    }),
  ];
  const sum = (k: keyof Stats) => results.reduce((n, r) => n + (r[k] as number), 0);
  const total = results.reduce((n, r) => n + (cost(r.usage) ?? 0), 0);
  const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  lines.push(
    '',
    `${bold('one estate')}  ${n(results.length, 'agent')} at once: ${n(sum('looks'), 'look')} by agents, ${n(platformLooks, 'look')} by the platform before deciding`,
    `${bold('writes    ')}  ${sum('applied')} applied, ${sum('noop')} already so, ${sum('held')} held for a person, ${sum('refused')} refused`,
    `${bold('wall time ')}  ${secs(ms)} for all of them together, about $${total.toFixed(4)} of ${cfg.model}`,
    `${bold('the record')}  ${path.relative(process.cwd(), path.join(runDir, 'events.jsonl'))}   ${dim('npm run events')}`,
  );
  frame('scoreboard', lines, { edge: magenta });
  record({ actor: 'platform', kind: 'end', detail: `${results.length} agents, ${secs(ms)}` });
}

main().catch((error: unknown) => {
  frame('cannot run', [red(error instanceof Error ? error.message : String(error))], { edge: red });
  process.exit(1);
});
