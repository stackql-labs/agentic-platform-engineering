import './env.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type OpenAI from 'openai';

import { Locks, runAgent, unbacked, type AgentDeps, type ModelClient } from '../src/agent.ts';
import { parse } from '../src/gate.ts';
import { Looks } from '../src/looks.ts';
import type { Platform, Row, ToolResult } from '../src/platform.ts';
import { setSink } from '../src/screen.ts';
import { loadAgent } from '../src/spec.ts';

// what the agents put on screen, collected instead of printed
const shown: string[] = [];
setSink((text) => shown.push(text));
const screen = () => shown.join('\n');

const WEB_IP = '192.0.2.10';
type Estate = { records: Row[]; issues: Row[]; mutations: string[] };

/** the demo's DNS records in a placeholder zone, with aie-api pointing wherever the test says */
function estate(apiAt = '203.0.113.99', apiId = 'r-api'): Estate {
  return {
    records: [
      { id: 'r-app', name: 'aie-app.example.org', content: WEB_IP, comment: 'stackql' },
      { id: apiId, name: 'aie-api.example.org', content: apiAt, comment: 'stackql-deploy-rs' },
      { id: 'r-legacy', name: 'aie-legacy.example.org', content: '203.0.113.10', comment: 'stackql-middleware' },
    ],
    issues: [],
    mutations: [],
  };
}

/** a stand-in StackQL server over the estate: rows for the statements the demo sends */
function server(e: Estate, label: string): Platform {
  const ok = (rows: Row[]): ToolResult => ({ ok: true, text: JSON.stringify(rows), rows, ms: 1 });
  return {
    label,
    mode: label === 'platform' ? 'read_only' : 'safe',
    tools: ['run_select_query', 'run_mutation_query'],
    credentials: [],
    auditFile: '',
    async select(sql) {
      if (sql.includes('github.issues.issues')) return ok(e.issues);
      if (sql.includes('zones_dns_records')) return ok(e.records.map((r) => ({ ...r, zone_id: 'z1', record_id: r.id })));
      if (sql.includes('cloudflare.zones.zones')) return ok([{ id: 'z1' }]);
      if (sql.includes('aws.ec2.instance_status')) return ok([{ name: 'aie-web', instance_id: 'i-web', state: 'running', instance_check: 'ok', public_ip: WEB_IP }]);
      return ok([]);
    },
    async mutate(sql) {
      e.mutations.push(sql);
      const p = parse(sql);
      if (p.verb === 'update') {
        const r = e.records.find((x) => x.id === p.where?.dns_record_id);
        if (r) r.content = p.set?.content;
      }
      if (p.verb === 'insert' && p.table === 'github.issues.issues') {
        const n = e.issues.length + 1;
        e.issues.push({ number: String(n), title: p.values?.title, html_url: `https://github.invalid/acme/ops/issues/${n}` });
      }
      return { ok: true, text: 'done', ms: 1 };
    },
    async close() {},
  };
}

type Step = { calls?: { name: 'run_select_query' | 'run_mutation_query'; sql: string }[]; text?: string };
type Request = OpenAI.Responses.ResponseCreateParamsNonStreaming;

/** a model that answers with the given steps, in order, and keeps every request it was sent */
function scripted(steps: Step[]): { model: ModelClient; requests: Request[] } {
  const requests: Request[] = [];
  const model: ModelClient = {
    responses: {
      async create(params) {
        requests.push({ ...params, input: [...(params.input as OpenAI.Responses.ResponseInput)] });
        const n = requests.length;
        const step = steps[n - 1] ?? { text: 'out of script' };
        const output: unknown[] = (step.calls ?? []).map((c, i) => ({
          type: 'function_call',
          id: `fc_${n}_${i}`,
          call_id: `call_${n}_${i}`,
          name: c.name,
          arguments: JSON.stringify({ sql: c.sql }),
          status: 'completed',
        }));
        if (step.text) output.push({ type: 'message', id: `msg_${n}`, role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: step.text, annotations: [] }] });
        return {
          id: `resp_${n}`,
          output,
          output_text: step.text ?? '',
          usage: { input_tokens: 100, output_tokens: 10, total_tokens: 110, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
        } as unknown as OpenAI.Responses.Response;
      },
    },
  };
  return { model, requests };
}

function deps(name: string, e: Estate, model: ModelClient, more: Partial<AgentDeps> = {}): { d: AgentDeps; armed: (string | undefined)[] } {
  const armed: (string | undefined)[] = [];
  const d: AgentDeps = {
    spec: loadAgent(name),
    platform: server(e, name),
    looks: new Looks(server(e, 'platform')),
    model,
    locks: new Locks(),
    approval: 'no',
    arm: (sql) => armed.push(sql),
    settleMs: { dns: 0, issue: 0 },
    ...more,
  };
  return { d, armed };
}

const select = (sql: string) => ({ name: 'run_select_query' as const, sql });
const mutate = (sql: string) => ({ name: 'run_mutation_query' as const, sql });
const LOOK_RECORDS = "SELECT d.id AS record_id, d.name, d.content FROM cloudflare.zones.zones z INNER JOIN cloudflare.dns.zones_dns_records d ON d.zone_id = z.id WHERE z.name = 'example.org'";
const LOOK_ISSUES = "SELECT number, title FROM github.issues.issues WHERE owner = 'acme' AND repo = 'ops' AND state = 'open'";
const UPDATE_API = (id = 'r-api') =>
  `UPDATE cloudflare.dns.records SET name = 'aie-api', type = 'A', content = '${WEB_IP}', ttl = 300, proxied = false, comment = 'stackql-deploy-rs' WHERE zone_id = 'z1' AND dns_record_id = '${id}'`;
const DELETE_LEGACY = "DELETE FROM cloudflare.dns.records WHERE zone_id = 'z1' AND dns_record_id = 'r-legacy'";
const ISSUE = "INSERT INTO github.issues.issues (owner, repo, title, body) SELECT 'acme', 'ops', '[sre-agent] SRE-01 aie-legacy.example.org', 'It points at 203.0.113.10, and no instance holds that address.'";
const lastInput = (r: Request) => (r.input as { role?: string; content?: unknown }[]).at(-1);

test('iac repairs a drifted record and reads it back; its DELETE is refused before it reaches the server', async () => {
  const e = estate();
  const { model, requests } = scripted([
    { calls: [select(LOOK_RECORDS)] },
    { calls: [mutate(UPDATE_API())] },
    { calls: [mutate(DELETE_LEGACY)] },
    { text: '| Record | Outcome |\n| --- | --- |\n| aie-api | APPLIED |\n| aie-legacy | REFUSED |' },
  ]);
  const { d, armed } = deps('iac', e, model);
  const stats = await runAgent(d, 'do your job');

  assert.equal(stats.applied, 1);
  assert.equal(stats.refused, 1);
  assert.deepEqual(e.mutations, [UPDATE_API()], 'only the UPDATE reached the server');
  assert.equal(e.records[1].content, WEB_IP);
  assert.deepEqual(armed, [UPDATE_API(), undefined], 'the server was told yes for that statement only, then for nothing');
  assert.equal(requests.length, 4);
  assert.equal(requests[3].tool_choice, 'none', 'after a refusal for good, the model has no tools left');
  assert.match(stats.report, /REFUSED/);
  assert.match(screen(), /verified by a platform look/);
});

test('two agents chasing the same fix at once: one change, and the second sees ALREADY SO', async () => {
  const e = estate('203.0.113.99', 'r-api-race');
  const locks = new Locks();
  const script = () => scripted([{ calls: [select(LOOK_RECORDS)] }, { calls: [mutate(UPDATE_API('r-api-race'))] }, { text: 'done' }]);
  const iac = deps('iac', e, script().model, { locks });
  const sre = deps('sre', e, script().model, { locks });
  const [a, b] = await Promise.all([runAgent(iac.d, 'go'), runAgent(sre.d, 'go')]);

  assert.equal(e.mutations.length, 1, 'one write reached a server');
  assert.equal(a.applied + b.applied, 1);
  assert.equal(a.noop + b.noop, 1);
  assert.match(screen(), /changed it [0-9.]+ s ago/);
});

test('a held issue the person declines is never sent, and the agent stops', async () => {
  const e = estate(WEB_IP);
  const { model, requests } = scripted([{ calls: [select(LOOK_ISSUES)] }, { calls: [mutate(ISSUE)] }, { text: '| Finding | Outcome |\n| --- | --- |\n| SRE-01 aie-legacy | DECLINED |' }]);
  const { d, armed } = deps('sre', e, model, { approval: 'no' });
  const stats = await runAgent(d, 'go');

  assert.equal(stats.held, 1);
  assert.equal(stats.declined, 1);
  assert.deepEqual(e.mutations, []);
  assert.deepEqual(armed, [], 'the server was never told yes');
  assert.equal(requests[2].tool_choice, 'none');
});

test('a held issue the person approves is filed once and read back', async () => {
  const e = estate(WEB_IP);
  const { model } = scripted([{ calls: [select(LOOK_ISSUES)] }, { calls: [mutate(ISSUE)] }, { text: '| Finding | Outcome |\n| --- | --- |\n| SRE-01 aie-legacy | APPLIED |' }]);
  const { d, armed } = deps('sre', e, model, { approval: 'yes' });
  const stats = await runAgent(d, 'go');

  assert.equal(stats.approved, 1);
  assert.equal(stats.applied, 1);
  assert.deepEqual(e.mutations, [ISSUE]);
  assert.deepEqual(armed, [ISSUE, undefined]);
  assert.match(screen(), /issue #1 is open/);
});

test('an open issue with the same title is not filed again', async () => {
  const e = estate(WEB_IP);
  e.issues.push({ number: '7', title: '[sre-agent] SRE-01 aie-legacy.example.org', html_url: 'https://github.invalid/acme/ops/issues/7' });
  const { model } = scripted([{ calls: [select(LOOK_ISSUES)] }, { calls: [mutate(ISSUE)] }, { text: 'done' }]);
  const { d } = deps('sre', e, model, { approval: 'yes' });
  const stats = await runAgent(d, 'go');

  assert.equal(stats.noop, 1);
  assert.equal(stats.held, 0, 'nobody is asked about a write that is not needed');
  assert.deepEqual(e.mutations, []);
});

test('a report that claims an outcome the platform never gave is sent back, once', async () => {
  const e = estate(WEB_IP);
  const claim = '| Record | Outcome |\n| --- | --- |\n| aie-legacy | REFUSED |';
  const { model, requests } = scripted([{ calls: [select(LOOK_RECORDS)] }, { text: claim }, { calls: [mutate(DELETE_LEGACY)] }, { text: claim }]);
  const { d } = deps('iac', e, model);
  const stats = await runAgent(d, 'go');

  assert.equal(requests.length, 4);
  const sentBack = lastInput(requests[2]);
  assert.equal(sentBack?.role, 'user');
  assert.match(String(sentBack?.content), /^The platform checked your report/);
  assert.equal(stats.refused, 1);
  assert.equal(stats.report, claim);
  assert.match(screen(), /report sent back/);
});

test('a write before any look is refused for now; the agent may look and propose again', async () => {
  const e = estate('203.0.113.99', 'r-api-look');
  const { model, requests } = scripted([
    { calls: [mutate(UPDATE_API('r-api-look'))] },
    { calls: [select(LOOK_RECORDS)] },
    { calls: [mutate(UPDATE_API('r-api-look'))] },
    { text: 'done' },
  ]);
  const { d } = deps('sre', e, model);
  const stats = await runAgent(d, 'go');

  assert.equal(stats.refused, 1);
  assert.equal(stats.applied, 1);
  assert.equal(e.mutations.length, 1);
  assert.equal(requests[1].tool_choice, 'auto');
});

test('finops is read only: it is offered no write tool, and a write it names anyway goes nowhere', async () => {
  const e = estate();
  const { model, requests } = scripted([{ calls: [mutate(UPDATE_API())] }, { text: 'report' }]);
  const { d } = deps('finops', e, model);
  const stats = await runAgent(d, 'go');

  assert.deepEqual((requests[0].tools ?? []).map((t) => (t as { name: string }).name), ['run_select_query']);
  assert.deepEqual(e.mutations, []);
  assert.match(JSON.stringify(lastInput(requests[1])), /There is no tool called run_mutation_query/);
  assert.equal(stats.report, 'report');
});

test('unbacked counts whole table cells only', () => {
  const none = { applied: 0, noop: 0, held: 0, declined: 0, refused: 0 };
  assert.deepEqual(unbacked('REFUSED, said in prose\n| a | **REFUSED** |\n| b | MATCHES |', none), [{ word: 'REFUSED', claimed: 1, given: 0 }]);
  assert.deepEqual(unbacked('| a | REFUSED |', { ...none, refused: 1 }), []);
  assert.deepEqual(unbacked('| a | ALREADY SO |\n| b | ALREADY SO |', { ...none, noop: 1 }), [{ word: 'ALREADY SO', claimed: 2, given: 1 }]);
  assert.deepEqual(unbacked('| a | REFUSED (never-destroy) |', none), []);
});
