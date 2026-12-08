/**
 * The record of the last agents run, as one timeline: every agent's looks, proposals and the
 * platform's decisions, with who decided and why. Then the StackQL servers' own audit sinks,
 * counted, as a second record of what reached a provider.
 *
 *   npm run events                 the last run
 *   npm run events -- --writes     proposals and decisions only
 *   npm run events -- <run dir>    another run
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { cfg } from './config.ts';
import { badge, bold, cyan, dim, green, grey, magenta, red, yellow } from './console.ts';
import type { Event } from './ledger.ts';
import { frame } from './screen.ts';
import { agentNames, loadAgent } from './spec.ts';

const argv = process.argv.slice(2);
const writesOnly = argv.includes('--writes');

function latestRun(kind: string): string | undefined {
  if (!existsSync(cfg.runsDir)) return undefined;
  const dirs = readdirSync(cfg.runsDir).filter((d) => d.endsWith(`-${kind}`) && existsSync(path.join(cfg.runsDir, d, 'events.jsonl'))).sort();
  return dirs.length ? path.join(cfg.runsDir, dirs[dirs.length - 1]) : undefined;
}

const KIND: Record<string, [string, (s: string) => string]> = {
  start: ['start', dim],
  look: ['look', cyan],
  'platform-look': ['looks again', grey],
  propose: ['proposes', magenta],
  applied: ['APPLIED', green],
  noop: ['ALREADY SO', green],
  held: ['HELD', yellow],
  approved: ['APPROVED', green],
  declined: ['DECLINED', red],
  refused: ['REFUSED', red],
  failed: ['FAILED', red],
  report: ['reports', dim],
  'sent-back': ['SENT BACK', yellow],
  error: ['error', red],
};

/** the tables a look read, by provider: "aws, 3 tables" or "cloudflare + aws, 3 tables" */
function brief(tables: string): string {
  const list = tables.split(' + ').filter(Boolean);
  const providers = [...new Set(list.map((t) => t.split('.')[0]))];
  return list.length === 1 ? list[0] : `${providers.join(' + ')}, ${list.length} tables`;
}

function main(): void {
  const given = argv.find((a) => !a.startsWith('--'));
  const dir = given ? path.resolve(given) : latestRun('agents');
  if (!dir || !existsSync(path.join(dir, 'events.jsonl'))) {
    frame('no record yet', [red('No agents run found in runs/. Run `npm run agents` first.')], { edge: red });
    process.exit(1);
  }
  const events = readFileSync(path.join(dir, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Event);
  const specs = agentNames().map(loadAgent);
  const colours = new Map<string, number>(specs.map((s) => [s.name, s.colour]));
  const jobs = new Map<string, string>(specs.map((s) => [s.name, s.job]));
  const lead = (actor: string) => badge(actor.toUpperCase().padEnd(8).slice(0, 8), colours.get(actor) ?? 240);
  // the monotonic time when the record has it: the wall clock can step during a run
  const time = (e: Event) => e.t ?? Date.parse(e.at);
  const t0 = events[0] ? time(events[0]) : 0;
  const shown = events.filter((e) => e.kind !== 'end' && (!writesOnly || !['look', 'platform-look', 'start', 'report'].includes(e.kind)));

  const lines = shown.map((e) => {
    const [word, paint] = KIND[e.kind] ?? [e.kind, dim];
    const when = `+${((time(e) - t0) / 1000).toFixed(1)} s`.padStart(8);
    let what = e.summary ?? '';
    if (e.kind === 'look') what = brief(e.summary ?? '');
    if (e.kind === 'look' || e.kind === 'platform-look') what += `  ${dim(`${e.rows ?? 0} row${e.rows === 1 ? '' : 's'}  ${((e.ms ?? 0) / 1000).toFixed(1)} s`)}`;
    if (e.kind === 'start') what = dim(jobs.get(e.actor) ?? '');
    if (e.kind === 'report') what = dim('its report, in the transcript');
    if (e.rule && e.kind !== 'held' && e.kind !== 'noop') what += dim(`  rule ${e.rule}`);
    if (e.by && (e.kind === 'approved' || e.kind === 'declined')) what += dim(`  by ${e.by}`);
    if (e.kind === 'applied' && e.detail) what += dim(`  ${e.detail}`);
    if (e.kind === 'sent-back' && e.detail) what += dim(`  says ${e.detail}`);
    // "it already points at x: iac changed it 1.1 s ago. Nothing sent" -> "iac changed it 1.1 s ago"
    if (e.kind === 'noop' && e.detail) what += dim(`  ${e.detail.replace(/\. Nothing sent$/, '').replace(/^.*: /, '')}`);
    const line = `${dim(when)}  ${lead(e.actor)}  ${paint(bold(word.padEnd(11)))} ${what}`;
    return line;
  });

  // the servers' own records: logs/<run>/<server>.jsonl, or beside the record in a run made
  // before the logs folder (<server>.server-audit.jsonl)
  const logs = path.join(cfg.logsDir, path.basename(dir));
  const inLogs = existsSync(logs);
  const from = inLogs ? logs : dir;
  const suffix = inLogs ? '.jsonl' : '.server-audit.jsonl';
  const audits = readdirSync(from).filter((f) => f.endsWith(suffix)).sort();
  const auditLines = audits.map((f) => {
    const rows = readFileSync(path.join(from, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { tool?: string; decision?: string });
    const reads = rows.filter((r) => r.tool === 'run_select_query').length;
    const writes = rows.filter((r) => r.tool === 'run_mutation_query');
    const accepted = writes.filter((r) => /accept|allow/.test(r.decision ?? '')).length;
    const label = f.slice(0, -suffix.length);
    const w = `${accepted} write${accepted === 1 ? '' : 's'} accepted`;
    return `${lead(label)}  ${String(reads).padStart(3)} reads   ${w.padEnd(18)} ${writes.length - accepted > 0 ? red(`${writes.length - accepted} refused`) : dim('0 refused')}   ${dim(f)}`;
  });

  frame(`the record: ${path.basename(dir)}`, [
    ...lines,
    '',
    bold('the servers\' own audit sinks') + dim('   what actually reached a provider, recorded by each StackQL server'),
    ...auditLines,
    ...(inLogs ? [dim(`in ${path.relative(process.cwd(), logs)}, one JSON line per tool call`)] : []),
  ], { edge: magenta, note: `${shown.length} events` });
}

main();
