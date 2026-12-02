/**
 * One runner for every agent. The folder you run it from is the agent:
 *
 *   cd agents/finops && node ../agent.ts            run the agent
 *   cd agents/iac    && node ../agent.ts --yes      approve its writes without asking
 *   cd agents/sre    && node ../agent.ts --check    start the server, list the tools, call no model
 *   node ../agent.ts "also check lnl-api"           add an operator request to the task
 *
 *   AGENT.md      who the agent is. Its front matter sets the StackQL server mode
 *                 (read_only or safe), the tables it may write and the scope of a write
 *   INTENT.md     what should exist (only the IaC agent has one)
 *   POLICIES.md   the rules it reports against
 *   ../ESTATE.md  shared: what the estate is and the statements that work against it
 *
 * The model is Claude, through the Anthropic SDK. Its only tools are the StackQL MCP server's,
 * started here over stdio. The server holds the cloud credentials; the model never sees them.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

import Anthropic from '@anthropic-ai/sdk';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';

import { statementFrom, writeAllowed } from './policy.ts';

type Row = Record<string, unknown>;
type Mode = 'read_only' | 'safe';

const here = path.dirname(fileURLToPath(import.meta.url));
const demoRoot = path.resolve(here, '..');
const agentDir = process.cwd();

// ---------------------------------------------------------------- configuration

// demo/.env wins over whatever the shell already exports, so the file is the whole story
const envFile = path.join(demoRoot, '.env');
if (existsSync(envFile)) {
  for (const [name, value] of Object.entries(parseEnv(readFileSync(envFile, 'utf8')))) {
    if (value) process.env[name] = value;
  }
}
// ESCALATION_REPO is owner/name. A pasted GitHub URL is accepted and trimmed to that
if (process.env.ESCALATION_REPO) {
  process.env.ESCALATION_REPO = process.env.ESCALATION_REPO.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
}

/** what the StackQL server process is given, by name. Nothing else of ours goes to it */
const SERVER_CREDENTIALS = [
  'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN',
  'CLOUDFLARE_API_TOKEN',
  'STACKQL_GITHUB_USERNAME', 'STACKQL_GITHUB_PASSWORD',
];
/** the settings a markdown file may refer to as {{ NAME }}. None of them is a secret */
const SETTINGS = ['AWS_REGION', 'CLOUDFLARE_ZONE_NAME', 'GITHUB_ORG', 'ESCALATION_REPO'];

const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const operatorRequest = process.argv.slice(2).filter((a) => !a.startsWith('--')).join(' ').trim();
const checkOnly = flags.includes('--check');
const approveAll = flags.includes('--yes');

const model = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const effort = (process.env.AGENT_EFFORT || 'medium') as 'low' | 'medium' | 'high';
const maxSteps = Number(process.env.AGENT_MAX_STEPS || 25);
/** the most text one tool result may put in front of the model */
const RESULT_LIMIT = 20_000;
/** how long to wait after a write before the model reads again */
const SETTLE_MS = 3_000;

// ---------------------------------------------------------------- the console

const colour = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: number, text: string) => (colour ? `\x1b[${code}m${text}\x1b[0m` : text);
const CYAN = 36, MAGENTA = 35, RED = 31, YELLOW = 33, GREEN = 32, GREY = 90;
const WIDTH = Math.max(60, Math.min(process.stdout.columns || 100, 110));

function wrap(line: string, width: number): string[] {
  const out: string[] = [];
  let rest = line;
  while (rest.length > width) {
    let at = rest.lastIndexOf(' ', width);
    if (at < width / 2) at = width;
    out.push(rest.slice(0, at));
    rest = rest.slice(at).trimStart();
  }
  out.push(rest);
  return out;
}

/** a coloured frame with its title in the top edge */
function frame(title: string, lines: string[], code: number, cut = false): void {
  const inner = WIDTH - 4;
  const body = lines.flatMap((line) => (cut ? [line.slice(0, inner)] : line.split(/\r?\n/).flatMap((l) => wrap(l, inner))));
  const edge = (s: string) => paint(code, s);
  const head = `\u250c\u2500 ${title} `;
  console.log(edge(head + '\u2500'.repeat(Math.max(0, WIDTH - head.length - 1)) + '\u2510'));
  for (const line of body) console.log(`${edge('\u2502')} ${line.padEnd(inner)} ${edge('\u2502')}`);
  console.log(edge('\u2514' + '\u2500'.repeat(WIDTH - 2) + '\u2518'));
}

/** rows as aligned columns, for the inside of a frame */
function grid(rows: Row[], limit = 8): string[] {
  if (rows.length === 0) return ['(no rows)'];
  const cell = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)).slice(0, 44);
  const columns = Object.keys(rows[0]);
  const shown = rows.slice(0, limit);
  const widths = columns.map((c) => Math.max(c.length, ...shown.map((r) => cell(r[c]).length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i])).join('  ');
  const out = [line(columns), line(widths.map((w) => '\u2500'.repeat(w))), ...shown.map((r) => line(columns.map((c) => cell(r[c]))))];
  if (rows.length > limit) out.push(`... ${rows.length - limit} more`);
  return out;
}

function fail(message: string): never {
  frame('cannot start', [message], RED);
  process.exit(2);
}

// ---------------------------------------------------------------- the agent, from its folder

type AgentFile = { name: string; mode: Mode; writes: string[]; scope: string; tools: string[]; body: string };

function readAgent(): AgentFile {
  const file = path.join(agentDir, 'AGENT.md');
  if (!existsSync(file)) fail(`no AGENT.md in ${agentDir}. Run this from an agent's folder, for example: cd agents/finops && node ../agent.ts`);
  const raw = readFileSync(file, 'utf8');
  const front = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const meta: Record<string, string> = {};
  for (const line of front ? front[1].split(/\r?\n/) : []) {
    const at = line.indexOf(':');
    if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  const list = (value = '') => value.split(',').map((s) => s.trim()).filter(Boolean);
  const mode = (meta.mode || 'read_only') as Mode;
  if (mode !== 'read_only' && mode !== 'safe') fail(`AGENT.md: mode must be read_only or safe, not ${mode}`);
  const writes = list(meta.writes);
  return {
    name: meta.name || path.basename(agentDir),
    mode,
    writes,
    scope: meta.scope || '',
    tools: list(meta.tools).length ? list(meta.tools) : mode === 'safe' ? ['run_select_query', 'run_mutation_query'] : ['run_select_query'],
    body: front ? raw.slice(front[0].length) : raw,
  };
}

/** {{ NAME }} in a markdown file becomes the setting of that name */
function fill(text: string): string {
  return text.replace(/\{\{\s*([A-Z_]+)\s*\}\}/g, (whole, name: string) => (SETTINGS.includes(name) ? process.env[name] || '(not configured)' : whole));
}

const agent = readAgent();
const optional = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const system = [agent.body, optional(path.join(here, 'ESTATE.md')), optional(path.join(agentDir, 'INTENT.md')), optional(path.join(agentDir, 'POLICIES.md'))]
  .filter(Boolean)
  .map(fill)
  .join('\n\n---\n\n');

// ---------------------------------------------------------------- the StackQL MCP server

const runs = path.join(agentDir, 'runs');
mkdirSync(runs, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const auditFile = path.join(runs, `${stamp}-audit.jsonl`);

const launcher = path.join(demoRoot, 'node_modules', '@stackql', 'mcp-server', 'bin', 'stackql-mcp.js');
if (!existsSync(launcher)) fail('the StackQL MCP launcher is not installed. Run `npm install` in the demo folder');

// the launcher reads ~/.stackql/.env by default. Point it at an empty file instead, so the
// server has exactly the credentials named above and nothing else
const serverEnvFile = path.join(runs, 'server.env');
if (!existsSync(serverEnvFile)) writeFileSync(serverEnvFile, '');

const serverEnv: Record<string, string> = { ...getDefaultEnvironment() };
const given: string[] = [];
const secrets: string[] = [];
for (const name of SERVER_CREDENTIALS) {
  const value = process.env[name];
  if (!value) continue;
  serverEnv[name] = value;
  given.push(name);
  if (value.length >= 12) secrets.push(value);
}
if (process.env.STACKQL_MCP_BIN) serverEnv.STACKQL_MCP_BIN = process.env.STACKQL_MCP_BIN;
/** nothing that looks like a credential is printed or reaches the model */
const scrub = (text: string) => secrets.reduce((t, secret) => t.split(secret).join('[redacted]'), text);

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [
    launcher,
    '--env.file', serverEnvFile,
    '--mcp.config', JSON.stringify({ server: { mode: agent.mode, audit: { disabled: false, format: 'jsonl', file: { path: auditFile } } } }),
  ],
  env: serverEnv,
  cwd: runs,
  stderr: 'pipe',
});
const serverLog = path.join(runs, `${stamp}-server.log`);
const stderrTail: string[] = [];
transport.stderr?.on('data', (chunk: Buffer) => {
  appendFileSync(serverLog, chunk);
  stderrTail.push(...chunk.toString().split(/\r?\n/).filter(Boolean));
  while (stderrTail.length > 10) stderrTail.shift();
});

const mcp = new Client({ name: `lunch-and-learn-${agent.name}`, version: '0.1.0' }, { capabilities: { elicitation: {} } });
let approved = 0;
let declined = 0;

// safe mode: the server asks before every write. The gate in policy.ts answers first, then a person
mcp.setRequestHandler(ElicitRequestSchema, async (request) => {
  const sql = statementFrom(String(request.params.message));
  const verdict = writeAllowed(sql, agent.writes, agent.scope);
  if (!verdict.ok) {
    declined += 1;
    frame('write refused by the runner', [sql || String(request.params.message), '', verdict.reason], RED);
    return { action: 'decline' };
  }
  frame('approval needed', [sql, '', `${verdict.reason}. The server is holding this statement until a person answers.`], YELLOW);
  let yes = approveAll;
  if (!yes) {
    const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      yes = /^y(es)?$/i.test((await prompt.question('approve? [y/N] ')).trim());
    } catch {
      yes = false;
    } finally {
      prompt.close();
    }
  }
  if (yes) approved += 1;
  else declined += 1;
  console.log(paint(yes ? GREEN : RED, yes ? 'approved' : 'declined'));
  return yes ? { action: 'accept', content: {} } : { action: 'decline' };
});

try {
  await mcp.connect(transport);
} catch (error) {
  fail(`the StackQL MCP server did not start (${error instanceof Error ? error.message : String(error)})\n${stderrTail.join('\n')}`);
}

type Outcome = { ok: boolean; text: string; rows?: Row[] };

async function callTool(name: string, args: Record<string, unknown>): Promise<Outcome> {
  try {
    // ten minutes: a call waits for the provider API, and a write waits for a person
    const result = await mcp.callTool({ name, arguments: args }, undefined, { timeout: 600_000 });
    const content = Array.isArray(result.content) ? result.content : [];
    const text = content.map((c) => (c && typeof c === 'object' && 'text' in c ? String(c.text) : '')).join('\n');
    const structured = result.structuredContent as { rows?: Row[] } | undefined;
    return { ok: result.isError !== true, text, rows: Array.isArray(structured?.rows) ? structured.rows : undefined };
  } catch (error) {
    return { ok: false, text: error instanceof Error ? error.message : String(error) };
  }
}

const listed = await mcp.listTools();
const tools: Anthropic.Beta.BetaTool[] = listed.tools
  .filter((t) => agent.tools.includes(t.name))
  .map((t) => ({ name: t.name, description: t.description ?? '', input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema }));

frame(`${agent.name} agent`, [
  `model        ${model} (effort ${effort})`,
  `server       stackql mcp, mode ${agent.mode}`,
  `tools        ${tools.map((t) => t.name).join(', ') || '(none of the tools named in AGENT.md exist on the server)'}`,
  `may write    ${agent.writes.join(', ') || 'nothing'}`,
  ...(agent.writes.length ? [`             ${agent.scope ? `only ${agent.scope}*, and ` : ''}a person approves each statement`] : []),
  `credentials  ${given.join(', ') || 'none'} (held by the server, never sent to the model)`,
  `audit        ${path.relative(agentDir, auditFile)}`,
], CYAN);

if (checkOnly) {
  frame('check', [`the server started and offers ${listed.tools.length} tools`, `the instructions are ${system.length} characters from ${agent.name}/AGENT.md, ESTATE.md and the files beside them`, 'no model was called'], GREEN);
  await mcp.close();
  process.exit(0);
}
if (tools.length === 0) fail('none of the tools named in AGENT.md exist on the server');
if (!process.env.ANTHROPIC_API_KEY) fail('ANTHROPIC_API_KEY is not set. Put it in demo/.env');

// ---------------------------------------------------------------- the loop

const anthropic = new Anthropic();
// if the model declines a turn on safety grounds, let the API retry it on a fallback model
// rather than stopping the demo. AGENT_FALLBACKS=off turns this off
const fallbacks = process.env.AGENT_FALLBACKS !== 'off';

let task = `Today is ${new Date().toISOString().slice(0, 10)}. Carry out your role against the live estate now, then give your report.`;
if (operatorRequest) task += `\n\nOperator request: ${operatorRequest}`;

const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: task }];
const usage = { input: 0, output: 0, cached: 0 };
const started = Date.now();
let report = '';
let queries = 0;

async function runTool(call: Anthropic.Beta.BetaToolUseBlock): Promise<Anthropic.Beta.BetaToolResultBlockParam> {
  const args = (call.input ?? {}) as Record<string, unknown>;
  const sql = typeof args.sql === 'string' ? args.sql : JSON.stringify(args);
  const write = call.name !== 'run_select_query' && call.name !== 'validate_select_query';
  const reply = (content: string, isError: boolean): Anthropic.Beta.BetaToolResultBlockParam => ({ type: 'tool_result', tool_use_id: call.id, content, is_error: isError });

  if (write) {
    // the gate runs before the server is asked at all
    const verdict = writeAllowed(sql, agent.writes, agent.scope);
    if (!verdict.ok) {
      declined += 1;
      frame('write refused by the runner', [sql, '', verdict.reason], RED);
      return reply(`Refused by the runner: ${verdict.reason}. Do not retry it. Put it in your report as a proposal for a person.`, true);
    }
    frame('write', [sql], MAGENTA);
  } else {
    queries += 1;
    frame(`query ${queries}`, [sql], CYAN);
  }

  const outcome = await callTool(call.name, args);
  // a provider can take a moment to list what was just written, so the next read waits for it
  if (write && outcome.ok) await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  const full = scrub(outcome.rows ? JSON.stringify(outcome.rows) : outcome.text);
  const text = full.length > RESULT_LIMIT ? `${full.slice(0, RESULT_LIMIT)}\n[cut: ${full.length - RESULT_LIMIT} more characters. Narrow the query]` : full;
  if (!outcome.ok) frame(write ? 'not written' : 'query failed', [scrub(outcome.text).slice(0, 600)], RED);
  else if (outcome.rows) frame(`${outcome.rows.length} row${outcome.rows.length === 1 ? '' : 's'}`, grid(outcome.rows).map(scrub), GREY, true);
  else frame(write ? 'written' : 'result', [scrub(outcome.text).slice(0, 600)], write ? GREEN : GREY);
  return reply(text || '(empty result)', !outcome.ok);
}

try {
  for (let step = 1; step <= maxSteps; step += 1) {
    const response = await anthropic.beta.messages.create({
      model,
      max_tokens: 16000,
      system,
      tools,
      messages,
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort },
      cache_control: { type: 'ephemeral' },
      ...(fallbacks ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    });
    usage.input += response.usage.input_tokens + (response.usage.cache_creation_input_tokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0);
    usage.cached += response.usage.cache_read_input_tokens ?? 0;
    usage.output += response.usage.output_tokens;

    const calls: Anthropic.Beta.BetaToolUseBlock[] = [];
    let text = '';
    for (const block of response.content) {
      if (block.type === 'thinking' && block.thinking) console.log(paint(GREY, wrap(block.thinking.replace(/\s+/g, ' ').slice(0, 300), WIDTH).join('\n')));
      else if (block.type === 'text') text += block.text;
      else if (block.type === 'tool_use') calls.push(block);
    }

    if (response.stop_reason === 'refusal') {
      frame('the model declined this turn', [response.stop_details?.explanation ?? 'no explanation was given'], RED);
      break;
    }
    if (response.stop_reason === 'max_tokens') {
      frame('stopped', ['the model ran out of output tokens in one turn'], RED);
      break;
    }
    // the whole turn goes back unchanged: the thinking blocks belong to this conversation
    messages.push({ role: 'assistant', content: response.content });
    if (response.stop_reason === 'pause_turn') continue;
    if (calls.length === 0) {
      report = text.trim();
      break;
    }
    if (text.trim()) console.log(paint(GREY, wrap(text.trim().replace(/\s+/g, ' ').slice(0, 300), WIDTH).join('\n')));

    // every call in the turn is answered in one message, in order
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const call of calls) results.push(await runTool(call));
    messages.push({ role: 'user', content: results });
    if (step === maxSteps) frame('stopped', [`reached AGENT_MAX_STEPS (${maxSteps}) before the report`], RED);
  }
} catch (error) {
  if (error instanceof Anthropic.AuthenticationError) frame('model error', ['the API key was rejected. Check ANTHROPIC_API_KEY in demo/.env'], RED);
  else if (error instanceof Anthropic.RateLimitError) frame('model error', ['rate limited. Wait a moment and run it again'], RED);
  else if (error instanceof Anthropic.APIError) frame('model error', [`${error.status ?? ''} ${error.message}`.trim()], RED);
  else frame('error', [error instanceof Error ? error.message : String(error)], RED);
  process.exitCode = 1;
}

await mcp.close();

if (report) {
  const reportFile = path.join(runs, `${stamp}-report.md`);
  writeFileSync(reportFile, `${report}\n`);
  console.log(`\n${paint(GREEN, '\u2500'.repeat(WIDTH))}\n${scrub(report)}\n${paint(GREEN, '\u2500'.repeat(WIDTH))}`);
  frame('done', [
    `${queries} quer${queries === 1 ? 'y' : 'ies'}, ${approved} write${approved === 1 ? '' : 's'} approved, ${declined} refused or declined, ${Math.round((Date.now() - started) / 1000)} s`,
    `tokens       ${usage.input} in (${usage.cached} from cache), ${usage.output} out`,
    `report       ${path.relative(agentDir, reportFile)}`,
    `audit        ${path.relative(agentDir, auditFile)}`,
  ], GREEN);
}
