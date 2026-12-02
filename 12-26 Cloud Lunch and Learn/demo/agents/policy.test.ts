import assert from 'node:assert/strict';
import { test } from 'node:test';

import { statementFrom, writeAllowed } from './policy.ts';

const DNS = ['cloudflare.dns.zones_dns_records', 'cloudflare.dns.records'];

test('an insert on a listed table, inside the scope, goes to a person', () => {
  const sql = "INSERT INTO cloudflare.dns.zones_dns_records (zone_id, name, type, content, ttl, proxied, comment) SELECT 'z', 'lnl-www', 'A', '203.0.113.1', 300, false, 'stackql'";
  assert.equal(writeAllowed(sql, DNS, 'lnl-').ok, true);
});

test('an update on a listed table, inside the scope, goes to a person', () => {
  const sql = "UPDATE cloudflare.dns.records SET name = 'lnl-api', type = 'A', content = '203.0.113.1', ttl = 300 WHERE zone_id = 'z' AND dns_record_id = 'r'";
  assert.equal(writeAllowed(sql, DNS, 'lnl-').ok, true);
});

test('a delete is refused even on a listed table', () => {
  const verdict = writeAllowed("DELETE FROM cloudflare.dns.records WHERE zone_id = 'z' AND dns_record_id = 'r'", DNS, '');
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /DELETE/);
});

test('replace and exec are refused', () => {
  assert.equal(writeAllowed("REPLACE cloudflare.dns.records SET content = 'x' WHERE zone_id = 'z'", DNS).ok, false);
  assert.equal(writeAllowed("EXEC aws.ec2.instances.stop_instances @region = 'r'", ['aws.ec2.instances']).ok, false);
});

test('a table outside the write list is refused', () => {
  const verdict = writeAllowed("INSERT INTO aws.ec2.instances (region, ImageId) SELECT 'r', 'ami-lnl-1'", DNS, 'lnl-');
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /write list/);
});

test('a write that names nothing in scope is refused', () => {
  const sql = "UPDATE cloudflare.dns.records SET name = 'www', type = 'A', content = '203.0.113.1', ttl = 300 WHERE zone_id = 'z' AND dns_record_id = 'r'";
  assert.equal(writeAllowed(sql, DNS, 'lnl-').ok, false);
});

test('an agent with no write list can write nothing', () => {
  assert.equal(writeAllowed("INSERT INTO github.issues.issues (owner, repo, title) SELECT 'o', 'r', 'lnl-legacy'", [], 'lnl-').ok, false);
});

test('two statements in one call are judged on the first, and a select is not a write', () => {
  assert.equal(writeAllowed("SELECT 1; DELETE FROM cloudflare.dns.records WHERE zone_id = 'z'", DNS).ok, false);
});

test('the statement is read out of the approval request', () => {
  assert.equal(statementFrom("Approve run_mutation_query (mutation_create)?\n\nSQL: INSERT INTO t (a) SELECT 1"), 'INSERT INTO t (a) SELECT 1');
  assert.equal(statementFrom('Approve?'), '');
});
