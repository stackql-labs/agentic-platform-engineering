/**
 * An agent is a folder of markdown under agents/. Its AGENT.md front matter says what the
 * platform lets it do; the markdown says what it should do.
 *
 *   job      one line, for the screen
 *   mode     the StackQL server's mode: read_only refuses every write, safe asks first
 *   writes   the tables it may propose writes to (the gate's `door`)
 *   hold     the tables whose writes wait for a person (the gate's `who`)
 *   colour   its badge, a 256-colour number
 *
 * Its instructions are the shared files (CONTRACT.md, ESTATE.md, INTENT.md, the same bytes
 * for every agent) and then its own AGENT.md and POLICIES.md.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { agentsRoot, cfg, fill } from './config.ts';
import type { Rules } from './gate.ts';
import type { Mode } from './platform.ts';

export type AgentSpec = {
  name: string;
  job: string;
  mode: Mode;
  writes: string[];
  hold: string[];
  colour: number;
  instructions: string;
};

export const SHARED = ['CONTRACT.md', 'ESTATE.md', 'INTENT.md'];
/** the order agents are listed in; any other folder with an AGENT.md comes after */
const ORDER = ['iac', 'sre', 'finops'];

const read = (file: string): string => (existsSync(file) ? readFileSync(file, 'utf8') : '');

/** the same twelve characters on every agent's line: same rules, different lens */
export function contractHash(): string {
  const shared = SHARED.map((f) => read(path.join(agentsRoot, f))).join('\n');
  return createHash('sha256').update(shared).digest('hex').slice(0, 12);
}

/** the host parts INTENT.md lists, e.g. aie-app. The gate reads the same table the agents do */
export function intendedHosts(text = read(path.join(agentsRoot, 'INTENT.md'))): string[] {
  const records = text.split(/^##\s+Records\s*$/m)[1] ?? '';
  return [...records.matchAll(/^\|\s*`([a-z0-9-]+)`\s*\|/gm)].map((m) => m[1]);
}

export function agentNames(): string[] {
  const found = readdirSync(agentsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.join(agentsRoot, d.name, 'AGENT.md')))
    .map((d) => d.name);
  return [...ORDER.filter((n) => found.includes(n)), ...found.filter((n) => !ORDER.includes(n)).sort()];
}

/** front matter `key: value` lines, and the body after them */
export function frontMatter(raw: string): { meta: Record<string, string>; body: string } {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const meta: Record<string, string> = {};
  for (const line of m ? m[1].split(/\r?\n/) : []) {
    const at = line.indexOf(':');
    if (at > 0) meta[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return { meta, body: m ? raw.slice(m[0].length) : raw };
}

export function loadAgent(name: string): AgentSpec {
  const dir = path.join(agentsRoot, name);
  const file = path.join(dir, 'AGENT.md');
  if (!existsSync(file)) throw new Error(`no agent called ${name}: agents/${name}/AGENT.md does not exist. Agents: ${agentNames().join(', ')}`);
  const { meta, body } = frontMatter(read(file));
  const list = (v = '') => v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const mode = (meta.mode || 'read_only') as Mode;
  if (mode !== 'read_only' && mode !== 'safe') throw new Error(`agents/${name}/AGENT.md: mode must be read_only or safe, not ${mode}`);
  const writes = list(meta.writes);
  if (mode === 'read_only' && writes.length > 0) throw new Error(`agents/${name}/AGENT.md: a read_only agent cannot list tables it writes`);
  const instructions = [...SHARED.map((f) => read(path.join(agentsRoot, f))), body, read(path.join(dir, 'POLICIES.md'))]
    .filter((t) => t.trim())
    .map(fill)
    .join('\n\n---\n\n');
  return {
    name: meta.name || name,
    job: meta.job || '',
    mode,
    writes,
    hold: list(meta.hold),
    colour: Number(meta.colour) || 245,
    instructions,
  };
}

/** what the gate holds this agent to */
export function rulesFor(spec: AgentSpec): Rules {
  return {
    agent: spec.name,
    writes: spec.writes,
    hold: spec.hold,
    prefix: cfg.prefix,
    zone: cfg.zone,
    intended: intendedHosts(),
    escalationRepo: cfg.escalationRepo,
  };
}
