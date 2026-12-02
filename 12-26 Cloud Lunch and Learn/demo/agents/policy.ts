/**
 * The write gate, in code. The markdown policies tell the model what it should do; this
 * decides what it can do, whatever it was told and whatever it read in a row.
 *
 * A write is approved for a person to look at only when all of these hold:
 *   - it is an INSERT or an UPDATE (never DELETE, REPLACE or EXEC)
 *   - its table is in the agent's write list (the `writes` line of AGENT.md)
 *   - it names something inside the agent's scope (the `scope` line of AGENT.md)
 */
export type Verdict = { ok: boolean; reason: string };

const STATEMENT = /^\s*(insert\s+into|update|replace|delete\s+from|exec)\s+([a-z0-9_.]+)/i;

export function writeAllowed(sql: string, tables: string[], scope = ''): Verdict {
  const match = sql.match(STATEMENT);
  if (!match) return { ok: false, reason: 'not a single INSERT or UPDATE statement' };
  const verb = match[1].toLowerCase().split(/\s+/)[0];
  const table = match[2].toLowerCase();
  if (verb !== 'insert' && verb !== 'update') return { ok: false, reason: `${verb.toUpperCase()} is never approved by this runner` };
  if (!tables.map((t) => t.toLowerCase()).includes(table)) return { ok: false, reason: `${table} is not in this agent's write list` };
  if (scope && !sql.includes(scope)) return { ok: false, reason: `the statement does not name anything in scope (${scope})` };
  return { ok: true, reason: `${verb.toUpperCase()} on ${table}` };
}

/** the statement inside the server's approval request: "Approve run_mutation_query (...)?\n\nSQL: <statement>" */
export function statementFrom(message: string): string {
  const at = message.indexOf('SQL:');
  return at < 0 ? '' : message.slice(at + 4).trim();
}
