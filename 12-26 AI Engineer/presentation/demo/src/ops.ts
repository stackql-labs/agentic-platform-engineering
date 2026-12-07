/**
 * The operator's side. No model anywhere in this file.
 *
 *   npm run estate                  what is live now, against the intent: the before and after view
 *   npm run reset                   the demo's starting state: close the issues agents filed, and
 *                                   make the "3am console change" (aie-api points at an address
 *                                   nothing runs on). Safe to run twice
 *   npm run reset -- --issues-only  close the issues, leave DNS alone
 *
 * The estate view reads through a read_only StackQL server. The reset writes through a
 * full_access one: a person running a script is the one writer here nobody gates.
 */
import path from 'node:path';

import { cfg, newRunDir, requireSettings } from './config.ts';
import { badge, bold, dim, green, grey, red, yellow } from './console.ts';
import { openLedger, record } from './ledger.ts';
import { Looks, SQL } from './looks.ts';
import { frame, openTranscript, say, secs } from './screen.ts';
import { intendedHosts } from './spec.ts';

const str = (v: unknown): string => (v === null || v === undefined || v === 'null' ? '' : String(v));
const pad = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - s.replace(/\x1b\[[0-9;]*m/g, '').length));

function columns(headers: string[], rows: string[][]): string[] {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').replace(/\x1b\[[0-9;]*m/g, '').length)));
  return [headers.map((h, i) => bold(pad(h, widths[i]))).join('  '), ...rows.map((r) => r.map((c, i) => pad(c, widths[i])).join('  '))];
}

async function estate(runDir: string, title = 'the estate, live'): Promise<void> {
  const t = performance.now();
  const { startPlatform } = await import('./platform.ts');
  const server = await startPlatform({ label: 'estate', mode: 'read_only', runDir });
  try {
    const looks = new Looks(server, 'operator');
    const [instances, records, tagRows, typeRows, issues] = await Promise.all([
      looks.instances(),
      looks.records(),
      server.select(SQL.tags()).then((r) => r.rows ?? []),
      server.select(SQL.types()).then((r) => r.rows ?? []),
      looks.openIssues(),
    ]);
    const ours = instances.filter((i) => i.name.startsWith(cfg.prefix));
    const web = ours.find((i) => i.name === cfg.webName && i.state === 'running');
    const intended = intendedHosts();
    const tag = (id: string, key: string) => str(tagRows.find((r) => r.resource_id === id && r.key === key)?.value);
    const type = (id: string) => str(typeRows.find((r) => r.instance_id === id)?.instance_type);

    const hostRows = records
      .filter((r) => r.name.startsWith(cfg.prefix))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((r) => {
        const host = r.name.replace(`.${cfg.zone}`, '');
        const reaches = ours.find((i) => i.ip && i.ip === r.content);
        const listed = intended.includes(host);
        const verdict = listed
          ? web && r.content === web.ip
            ? green('as intended')
            : red(bold('DRIFTED')) + red(`  intent: ${web?.ip ?? 'the running aie-web'}`)
          : reaches
            ? yellow('not in the intent')
            : red(bold('DANGLING')) + red('  not in the intent');
        return [r.name, r.content, reaches ? reaches.name : red('nothing'), r.comment, verdict];
      });

    const instRows = ours.map((i) => {
      const cc = tag(i.instanceId, 'cost-centre');
      const ty = type(i.instanceId);
      const named = records.filter((r) => r.content === i.ip).map((r) => r.name.replace(`.${cfg.zone}`, ''));
      return [
        i.name,
        i.instanceId,
        /nano|micro/.test(ty) ? ty : yellow(ty || '?'),
        i.state === 'running' ? green(i.state) : yellow(i.state),
        i.ip || dim('none'),
        ['devrel', 'platform'].includes(cc) ? cc : yellow(cc || 'none'),
        named.length ? named.join(', ') : i.ip ? yellow('no hostname') : dim('-'),
      ];
    });

    const agentIssues = issues.filter((i) => /^\[[a-z]+-agent\]/.test(i.title));
    frame(title, [
      bold('hostnames') + dim(`   cloudflare: A records in ${cfg.zone}, joined to aws by address`),
      ...columns(['hostname', 'points at', 'reaches', 'owner repo', 'against the intent'], hostRows),
      '',
      bold('instances') + dim(`   aws: ${cfg.region}`),
      ...columns(['name', 'id', 'type', 'state', 'public ip', 'cost-centre', 'named by'], instRows),
      '',
      `${bold('issues')}   ${agentIssues.length === 0 ? dim(`no open agent issues in ${cfg.escalationRepo || '(ESCALATION_REPO not set)'}`) : agentIssues.map((i) => `#${i.number} ${i.title}`).join('   ')}`,
      '',
      dim(`${looks.count + 2} statements across aws, cloudflare and github, read live in ${secs(performance.now() - t)}. No state file.`),
    ], { edge: grey, lead: badge('ESTATE', 240) });
  } finally {
    await server.close();
  }
}

async function reset(runDir: string, issuesOnly: boolean): Promise<void> {
  const { startPlatform } = await import('./platform.ts');
  const server = await startPlatform({ label: 'operator', mode: 'full_access', runDir });
  const lead = badge('PERSON', 240);
  try {
    const looks = new Looks(server, 'operator');
    const lines: string[] = [];

    // close the issues agents filed, so the escalation happens again on the next run
    if (cfg.escalationRepo) {
      const [owner, name] = cfg.escalationRepo.split('/');
      for (const issue of (await looks.openIssues()).filter((i) => /^\[[a-z]+-agent\]/.test(i.title))) {
        const sql = `UPDATE github.issues.issues SET state = 'closed' WHERE owner = '${owner}' AND repo = '${name}' AND issue_number = ${issue.number}`;
        const result = await server.mutate(sql);
        lines.push(result.ok ? `closed   #${issue.number} ${issue.title}` : red(`could not close #${issue.number}: ${result.text.slice(0, 200)}`));
        record({ actor: 'person', kind: result.ok ? 'applied' : 'failed', statement: sql, summary: `close issue #${issue.number}` });
      }
      if (lines.length === 0) lines.push(dim(`no open agent issues in ${cfg.escalationRepo}`));
    } else {
      lines.push(dim('ESCALATION_REPO is not set: no issues to close'));
    }

    // the 3am console change: aie-api points at an address nothing runs on
    if (!issuesOnly) {
      const zoneId = await looks.zoneId();
      const api = (await looks.records()).find((r) => r.name === `aie-api.${cfg.zone}`);
      if (!zoneId || !api) {
        lines.push(red(`aie-api.${cfg.zone} was not found. Build the stack first: stackql-deploy build stack demo`));
      } else if (api.content === cfg.driftIp) {
        lines.push(dim(`aie-api.${cfg.zone} already points at ${cfg.driftIp}`));
      } else {
        const sql = `UPDATE cloudflare.dns.records SET name = 'aie-api', type = 'A', content = '${cfg.driftIp}', ttl = 300, proxied = false, comment = '${api.comment}' WHERE zone_id = '${zoneId}' AND dns_record_id = '${api.id}'`;
        const result = await server.mutate(sql);
        lines.push(result.ok ? `changed  aie-api.${cfg.zone}  ${api.content} -> ${red(cfg.driftIp)}  ${dim('(the 3am console change)')}` : red(`could not change aie-api: ${result.text.slice(0, 200)}`));
        record({ actor: 'person', kind: result.ok ? 'applied' : 'failed', statement: sql, summary: `aie-api -> ${cfg.driftIp}` });
      }
    }
    frame('reset: the starting state', lines, { edge: yellow, lead, note: 'full_access, no model' });
  } finally {
    await server.close();
  }
}

async function main(): Promise<void> {
  requireSettings();
  const [command = 'estate', ...rest] = process.argv.slice(2);
  const runDir = newRunDir(command);
  openTranscript(path.join(runDir, 'transcript.jsonl'));
  openLedger(path.join(runDir, 'events.jsonl'));
  say(dim(command === 'reset' ? '  resetting the estate through a full_access StackQL server ...' : '  reading the estate through a read_only StackQL server ...'));
  if (command === 'estate') await estate(runDir);
  else if (command === 'reset') {
    await reset(runDir, rest.includes('--issues-only'));
    await estate(runDir, 'the estate, ready for the agents');
  } else throw new Error(`unknown command ${command}: use estate or reset`);
}

main().catch((error: unknown) => {
  frame('cannot run', [red(error instanceof Error ? error.message : String(error))], { edge: red });
  process.exit(1);
});
