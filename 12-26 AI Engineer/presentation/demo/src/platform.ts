/**
 * A StackQL MCP server, started over stdio from the npm package (`@stackql/mcp-server`).
 * Every agent gets its own, in its own mode, and the platform has one more for its own looks.
 *
 *   the keys   The server process is given the cloud credentials, by name, in its own
 *              environment, and nothing else of ours (no model key). The model sees tool
 *              names, SQL and rows. Anything that looks like a credential is scrubbed from a
 *              result before it can reach the model or the screen.
 *
 *   the mode   read_only refuses every write. safe asks before every write (an MCP
 *              elicitation request) and the answer comes from code in this process: yes only
 *              for the exact statement the gate has just cleared. full_access is used by the
 *              operator's reset script, which has no model.
 *
 *   the record Each server writes its own audit log, one JSON line per tool call, to
 *              logs/<run>/<server>.jsonl: the time, the tool, the mode, the server's decision,
 *              the statement. The run's own record is in runs/<run>. Two independent records
 *              of the same run.
 */
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';

import { cfg, demoRoot, logDir } from './config.ts';

export type Mode = 'read_only' | 'safe' | 'full_access';
export type Row = Record<string, unknown>;
export type ToolResult = { ok: boolean; text: string; rows?: Row[]; ms: number };

/** the variables a server process is given, by name. Everything else stays in this process */
export const SERVER_CREDENTIALS = [
  'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN',
  'CLOUDFLARE_API_TOKEN',
  'STACKQL_GITHUB_USERNAME', 'STACKQL_GITHUB_PASSWORD',
];

export type Platform = {
  label: string;
  mode: Mode;
  /** every tool the server offers */
  tools: string[];
  /** the credential variable names the server holds (names, never values) */
  credentials: string[];
  auditFile: string;
  select(sql: string): Promise<ToolResult>;
  mutate(sql: string): Promise<ToolResult>;
  close(): Promise<void>;
};

export type PlatformOptions = {
  label: string;
  mode: Mode;
  runDir: string;
  /** answers the server when it asks before a write (safe mode). Default: no */
  approve?: (statement: string) => boolean;
};

/** the statement inside the server's request: "Approve run_mutation_query (...)?\n\nSQL: <statement>" */
export function statementFrom(message: string): string {
  const at = message.indexOf('SQL:');
  return at < 0 ? '' : message.slice(at + 4).trim();
}

/** the same statement, whatever its line breaks and spacing */
export const sameStatement = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

const secrets: string[] = [];
/** nothing that looks like a credential leaves this process */
export const scrub = (text: string): string => secrets.reduce((t, secret) => t.split(secret).join('[redacted]'), text);

export async function startPlatform(options: PlatformOptions): Promise<Platform> {
  const { label, mode, runDir } = options;
  const launcher = path.join(demoRoot, 'node_modules', '@stackql', 'mcp-server', 'bin', 'stackql-mcp.js');
  if (!existsSync(launcher)) throw new Error('the StackQL MCP launcher is not installed. Run `npm install` in the demo folder');

  const auditFile = path.join(logDir(runDir), `${label}.jsonl`);
  const stderrFile = path.join(runDir, `${label}.server-stderr.log`);
  const serverConfig = { server: { mode, audit: { disabled: false, format: 'jsonl', file: { path: auditFile } } } };

  // the launcher reads ~/.stackql/.env by default. Give it an empty file of our own instead,
  // so the only credentials the server has are the ones named above
  const envFile = path.join(cfg.runsDir, 'server.env');
  if (!existsSync(envFile)) writeFileSync(envFile, '');

  const serverEnv: Record<string, string> = { ...getDefaultEnvironment() };
  const credentials: string[] = [];
  for (const name of SERVER_CREDENTIALS) {
    const value = process.env[name];
    if (!value) continue;
    serverEnv[name] = value;
    credentials.push(name);
    if (value.length >= 12 && !secrets.includes(value)) secrets.push(value);
  }
  if (process.env.STACKQL_MCP_BIN) serverEnv.STACKQL_MCP_BIN = process.env.STACKQL_MCP_BIN;

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      launcher,
      '--env.file', envFile,
      ...(cfg.approot ? ['--approot', cfg.approot] : []),
      '--mcp.config', JSON.stringify(serverConfig),
    ],
    env: serverEnv,
    cwd: runDir,
    stderr: 'pipe',
  });
  const stderrTail: string[] = [];
  transport.stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString();
    appendFileSync(stderrFile, text);
    stderrTail.push(...text.split(/\r?\n/).filter(Boolean));
    while (stderrTail.length > 12) stderrTail.shift();
  });

  const client = new Client({ name: `qbm-${label}`, version: '1.0.0' }, { capabilities: { elicitation: {} } });
  client.setRequestHandler(ElicitRequestSchema, async (request) => {
    const yes = options.approve ? options.approve(statementFrom(String(request.params.message))) : false;
    return yes ? { action: 'accept', content: {} } : { action: 'decline' };
  });

  try {
    await client.connect(transport);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`the ${label} StackQL MCP server did not start (${reason})\n${stderrTail.join('\n')}`);
  }

  const call = async (name: string, args: Record<string, unknown>): Promise<ToolResult> => {
    const t = performance.now();
    try {
      // a call waits for the provider API; five minutes is the ceiling, not the expectation
      const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 300_000 });
      const content = Array.isArray(result.content) ? result.content : [];
      const text = content.map((c) => (c && typeof c === 'object' && 'text' in c ? String(c.text) : '')).join('\n');
      const structured = result.structuredContent as { rows?: Row[] } | undefined;
      const rows = Array.isArray(structured?.rows) ? (JSON.parse(scrub(JSON.stringify(structured.rows))) as Row[]) : undefined;
      return { ok: result.isError !== true, text: scrub(text), rows, ms: Math.round(performance.now() - t) };
    } catch (error) {
      return { ok: false, text: scrub(error instanceof Error ? error.message : String(error)), ms: Math.round(performance.now() - t) };
    }
  };

  const listed = await client.listTools();
  return {
    label,
    mode,
    tools: listed.tools.map((t) => t.name),
    credentials,
    auditFile,
    select: (sql) => call('run_select_query', { sql }),
    mutate: (sql) => call('run_mutation_query', { sql }),
    close: () => client.close(),
  };
}
