/**
 * Configuration: demo/.env, then the environment, then defaults.
 *
 * demo/.env wins over whatever the shell exports, so the file is the whole story on stage.
 * A key it leaves out (usually OPENAI_API_KEY) is taken from the talk's shared .env two
 * levels up, `12-26 AI Engineer/.env`, if that file has it.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const here = path.dirname(fileURLToPath(import.meta.url));
export const demoRoot = path.resolve(here, '..');
export const agentsRoot = path.join(demoRoot, 'agents');

const readEnv = (file: string): Record<string, string> =>
  existsSync(file) ? (parseEnv(readFileSync(file, 'utf8')) as Record<string, string>) : {};

// the offline tests set DEMO_IGNORE_ENV_FILES=1 and their own placeholder values
if (process.env.DEMO_IGNORE_ENV_FILES !== '1') {
  for (const [name, value] of Object.entries(readEnv(path.join(demoRoot, '.env')))) {
    if (value) process.env[name] = value;
  }
  for (const file of [path.resolve(demoRoot, '..', '..', '.env'), path.resolve(demoRoot, '..', '.env')]) {
    for (const [name, value] of Object.entries(readEnv(file))) {
      if (value && !process.env[name]) process.env[name] = value;
    }
  }
}

const env = (name: string, fallback: string): string => {
  const v = process.env[name];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
};

/** owner/name, from either that or a pasted GitHub URL */
export const repoName = (value: string): string =>
  value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');

/** USD per million tokens, standard tier, checked 25 Nov 2026. Used only for the cost line. */
const PRICES: Record<string, { input: number; cached: number; output: number }> = {
  'gpt-6-luna': { input: 0.1, cached: 0.01, output: 0.5 },
  'gpt-6.1-terra': { input: 1, cached: 0.05, output: 5 },
  'gpt-6.2-sol': { input: 2, cached: 0.1, output: 10 },
};

export const cfg = {
  model: env('OPENAI_MODEL', 'gpt-6-luna'),
  /** none, low, medium, high: how hard the model thinks before each step */
  effort: env('AGENT_EFFORT', 'low') as 'none' | 'low' | 'medium' | 'high',
  maxSteps: Number(env('AGENT_MAX_STEPS', '14')),
  region: env('AWS_REGION', 'ap-southeast-2'),
  /** the Cloudflare zone the aie- records live in; required, its id is looked up by name */
  zone: env('CLOUDFLARE_ZONE_NAME', ''),
  org: env('GITHUB_ORG', 'stackql'),
  escalationRepo: repoName(env('ESCALATION_REPO', '')),
  /** the name a held write is approved under, on screen and in the record */
  approver: env('DEMO_APPROVER', os.userInfo().username),
  /** every resource in the estate starts with this */
  prefix: 'aie-',
  /** the instance every intended record points at */
  webName: 'aie-web',
  /** the address the reset points aie-api at: documentation range, nothing runs there */
  driftIp: '203.0.113.99',
  /** where providers are cached. Empty: the launcher's default, ~/.stackql */
  approot: env('STACKQL_APPROOT', ''),
  runsDir: path.join(demoRoot, 'runs'),
  /** each StackQL MCP server's own audit log, JSONL: logs/<run>/<server>.jsonl */
  logsDir: path.join(demoRoot, 'logs'),
};

/** the settings a markdown file may name as {{ NAME }}. None of them is a secret */
export const SETTINGS: Record<string, string> = {
  AWS_REGION: cfg.region,
  CLOUDFLARE_ZONE_NAME: cfg.zone || '(not configured)',
  GITHUB_ORG: cfg.org,
  ESCALATION_REPO: cfg.escalationRepo || '(not configured)',
  ESCALATION_OWNER: cfg.escalationRepo.split('/')[0] || '(not configured)',
  ESCALATION_NAME: cfg.escalationRepo.split('/')[1] || '(not configured)',
};

/** {{ NAME }} in a markdown file becomes the setting of that name */
export const fill = (text: string): string =>
  text.replace(/\{\{\s*([A-Z_]+)\s*\}\}/g, (whole, name: string) => SETTINGS[name] ?? whole);

/** the settings every command needs before it starts a server */
export function requireSettings(): void {
  if (!cfg.zone) throw new Error('CLOUDFLARE_ZONE_NAME is not set. Put the zone name in demo/.env (see .env.example)');
}

export function requireModel(): void {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is not set. Put it in demo/.env (see .env.example)');
  // the repository rule: a GPT-6 family model, chosen explicitly, and no silent fallback
  if (!/^gpt-6([.-]|$)/.test(cfg.model)) throw new Error(`OPENAI_MODEL=${cfg.model} is not a GPT-6 family model. Set it explicitly (default gpt-6-luna)`);
}

/** what a run cost, in USD, or undefined when the model's price is not in the table */
export function cost(usage: { input: number; cached: number; output: number }): number | undefined {
  const p = PRICES[cfg.model];
  if (!p) return undefined;
  return ((usage.input - usage.cached) * p.input + usage.cached * p.cached + usage.output * p.output) / 1_000_000;
}

/** one folder per run: the record and the transcript */
export function newRunDir(kind = 'run'): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('Z', '');
  const dir = path.join(cfg.runsDir, `${stamp}-${kind}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** where a run's StackQL MCP servers write their audit logs: logs/<the run's folder name> */
export function logDir(runDir: string): string {
  const dir = path.join(cfg.logsDir, path.basename(runDir));
  mkdirSync(dir, { recursive: true });
  return dir;
}
