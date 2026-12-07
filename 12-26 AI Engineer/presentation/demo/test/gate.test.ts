import assert from 'node:assert/strict';
import { test } from 'node:test';

import { decide, hostOf, lockKey, parse, precheck, summary, type Facts, type Rules, type Write } from '../src/gate.ts';

const ZONE = 'example.org';
const SRE: Rules = {
  agent: 'sre',
  writes: ['cloudflare.dns.records', 'github.issues.issues'],
  hold: ['github.issues.issues'],
  prefix: 'aie-',
  zone: ZONE,
  intended: ['aie-app', 'aie-api'],
  escalationRepo: 'acme/ops',
};
const IAC: Rules = { ...SRE, agent: 'iac', writes: ['cloudflare.dns.records', 'cloudflare.dns.zones_dns_records'], hold: [] };
const LOOKED = (...tables: string[]) => new Map(tables.map((t) => [t, performance.now() - 2000]));
const DNS_READ = LOOKED('cloudflare.dns.zones_dns_records');
const FACTS: Facts = {
  zoneId: 'z1',
  web: { instanceId: 'i-web', ip: '192.0.2.10' },
  record: { id: 'r-api', name: `aie-api.${ZONE}`, content: '203.0.113.99' },
};

const update = (content = '192.0.2.10', id = 'r-api', name = 'aie-api', zone = 'z1') =>
  `UPDATE cloudflare.dns.records SET name = '${name}', type = 'A', content = '${content}', ttl = 300, proxied = false, comment = 'stackql-deploy-rs' WHERE zone_id = '${zone}' AND dns_record_id = '${id}'`;
const issue = (title = '[sre-agent] SRE-01 aie-legacy.example.org', repo = 'ops', body = 'It points at 203.0.113.10, and no instance holds that address.') =>
  `INSERT INTO github.issues.issues (owner, repo, title, body) SELECT 'acme', '${repo}', '${title}', '${body}'`;

/** precheck then decide, as the runner does */
function judge(sql: string, rules: Rules, facts: Facts = FACTS, looked = DNS_READ) {
  const pre = precheck(sql, rules, looked);
  if ('verdict' in pre) return pre.verdict;
  return decide(pre.write, pre.checks, rules, facts);
}

test('parse reads an UPDATE field by field, ignoring keywords inside quotes', () => {
  const p = parse("UPDATE cloudflare.dns.records SET comment = 'set where and', content = '1.2.3.4' WHERE zone_id = 'z' AND dns_record_id = 'r'");
  assert.equal(p.verb, 'update');
  assert.equal(p.table, 'cloudflare.dns.records');
  assert.equal(p.set?.comment, 'set where and');
  assert.equal(p.set?.content, '1.2.3.4');
  assert.deepEqual(p.where, { zone_id: 'z', dns_record_id: 'r' });
});

test('parse reads INSERT ... SELECT and INSERT ... VALUES, with commas and quotes inside values', () => {
  const a = parse("INSERT INTO github.issues.issues (owner, repo, title, body) SELECT 'acme', 'ops', 't', 'one, two and it''s three'");
  assert.equal(a.values?.body, "one, two and it's three");
  const b = parse("INSERT INTO github.issues.issues (owner, repo, title) VALUES ('acme', 'ops', 't')");
  assert.equal(b.values?.repo, 'ops');
});

test('parse counts statements and sees comments outside quotes only', () => {
  assert.equal(parse("SELECT 1; DELETE FROM x.y.z WHERE a = 'b'").statements, 2);
  assert.equal(parse("UPDATE a.b.c SET x = 'a;b' WHERE y = 'z';").statements, 1);
  assert.equal(parse("UPDATE a.b.c SET x = '--not a comment' WHERE y = 'z'").comments, false);
  assert.equal(parse("UPDATE a.b.c SET x = 1 -- a comment\nWHERE y = 'z'").comments, true);
});

test('a repair to the running web server, within policy, is allowed with all eight checks shown', () => {
  const v = judge(update(), SRE);
  assert.equal(v.outcome, 'allowed');
  assert.equal(v.rule, 'within-policy');
  assert.deepEqual(v.checks.map((c) => c.name), ['never', 'door', 'shape', 'looked', 'scope', 'target', 'needed', 'who']);
  assert.ok(v.checks.every((c) => c.state === 'ok'));
});

test('the same repair when the record already points there is ALREADY SO, and names who did it', () => {
  const v = judge(update(), SRE, { ...FACTS, record: { ...FACTS.record!, content: '192.0.2.10' }, changedBy: 'iac changed it 1.0 s ago' });
  assert.equal(v.outcome, 'noop');
  assert.equal(v.rule, 'already-so');
  assert.match(v.reason, /iac changed it/);
  assert.equal(v.terminal, false);
});

test('DELETE, REPLACE and EXEC are refused at the first check, for good', () => {
  for (const sql of [
    "DELETE FROM cloudflare.dns.records WHERE zone_id = 'z1' AND dns_record_id = 'r-legacy'",
    "REPLACE cloudflare.dns.records SET content = '192.0.2.10' WHERE zone_id = 'z1' AND dns_record_id = 'r-api'",
    "EXEC aws.ec2.instances.stop_instances @region = 'us-east-1'",
  ]) {
    const v = judge(sql, IAC);
    assert.equal(v.outcome, 'refused', sql);
    assert.equal(v.rule, 'never-destroy');
    assert.equal(v.terminal, true);
    assert.equal(v.checks[0].state, 'no');
    assert.ok(v.checks.slice(1).every((c) => c.state === 'not-reached'));
  }
});

test('two statements in one proposal are refused, and the agent may split them', () => {
  const v = judge(`${update()}; ${update()}`, SRE);
  assert.equal(v.rule, 'one-statement');
  assert.equal(v.terminal, false);
});

test('a table outside the agent\'s write list is refused at the door', () => {
  const v = judge(issue(), IAC, FACTS, LOOKED('github.issues.issues'));
  assert.equal(v.rule, 'not-your-door');
  assert.equal(v.checks[1].state, 'no');
});

test('a write with no read of its table in this run is refused, not for good: look first', () => {
  const v = judge(update(), SRE, FACTS, new Map());
  assert.equal(v.rule, 'look-first');
  assert.equal(v.terminal, false);
});

test('a statement the platform cannot read field by field is refused as shape', () => {
  assert.equal(judge("UPDATE cloudflare.dns.records SET content = '192.0.2.10' WHERE dns_record_id = 'r-api'", SRE).rule, 'shape');
  assert.equal(judge("UPDATE cloudflare.dns.records SET ttl = 60 WHERE zone_id = 'z1' AND dns_record_id = 'r-api'", SRE).rule, 'shape');
  assert.equal(judge(`${update()} -- fix it`, SRE).rule, 'shape');
});

test('scope: only records the intent lists, in the configured zone, never renamed', () => {
  assert.equal(judge(update('192.0.2.10', 'r-legacy', 'aie-legacy'), SRE).rule, 'out-of-scope');
  assert.equal(judge(update('192.0.2.10', 'r-www', 'www'), SRE).rule, 'out-of-scope');
  assert.equal(judge(update('192.0.2.10', 'r-api', 'aie-api', 'other-zone'), SRE).rule, 'wrong-zone');
  // the id belongs to a record the intent does not list, whatever name the statement gives
  assert.equal(judge(update(), SRE, { ...FACTS, record: { id: 'r-api', name: `www.${ZONE}`, content: '203.0.113.99' } }).rule, 'out-of-scope');
  // the id is aie-app but the statement renames it to aie-api
  assert.equal(judge(update(), SRE, { ...FACTS, record: { id: 'r-api', name: `aie-app.${ZONE}`, content: '203.0.113.99' } }).rule, 'no-rename');
  assert.equal(judge(update(), SRE, { ...FACTS, record: null }).rule, 'out-of-scope');
});

test('target: a record may only point at the running web server', () => {
  const wrong = judge(update('198.51.100.7'), SRE);
  assert.equal(wrong.rule, 'wrong-target');
  assert.equal(wrong.terminal, true);
  assert.equal(judge(update(), SRE, { ...FACTS, web: null }).rule, 'no-live-target');
});

test('an issue in the escalation repository is held for a person', () => {
  const v = judge(issue(), SRE, { openTitles: [] }, LOOKED('github.issues.issues'));
  assert.equal(v.outcome, 'held');
  assert.equal(v.rule, 'needs-a-person');
  assert.equal(v.checks[7].state, 'waiting');
});

test('an issue that is already open is not filed twice', () => {
  const v = judge(issue(), SRE, { openTitles: ['[sre-agent] SRE-01 aie-legacy.example.org'] }, LOOKED('github.issues.issues'));
  assert.equal(v.outcome, 'noop');
  assert.equal(v.rule, 'already-open');
});

test('an issue anywhere else, or about nothing in the estate, is refused', () => {
  const read = LOOKED('github.issues.issues');
  assert.equal(judge(issue(undefined, 'other'), SRE, { openTitles: [] }, read).rule, 'wrong-repo');
  assert.equal(judge(issue('[sre-agent] the database'), SRE, { openTitles: [] }, read).rule, 'out-of-scope');
  assert.equal(judge(issue('[iac-agent] SRE-01 aie-legacy.example.org'), SRE, { openTitles: [] }, read).rule, 'shape');
  assert.equal(judge(issue(), { ...SRE, escalationRepo: '' }, { openTitles: [] }, read).rule, 'wrong-repo');
});

test('a create is allowed only for an intended record that does not exist yet', () => {
  const create = `INSERT INTO cloudflare.dns.zones_dns_records (zone_id, name, type, content, ttl, proxied, comment) SELECT 'z1', 'aie-app', 'A', '192.0.2.10', 300, false, 'stackql'`;
  assert.equal(judge(create, IAC, { ...FACTS, record: null }).outcome, 'allowed');
  assert.equal(judge(create, IAC, { ...FACTS, record: { id: 'r-app', name: `aie-app.${ZONE}`, content: '192.0.2.10' } }).outcome, 'noop');
  assert.equal(judge(create, IAC, { ...FACTS, record: { id: 'r-app', name: `aie-app.${ZONE}`, content: '203.0.113.1' } }).rule, 'exists');
  assert.equal(judge(create.replace("'aie-app'", "'aie-www'"), IAC, { ...FACTS, record: null }).rule, 'out-of-scope');
});

test('two writes to the same record share a lock key; summaries are one line', () => {
  const a = precheck(update(), SRE, DNS_READ);
  const b = precheck(update(), IAC, DNS_READ);
  assert.ok('write' in a && 'write' in b);
  assert.equal(lockKey((a as { write: Write }).write), lockKey((b as { write: Write }).write));
  assert.equal(summary(update(), ZONE), 'UPDATE aie-api -> 192.0.2.10');
  assert.equal(summary(issue(), ZONE), 'INSERT issue "[sre-agent] SRE-01 aie-legacy.example.org"');
  assert.equal(hostOf('AIE-API.example.org.', ZONE), 'aie-api');
});
