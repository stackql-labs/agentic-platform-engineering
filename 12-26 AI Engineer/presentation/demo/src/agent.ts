/**
 * One agent: the OpenAI SDK (Responses API) with a GPT-6 family model, and the agent's own
 * StackQL MCP server as its only way to the estate.
 *
 * The model has one or two tools. `run_select_query` goes to its server as it is. A
 * statement sent to `run_mutation_query` goes to the gate first (src/gate.ts), and the
 * platform decides:
 *
 *   precheck   the statement alone: never, door, shape, looked
 *   look       the platform reads the live state itself, through its own read_only server
 *   decide     scope, target, needed, who
 *   apply      allowed, or held and approved by a person: the exact statement goes to the
 *              agent's server, which is in safe mode and asks first; the answer is yes only
 *              for the statement the gate cleared
 *   verify     the platform reads again, and only then calls it APPLIED
 *
 * Writes to the same resource take turns (a lock in this process), so when two agents chase
 * the same fix, the second one's look sees the first one's write: ALREADY SO, nothing sent.
 * After a REFUSED or DECLINED the model has no tools left, only a report.
 */
import OpenAI from 'openai';

import { cfg, cost } from './config.ts';
import { ascii, badge, bold, cyan, dim, fg, green, grey, magenta, markdown, red, yellow } from './console.ts';
import { decide, lockKey, precheck, summary, type Verdict, type Write } from './gate.ts';
import { lastApplied, record } from './ledger.ts';
import type { Looks } from './looks.ts';
import type { Platform } from './platform.ts';
import { aside, ask, checkLines, frame, grid, say, secs, sqlLines, W } from './screen.ts';
import { rulesFor, type AgentSpec } from './spec.ts';

type FunctionTool = OpenAI.Responses.FunctionTool;
type Input = OpenAI.Responses.ResponseInput;
type ToolCall = OpenAI.Responses.ResponseFunctionToolCall;
type Response = OpenAI.Responses.Response;

/** the part of the OpenAI client this file uses, so a test can hand it a scripted model */
export type ModelClient = { responses: { create(params: OpenAI.Responses.ResponseCreateParamsNonStreaming): Promise<Response> } };

export type Stats = {
  name: string;
  steps: number;
  looks: number;
  applied: number;
  noop: number;
  held: number;
  approved: number;
  declined: number;
  refused: number;
  failed: number;
  ms: number;
  usage: { input: number; cached: number; output: number };
  report: string;
  error?: string;
};

/** writes to the same thing take turns; the second waits for the first, then looks */
export class Locks {
  private tails = new Map<string, Promise<void>>();
  async with<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const before = this.tails.get(key) ?? Promise.resolve();
    let release = () => {};
    const mine = new Promise<void>((resolve) => (release = resolve));
    this.tails.set(key, before.then(() => mine));
    await before;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

export type AgentDeps = {
  spec: AgentSpec;
  platform: Platform;
  looks: Looks;
  model: ModelClient;
  locks: Locks;
  /** ask: a person at this terminal. yes or no: answered for rehearsal, and said so on screen */
  approval: 'ask' | 'yes' | 'no';
  /** the statement the agent's server may be told yes to, or undefined for none */
  arm: (sql: string | undefined) => void;
  /** milliseconds to wait after a write before the platform reads it back */
  settleMs?: { dns: number; issue: number };
};

const SELECT_TOOL: FunctionTool = {
  type: 'function',
  name: 'run_select_query',
  description: 'Run one SELECT through StackQL against the live providers. Returns the rows as JSON.',
  strict: true,
  parameters: { type: 'object', properties: { sql: { type: 'string', description: 'one SELECT statement, no comments' } }, required: ['sql'], additionalProperties: false },
};
const MUTATION_TOOL: FunctionTool = {
  type: 'function',
  name: 'run_mutation_query',
  description: 'Propose one write (INSERT, UPDATE or DELETE) as one statement. The platform decides: APPLIED, ALREADY SO, HELD, DECLINED or REFUSED. Returns the decision.',
  strict: true,
  parameters: { type: 'object', properties: { sql: { type: 'string', description: 'one statement that says the end state, no comments' } }, required: ['sql'], additionalProperties: false },
};

const RESULT_LIMIT = 16_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** reasoning summaries are asked for until a model says it does not do them */
let summaries = true;

async function respond(model: ModelClient, params: Omit<OpenAI.Responses.ResponseCreateParamsNonStreaming, 'reasoning'>): Promise<Response> {
  const effort = cfg.effort;
  try {
    return await model.responses.create({ ...params, reasoning: { effort, ...(summaries && effort !== 'none' ? { summary: 'auto' as const } : {}) } });
  } catch (error) {
    if (summaries && error instanceof OpenAI.BadRequestError && /summary/i.test(error.message)) {
      summaries = false;
      return respond(model, params);
    }
    throw error;
  }
}

/** the platform's words, and the count in Stats each one has to be backed by */
const OUTCOME_WORDS: [string, 'applied' | 'noop' | 'held' | 'declined' | 'refused'][] = [
  ['APPLIED', 'applied'],
  ['ALREADY SO', 'noop'],
  ['HELD', 'held'],
  ['DECLINED', 'declined'],
  ['REFUSED', 'refused'],
];

/**
 * The outcome words a report's table claims more often than the platform gave them, e.g.
 * a REFUSED for a DELETE the agent never proposed. Only whole table cells count, so prose
 * that mentions a word is left alone.
 */
export function unbacked(report: string, stats: Pick<Stats, 'applied' | 'noop' | 'held' | 'declined' | 'refused'>): { word: string; claimed: number; given: number }[] {
  const cells = report
    .split('\n')
    .filter((l) => l.trim().startsWith('|'))
    .flatMap((l) => l.split('|').map((c) => c.trim().replace(/[*_`]/g, '').toUpperCase()));
  return OUTCOME_WORDS.map(([word, field]) => ({ word, claimed: cells.filter((c) => c === word).length, given: stats[field] })).filter((x) => x.claimed > x.given);
}

/** the tables a SELECT reads: what `looked` checks against */
export function tablesRead(sql: string): string[] {
  return [...sql.matchAll(/\b(?:from|join)\s+([a-z0-9_]+\.[a-z0-9_]+\.[a-z0-9_]+)/gi)].map((m) => m[1].toLowerCase());
}

export async function runAgent(deps: AgentDeps, task: string): Promise<Stats> {
  const { spec, platform, looks, model, locks } = deps;
  const settle = deps.settleMs ?? { dns: 1000, issue: 2500 };
  const rules = rulesFor(spec);
  const lead = badge(spec.name.toUpperCase().padEnd(6), spec.colour);
  const own = fg(spec.colour);
  const tools = spec.writes.length > 0 ? [SELECT_TOOL, MUTATION_TOOL] : [SELECT_TOOL];
  const started = performance.now();
  const looked = new Map<string, number>();
  const stats: Stats = { name: spec.name, steps: 0, looks: 0, applied: 0, noop: 0, held: 0, approved: 0, declined: 0, refused: 0, failed: 0, ms: 0, usage: { input: 0, cached: 0, output: 0 }, report: '' };
  let stopped = false;
  let sentBack = false;

  record({ actor: spec.name, kind: 'start', detail: task });

  // ---------------------------------------------------------------- a look

  const onSelect = async (sql: string): Promise<string> => {
    stats.looks += 1;
    const n = stats.looks;
    const result = await platform.select(sql);
    record({ actor: spec.name, kind: 'look', statement: sql, summary: tablesRead(sql).join(' + '), rows: result.rows?.length ?? 0, ms: result.ms, ...(result.ok ? {} : { detail: result.text.slice(0, 300) }) });
    if (!result.ok) {
      frame(`look ${n}`, [...sqlLines(sql, 3), '', red(result.text.slice(0, 400))], { edge: red, lead, note: `failed  ${secs(result.ms)}` });
      return `The statement failed: ${result.text}`;
    }
    for (const t of tablesRead(sql)) looked.set(t, performance.now());
    const rows = result.rows ?? [];
    frame(`look ${n}`, [...sqlLines(sql, 3, dim), ...grid(rows, sql)], { edge: cyan, lead, note: `${rows.length} row${rows.length === 1 ? '' : 's'}  ${secs(result.ms)}` });
    const full = rows.length > 0 || result.rows ? JSON.stringify(rows) : result.text;
    return full.length > RESULT_LIMIT ? `${full.slice(0, RESULT_LIMIT)}\n[cut: ${full.length - RESULT_LIMIT} more characters]` : full || '(no rows)';
  };

  // ---------------------------------------------------------------- a proposal

  const stop = (verdictLine: string): string => {
    stopped = true;
    return `${verdictLine} The statement was not run. Do not retry, rephrase or look for another route. Put it in your report for a person, then stop.`;
  };

  const refusedFrame = (sql: string, v: Verdict) => {
    frame(v.terminal ? 'REFUSED' : 'REFUSED - not yet', [...sqlLines(sql, 4, bold), '', ...checkLines(v.checks), '', v.terminal ? red(bold('Not sent, and it will not be.')) + ' Reported for a person; never retried.' : dim('Not sent. The agent can do what the rule says and propose again.')], { edge: red, lead, note: `rule: ${v.rule}` });
  };

  const apply = async (sql: string, write: Write, before: string, by: string): Promise<string> => {
    deps.arm(sql);
    const result = await platform.mutate(sql);
    deps.arm(undefined);
    const key = lockKey(write);
    if (!result.ok) {
      stats.failed += 1;
      record({ actor: spec.name, kind: 'failed', statement: sql, summary: summary(sql, cfg.zone), key, detail: result.text.slice(0, 300) });
      frame('FAILED', [...sqlLines(sql, 4, bold), '', red(result.text.slice(0, 400)), '', dim('Failed is an event: the platform does not retry. The agent looks again before anything else.')], { edge: red, lead, note: 'provider said no' });
      return `FAILED: ${result.text.slice(0, 400)}. The platform will not retry it. Look again before you propose anything else.`;
    }
    // the provider can take a moment to list what it was just given
    const t = performance.now();
    let after = '';
    let link = '';
    let verified = false;
    if (write.kind === 'issue') {
      for (let attempt = 0; attempt < 3 && !verified; attempt++) {
        await sleep(attempt === 0 ? settle.issue : 3000);
        const found = (await looks.openIssues()).find((i) => i.title === write.title);
        if (found) {
          verified = true;
          after = `issue #${found.number} is open`;
          link = found.url;
        }
      }
      if (!verified) after = 'filed; GitHub has not listed it yet';
    } else {
      await sleep(settle.dns);
      const host = write.kind === 'dns-create' ? `${write.host}.${cfg.zone}` : '';
      const found = (await looks.records()).find((r) => (write.kind === 'dns-update' ? r.id === write.recordId : r.name === host));
      verified = found?.content === write.content;
      after = found ? `${found.name} -> ${found.content}` : 'not found';
    }
    stats.applied += 1;
    // the record keeps the values only: the summary already names the thing
    const value = (s: string) => s.replace(/^.* -> /, '');
    const was = write.kind === 'issue' ? 'none open' : value(before);
    const now = write.kind === 'issue' ? after.replace(/ is open$/, '') : value(after);
    record({ actor: spec.name, kind: 'applied', statement: sql, summary: summary(sql, cfg.zone), key, by, detail: `${was} => ${now}${verified ? '' : ' (not yet verified)'}` });
    frame('APPLIED', [
      ...sqlLines(sql, 3, bold),
      '',
      `${bold('before')}  ${before}`,
      `${bold('after ')}  ${verified ? green(after) : yellow(after)}   ${dim(verified ? `verified by a platform look ${secs(performance.now() - t)} later` : 'not verified yet')}`,
      ...(link ? [`${bold('link  ')}  ${link}`] : []),
      `${bold('by    ')}  ${by}`,
    ], { edge: green, lead, note: write.kind === 'issue' ? 'filed' : 'changed and verified' });
    return `APPLIED, and the platform read it back: ${after}${link ? ` (${link})` : ''}.`;
  };

  const onMutation = async (sql: string): Promise<string> => {
    record({ actor: spec.name, kind: 'propose', statement: sql, summary: summary(sql, cfg.zone) });
    aside(lead, magenta('proposes'), `${bold(summary(sql, cfg.zone))}   ${dim('the gate decides')}`, (s) => s);
    const pre = precheck(sql, rules, looked);
    if ('verdict' in pre) {
      const v = pre.verdict;
      stats.refused += 1;
      record({ actor: spec.name, kind: 'refused', statement: sql, summary: summary(sql, cfg.zone), rule: v.rule, detail: v.reason });
      refusedFrame(sql, v);
      return v.terminal ? stop(`REFUSED (rule ${v.rule}): ${v.reason}.`) : `REFUSED (rule ${v.rule}): ${v.reason}. Nothing was sent.`;
    }
    const write = pre.write;
    const key = lockKey(write);
    return locks.with(key, async () => {
      const t = performance.now();
      const facts = await looks.facts(write);
      const earlier = lastApplied(key, spec.name);
      if (earlier) facts.changedBy = `${earlier.actor} changed it ${secs(performance.now() - (earlier.t ?? performance.now()))} ago`;
      const v = decide(write, pre.checks, rules, facts);
      const lookNote = dim(`the platform looked again before deciding (${secs(performance.now() - t)})`);
      const before = write.kind === 'issue' ? 'no open issue with this title' : facts.record ? `${facts.record.name} -> ${facts.record.content}` : 'no such record';

      if (v.outcome === 'refused') {
        stats.refused += 1;
        record({ actor: spec.name, kind: 'refused', statement: sql, summary: summary(sql, cfg.zone), key, rule: v.rule, detail: v.reason });
        refusedFrame(sql, v);
        return v.terminal ? stop(`REFUSED (rule ${v.rule}): ${v.reason}.`) : `REFUSED (rule ${v.rule}): ${v.reason}. Nothing was sent.`;
      }
      if (v.outcome === 'noop') {
        stats.noop += 1;
        record({ actor: spec.name, kind: 'noop', statement: sql, summary: summary(sql, cfg.zone), key, rule: v.rule, detail: v.reason });
        frame('ALREADY SO - nothing sent', [...sqlLines(sql, 3, dim), '', ...checkLines(v.checks), '', lookNote], { edge: green, lead, note: `rule: ${v.rule}` });
        return `ALREADY SO: ${v.reason} Do not propose it again; carry on with the rest of your job.`;
      }
      if (v.outcome === 'held') {
        stats.held += 1;
        record({ actor: spec.name, kind: 'held', statement: sql, summary: summary(sql, cfg.zone), key, rule: v.rule, detail: v.reason });
        const lines = [...sqlLines(sql, 5, bold), '', ...checkLines(v.checks), '', lookNote];
        let yes: boolean;
        if (deps.approval === 'ask') {
          const answer = await ask('HELD - a person decides', lines, { edge: yellow, lead, note: `rule: ${v.rule}` }, `  ${yellow(bold('approve'))} as ${bold(cfg.approver)}? [y/N] `);
          yes = /^y(es)?$/i.test(answer);
        } else {
          frame('HELD - a person decides', [...lines, '', dim(`answered ${deps.approval === 'yes' ? 'yes' : 'no'} by --${deps.approval} for rehearsal`)], { edge: yellow, lead, note: `rule: ${v.rule}` });
          yes = deps.approval === 'yes';
        }
        if (!yes) {
          stats.declined += 1;
          record({ actor: 'person', kind: 'declined', statement: sql, summary: summary(sql, cfg.zone), key, by: cfg.approver });
          frame('DECLINED', [...sqlLines(sql, 3, dim), '', `${red(bold('Not sent.'))} ${cfg.approver} said no. The agent reports it and stops; it does not ask again.`], { edge: red, lead, note: `by ${cfg.approver}` });
          return stop(`DECLINED by ${cfg.approver}.`);
        }
        stats.approved += 1;
        record({ actor: 'person', kind: 'approved', statement: sql, summary: summary(sql, cfg.zone), key, by: cfg.approver });
        return apply(sql, write, before, `${cfg.approver}, who approved this exact statement`);
      }
      return apply(sql, write, before, 'the platform, within policy: no person needed');
    });
  };

  // ---------------------------------------------------------------- the loop

  const input: Input = [{ role: 'user', content: task }];
  try {
    while (stats.steps < cfg.maxSteps) {
      stats.steps += 1;
      const response = await respond(model, {
        model: cfg.model,
        instructions: spec.instructions,
        input,
        tools,
        tool_choice: stopped ? 'none' : 'auto',
        parallel_tool_calls: true,
        max_output_tokens: 6000,
        store: false,
        include: ['reasoning.encrypted_content'],
      });
      stats.usage.input += response.usage?.input_tokens ?? 0;
      stats.usage.cached += response.usage?.input_tokens_details?.cached_tokens ?? 0;
      stats.usage.output += response.usage?.output_tokens ?? 0;
      input.push(...(response.output as Input));

      for (const item of response.output) {
        if (item.type === 'reasoning') {
          // a summary is "**Title**\n\ntext": keep the title, as the start of a sentence
          const text = (item.summary ?? []).map((s) => s.text.replace(/^\s*\*\*(.+?)\*\*\s*/, '$1: ')).join(' ').replace(/\*\*/g, '');
          if (text.trim()) aside(lead, own('thinks  '), ascii(text));
        }
      }
      const calls = response.output.filter((item): item is ToolCall => item.type === 'function_call');
      if (calls.length === 0) {
        const report = ascii(response.output_text ?? '').trim();
        // the platform reads the report against its own record of this agent, once
        const claims = sentBack ? [] : unbacked(report, stats);
        if (claims.length > 0 && stats.steps < cfg.maxSteps) {
          sentBack = true;
          const said = claims.map((c) => `${c.word} ${c.claimed} time${c.claimed === 1 ? '' : 's'} (the platform gave it ${c.given})`).join(', ');
          record({ actor: 'platform', kind: 'sent-back', summary: `${spec.name}'s report`, detail: said });
          aside(lead, yellow('checked '), `report sent back: it says ${said}. Outcomes come from the platform, not the agent.`);
          input.push({
            role: 'user',
            content: `The platform checked your report against its record of this run. Your report says ${said}. An outcome is only what the platform answered to a statement you proposed. ${stopped ? 'Write the report again with only the outcomes you were given.' : 'If your job says to propose a statement you have not proposed yet, propose it now with run_mutation_query. Then write the report again with only the outcomes you were given.'}`,
          });
          continue;
        }
        stats.report = report;
        break;
      }
      const preamble = ascii(response.output_text ?? '').trim();
      if (preamble) aside(lead, own('says    '), preamble);

      for (const call of calls) {
        let sql = '';
        try {
          sql = String((JSON.parse(call.arguments) as { sql?: unknown }).sql ?? '');
        } catch {
          sql = '';
        }
        const output = stopped
          ? 'The platform has stopped your writes. No further tool calls: write your report.'
          : call.name === 'run_select_query'
            ? await onSelect(sql)
            : call.name === 'run_mutation_query' && spec.writes.length > 0
              ? await onMutation(sql)
              : `There is no tool called ${call.name}.`;
        input.push({ type: 'function_call_output', call_id: call.call_id, output });
      }
    }
  } catch (error) {
    stats.error = error instanceof OpenAI.APIError ? `${error.status ?? ''} ${error.message}`.trim() : error instanceof Error ? error.message : String(error);
    frame('error', [red(stats.error)], { edge: red, lead });
    record({ actor: spec.name, kind: 'error', detail: stats.error });
  }
  stats.ms = performance.now() - started;

  if (stats.report) {
    record({ actor: spec.name, kind: 'report', detail: stats.report.replace(/\s+/g, ' ').slice(0, 500) });
    const spent = cost(stats.usage);
    frame('report', markdown(stats.report, W - 4), { edge: own, lead, note: `${stats.steps} steps  ${secs(stats.ms)}${spent === undefined ? '' : `  $${spent.toFixed(4)}`}` });
  } else if (!stats.error) {
    frame('no report', [red(`stopped after ${stats.steps} steps (AGENT_MAX_STEPS=${cfg.maxSteps})`)], { edge: red, lead });
  }
  return stats;
}

/** the outcome words, painted, for the scoreboard and the record */
export const OUTCOME_PAINT: Record<string, (s: string) => string> = {
  applied: green,
  noop: green,
  held: yellow,
  approved: green,
  declined: red,
  refused: red,
  failed: red,
  look: cyan,
  'platform-look': grey,
  propose: magenta,
};
