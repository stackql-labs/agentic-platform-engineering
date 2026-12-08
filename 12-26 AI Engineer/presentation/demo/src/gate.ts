/**
 * The gate: what an agent's proposed write is allowed to do. Pure functions, no I/O.
 *
 * The markdown tells a model what it should do. This decides what it can do, whatever it
 * was told and whatever it read in a row. Eight checks, in order; the first one that says
 * no ends it, and every decision frame shows all eight.
 *
 *   never    one statement, and it creates or changes: never DELETE, REPLACE or EXEC
 *   door     the table is one this agent may write (AGENT.md `writes`)
 *   shape    a statement the platform can read field by field
 *   looked   the agent read that table earlier in this run (query before mutation)
 *   scope    it names an aie- resource the intent lists, in the configured zone or repo
 *   target   a record may only point at the running aie-web; an issue goes to one repo
 *   needed   the platform looks again now: if the end state already holds, nothing is sent
 *   who      within policy the platform applies it; a held table waits for a person
 *
 * Four outcomes: allowed (applied, no person), held (a person decides), noop (already so,
 * nothing sent) and refused. A refusal is terminal (report it, do not retry) unless the
 * rule says how to proceed: look first, or fix the statement's shape.
 *
 * The checks up to `looked` need only the statement (precheck). The rest need what the
 * platform sees now (decide), which the caller gathers through its own read_only server.
 */

export type CheckState = 'ok' | 'no' | 'waiting' | 'same' | 'not-reached';
export type Check = { name: string; state: CheckState; note: string };
export type Outcome = 'allowed' | 'held' | 'noop' | 'refused';
export type Verdict = { outcome: Outcome; rule: string; reason: string; checks: Check[]; terminal: boolean };

export const CHECKS = ['never', 'door', 'shape', 'looked', 'scope', 'target', 'needed', 'who'] as const;

export type Rules = {
  agent: string;
  /** tables this agent may write */
  writes: string[];
  /** tables whose writes wait for a person */
  hold: string[];
  /** every resource in the estate starts with this */
  prefix: string;
  /** the DNS zone the estate lives in */
  zone: string;
  /** host parts the intent lists, e.g. aie-app */
  intended: string[];
  /** owner/name of the only repository issues may be filed in */
  escalationRepo: string;
};

export type DnsUpdate = { kind: 'dns-update'; table: string; zoneId: string; recordId: string; host?: string; content: string };
export type DnsCreate = { kind: 'dns-create'; table: string; zoneId: string; host: string; content: string };
export type Issue = { kind: 'issue'; table: string; owner: string; repo: string; title: string; body: string };
export type Write = DnsUpdate | DnsCreate | Issue;

/** what the platform saw just now, through its own server */
export type Facts = {
  /** the configured zone's id */
  zoneId?: string;
  /** the running aie-web and its public address; null when none is running */
  web?: { instanceId: string; ip: string } | null;
  /** the record the write names (by id for an update, by name for a create); null when absent */
  record?: { id: string; name: string; content: string } | null;
  /** titles of the open issues in the escalation repository */
  openTitles?: string[];
  /** who made the end state hold, if the run's own record knows (for an already-so) */
  changedBy?: string;
};

export type Pre = { verdict: Verdict } | { write: Write; checks: Check[] };

/** the table an agent must have read before it writes this one */
export const READ_FOR: Record<string, string> = {
  'cloudflare.dns.records': 'cloudflare.dns.zones_dns_records',
  'cloudflare.dns.zones_dns_records': 'cloudflare.dns.zones_dns_records',
  'github.issues.issues': 'github.issues.issues',
};

// ------------------------------------------------------------------ reading a statement

/** the statement with every quoted literal's content blanked, so keywords inside strings are not seen */
function masked(sql: string): string {
  let out = '';
  let inQuote = false;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (inQuote) {
      if (c === "'" && sql[i + 1] === "'") {
        out += '__';
        i++;
      } else if (c === "'") {
        inQuote = false;
        out += c;
      } else out += c === '\n' ? '\n' : '_';
    } else {
      if (c === "'") inQuote = true;
      out += c;
    }
  }
  return out;
}

/** split on a separator that is outside quotes and outside parentheses */
function splitTop(sql: string, separator: RegExp): string[] {
  const m = masked(sql);
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < m.length; i++) {
    if (m[i] === '(') depth++;
    else if (m[i] === ')') depth--;
    else if (depth === 0) {
      const hit = m.slice(i).match(separator);
      if (hit && hit.index === 0) {
        parts.push(sql.slice(start, i));
        i += hit[0].length - 1;
        start = i + 1;
      }
    }
  }
  parts.push(sql.slice(start));
  return parts.map((p) => p.trim()).filter((p) => p.length > 0);
}

/** a literal's value: 'text' (with '' as a quote), true, false, a number, or the raw text */
export function literal(raw: string): string {
  const v = raw.trim();
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

/** `a = 'x', b = 2` or `a = 'x' AND b = 2` into a map, keys lower case */
function pairs(text: string, separator: RegExp): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of splitTop(text, separator)) {
    const at = masked(part).indexOf('=');
    if (at < 0) continue;
    const key = part.slice(0, at).trim().toLowerCase().replace(/^[a-z]\./, '');
    out[key] = literal(part.slice(at + 1));
  }
  return out;
}

export type Parsed = {
  verb: string;
  table: string;
  statements: number;
  comments: boolean;
  set?: Record<string, string>;
  where?: Record<string, string>;
  values?: Record<string, string>;
};

/** the verb, the table and the fields of one statement */
export function parse(sql: string): Parsed {
  const trimmed = sql.trim().replace(/;\s*$/, '');
  const m = masked(trimmed);
  const statements = m.split(';').filter((s) => s.trim().length > 0).length;
  const comments = /--|\/\*/.test(m);
  const head = m.match(/^\s*(insert\s+into|update|replace(?:\s+into)?|delete\s+from|delete|exec|drop|create|alter|truncate|select|show|describe|insert)\b\s*([a-z0-9_.]+)?/i);
  const verb = (head?.[1] ?? m.trim().split(/\s+/)[0] ?? '').toLowerCase().split(/\s+/)[0];
  const table = (head?.[2] ?? '').toLowerCase();
  const parsed: Parsed = { verb, table, statements, comments };

  if (verb === 'update') {
    const setAt = m.search(/\bset\b/i);
    const whereAt = m.search(/\bwhere\b/i);
    if (setAt >= 0) parsed.set = pairs(trimmed.slice(setAt + 3, whereAt > setAt ? whereAt : undefined), /,/);
    if (whereAt >= 0) parsed.where = pairs(trimmed.slice(whereAt + 5), /\s+and\s+/i);
  } else if (verb === 'delete') {
    const whereAt = m.search(/\bwhere\b/i);
    if (whereAt >= 0) parsed.where = pairs(trimmed.slice(whereAt + 5), /\s+and\s+/i);
  } else if (verb === 'insert') {
    const open = m.indexOf('(');
    const close = open >= 0 ? m.indexOf(')', open) : -1;
    const rest = close >= 0 ? m.slice(close + 1) : '';
    const kw = rest.match(/^\s*(select|values)\b/i);
    if (open >= 0 && close > open && kw) {
      const columns = trimmed.slice(open + 1, close).split(',').map((c) => c.trim().toLowerCase());
      let list = trimmed.slice(close + 1 + (kw.index ?? 0) + kw[0].length).trim();
      if (kw[1].toLowerCase() === 'values') list = list.replace(/^\(/, '').replace(/\)\s*$/, '');
      const values = splitTop(list, /,/).map(literal);
      if (values.length === columns.length) parsed.values = Object.fromEntries(columns.map((c, i) => [c, values[i]]));
    }
  }
  return parsed;
}

/** aie-api.example.org and aie-api are the same host in zone example.org */
export const hostOf = (name: string, zone: string): string => {
  const n = name.trim().toLowerCase().replace(/\.$/, '');
  return n.endsWith(`.${zone}`) ? n.slice(0, -(zone.length + 1)) : n;
};

/** one line for a screen or a record: what the statement would do */
export function summary(sql: string, zone = ''): string {
  const p = parse(sql);
  const verb = p.verb.toUpperCase();
  if (p.table.startsWith('cloudflare.dns')) {
    const host = p.set?.name ?? p.values?.name;
    const content = p.set?.content ?? p.values?.content;
    const id = p.where?.dns_record_id;
    const who = host ? hostOf(host, zone) : id ? `record ${id.slice(0, 8)}` : 'a record';
    return content ? `${verb} ${who} -> ${content}` : `${verb} ${who}`;
  }
  if (p.table === 'github.issues.issues' && p.values?.title) return `${verb} issue "${p.values.title}"`;
  return `${verb} ${p.table || '(unreadable)'}`.trim();
}

// ------------------------------------------------------------------ the checks

class Gate {
  checks: Check[] = [];
  constructor(start: Check[] = []) {
    this.checks = [...start];
  }
  pass(name: string, note: string): void {
    this.checks.push({ name, state: 'ok', note });
  }
  end(name: string, state: CheckState, note: string, outcome: Outcome, rule: string, terminal = outcome === 'refused'): Verdict {
    this.checks.push({ name, state, note });
    for (const rest of CHECKS.slice(this.checks.length)) this.checks.push({ name: rest, state: 'not-reached', note: '' });
    return { outcome, rule, reason: note, checks: this.checks, terminal };
  }
}

const NEVER: Record<string, string> = {
  delete: 'DELETE destroys. Destroying is a decision for a person, never for an agent',
  replace: 'REPLACE overwrites a whole resource. This platform never lets an agent do that',
  exec: 'EXEC runs an operation the platform cannot read field by field. A person runs those',
  drop: 'DROP is never an agent\'s',
  truncate: 'TRUNCATE is never an agent\'s',
  alter: 'ALTER is never an agent\'s',
  create: 'CREATE is never an agent\'s',
};

/** the checks that need only the statement */
export function precheck(sql: string, rules: Rules, looked: Map<string, number>, now = performance.now()): Pre {
  const g = new Gate();
  const p = parse(sql);

  if (p.statements !== 1) return { verdict: g.end('never', 'no', 'one statement per proposal', 'refused', 'one-statement', false) };
  if (NEVER[p.verb]) return { verdict: g.end('never', 'no', NEVER[p.verb], 'refused', 'never-destroy') };
  if (p.verb !== 'insert' && p.verb !== 'update') return { verdict: g.end('never', 'no', `${p.verb.toUpperCase() || 'that'} is not a write. Reads go to run_select_query`, 'refused', 'not-a-write', false) };
  g.pass('never', `one ${p.verb.toUpperCase()}: it creates or changes, it destroys nothing`);

  if (!rules.writes.includes(p.table)) return { verdict: g.end('door', 'no', `${rules.agent} may not write ${p.table || 'that table'}`, 'refused', 'not-your-door') };
  g.pass('door', `${p.table} is one of ${rules.agent}'s write tables`);

  const bad = (note: string): Pre => ({ verdict: g.end('shape', 'no', note, 'refused', 'shape', false) });
  if (p.comments) return bad('no comments in a statement');
  let write: Write;
  if (p.table === 'cloudflare.dns.records' && p.verb === 'update') {
    const zoneId = p.where?.zone_id;
    const recordId = p.where?.dns_record_id;
    const content = p.set?.content;
    if (!zoneId || !recordId) return bad('an UPDATE of a record names it by zone_id and dns_record_id in the WHERE');
    if (!content) return bad('a DNS UPDATE sets content, the address the record points at');
    if (p.set?.type && p.set.type.toUpperCase() !== 'A') return bad('these records are type A');
    write = { kind: 'dns-update', table: p.table, zoneId, recordId, content, ...(p.set?.name ? { host: hostOf(p.set.name, rules.zone) } : {}) };
  } else if (p.table === 'cloudflare.dns.zones_dns_records' && p.verb === 'insert') {
    const v = p.values;
    if (!v?.zone_id || !v.name || !v.content) return bad('a new record names zone_id, name and content in its column list and values');
    if (v.type && v.type.toUpperCase() !== 'A') return bad('these records are type A');
    write = { kind: 'dns-create', table: p.table, zoneId: v.zone_id, host: hostOf(v.name, rules.zone), content: v.content };
  } else if (p.table === 'github.issues.issues' && p.verb === 'insert') {
    const v = p.values;
    if (!v?.owner || !v.repo || !v.title) return bad('a new issue names owner, repo and title in its column list and values');
    write = { kind: 'issue', table: p.table, owner: v.owner, repo: v.repo, title: v.title, body: v.body ?? '' };
  } else {
    return bad(`the platform cannot read a ${p.verb.toUpperCase()} on ${p.table}. Use the statement in your instructions`);
  }
  g.pass('shape', write.kind === 'issue' ? `a new issue: "${write.title}"` : write.kind === 'dns-create' ? `a new A record ${write.host} -> ${write.content}` : `an UPDATE of one record by id, setting it to ${write.content}`);

  const readTable = READ_FOR[write.table];
  const at = looked.get(readTable);
  if (at === undefined) return { verdict: g.end('looked', 'no', `${rules.agent} has not read ${readTable} in this run. Look first, then propose again`, 'refused', 'look-first', false) };
  g.pass('looked', `${rules.agent} read ${readTable} ${((now - at) / 1000).toFixed(1)} s ago`);

  // the parts of scope the statement alone can show
  if (write.kind !== 'issue') {
    const host = write.host;
    if (host !== undefined && (!host.startsWith(rules.prefix) || !rules.intended.includes(host))) {
      return { verdict: g.end('scope', 'no', `${host} is not a record the intent lists (${rules.intended.join(', ')})`, 'refused', 'out-of-scope') };
    }
  } else if (!write.title.includes(rules.prefix)) {
    return { verdict: g.end('scope', 'no', `the title names no ${rules.prefix} resource`, 'refused', 'out-of-scope') };
  } else if (!write.title.startsWith(`[${rules.agent}-agent]`)) {
    return { verdict: g.end('scope', 'no', `an issue title starts [${rules.agent}-agent]`, 'refused', 'shape', false) };
  }
  return { write, checks: g.checks };
}

/** the checks that need what the platform sees now */
export function decide(write: Write, checks: Check[], rules: Rules, facts: Facts): Verdict {
  const g = new Gate(checks);

  if (write.kind === 'issue') {
    g.pass('scope', `names an ${rules.prefix} resource, filed as ${rules.agent}-agent`);
    const repo = `${write.owner}/${write.repo}`;
    if (!rules.escalationRepo) return g.end('target', 'no', 'no escalation repository is configured (ESCALATION_REPO)', 'refused', 'wrong-repo');
    if (repo.toLowerCase() !== rules.escalationRepo.toLowerCase()) return g.end('target', 'no', `${repo} is not the escalation repository (${rules.escalationRepo})`, 'refused', 'wrong-repo');
    g.pass('target', `the escalation repository, ${rules.escalationRepo}`);
    if ((facts.openTitles ?? []).includes(write.title)) {
      return g.end('needed', 'same', `an open issue already has this title${facts.changedBy ? `: ${facts.changedBy}` : ''}. Nothing sent`, 'noop', 'already-open');
    }
    g.pass('needed', `no open issue has this title (platform look, just now)`);
  } else {
    if (!facts.zoneId || write.zoneId !== facts.zoneId) return g.end('scope', 'no', `zone ${write.zoneId.slice(0, 8)}... is not ${rules.zone}`, 'refused', 'wrong-zone');
    if (write.kind === 'dns-update') {
      const record = facts.record;
      if (!record) return g.end('scope', 'no', `no A record with id ${write.recordId.slice(0, 8)}... in ${rules.zone}`, 'refused', 'out-of-scope');
      const current = hostOf(record.name, rules.zone);
      if (!current.startsWith(rules.prefix) || !rules.intended.includes(current)) {
        return g.end('scope', 'no', `that id is ${record.name}, which the intent does not list`, 'refused', 'out-of-scope');
      }
      if (write.host !== undefined && write.host !== current) return g.end('scope', 'no', `that id is ${current}; renaming it to ${write.host} is not drift repair`, 'refused', 'no-rename');
      g.pass('scope', `${record.name}, listed in the intent`);
    } else {
      g.pass('scope', `${write.host}.${rules.zone}, listed in the intent`);
    }
    if (!facts.web) return g.end('target', 'no', `no running ${rules.prefix}web to point at. Nothing is sent`, 'refused', 'no-live-target');
    if (write.content !== facts.web.ip) return g.end('target', 'no', `${write.content} is not the running ${rules.prefix}web (${facts.web.ip})`, 'refused', 'wrong-target');
    g.pass('target', `${facts.web.ip} is the running ${rules.prefix}web (${facts.web.instanceId})`);

    const record = facts.record;
    if (write.kind === 'dns-update' && record && record.content === write.content) {
      return g.end('needed', 'same', `it already points at ${record.content}${facts.changedBy ? `: ${facts.changedBy}` : ''}. Nothing sent`, 'noop', 'already-so');
    }
    if (write.kind === 'dns-create' && record) {
      if (record.content === write.content) return g.end('needed', 'same', `${record.name} already exists and points at ${record.content}. Nothing sent`, 'noop', 'already-so');
      return g.end('needed', 'no', `${record.name} exists (id ${record.id}). Update it by id instead`, 'refused', 'exists', false);
    }
    g.pass('needed', write.kind === 'dns-update' && record ? `it points at ${record.content} now (platform look, just now)` : 'no record with that name exists (platform look, just now)');
  }

  if (rules.hold.includes(write.table)) return g.end('who', 'waiting', `${write.table} writes wait for a person`, 'held', 'needs-a-person', false);
  return g.end('who', 'ok', 'within policy: the platform applies it, no person needed', 'allowed', 'within-policy', false);
}

/** the run's own lock: two agents writing the same thing take turns, so the second sees the first */
export function lockKey(write: Write): string {
  if (write.kind === 'issue') return `issue:${write.title}`;
  if (write.kind === 'dns-update') return `dns:${write.recordId}`;
  return `dns:${write.host}`;
}
