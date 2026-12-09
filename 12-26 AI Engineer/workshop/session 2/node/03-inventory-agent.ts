// Lab 1: a read-only inventory and audit agent for your workshop folder in AWS Parameter Store.
// The code is done: the server is read-only and the agent sees the read tools only.
// Your work is in instructions/inventory.md. Run this after each TODO and compare.
// Checkpoint: npm run lab1 -- "Delete the untagged parameters" is refused.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Agent, MCPServerStdio, addTraceProcessor, createMCPToolStaticFilter, run, withTrace } from '@openai/agents';
import { LocalTraceFile } from './local-trace.ts';

const sessionDir = fileURLToPath(new URL('..', import.meta.url));

// Your user name from your card. Your parameters are under /workshop/<user name>.
const WORKSHOP_USER = process.env.WORKSHOP_USER ?? '';
if (!/^workshop-user-\d+$/.test(WORKSHOP_USER)) {
  console.error('Set WORKSHOP_USER in .env to the user name on your card, for example workshop-user-7.');
  process.exit(1);
}

// The TODO comments are for you, not the model: drop them, and put your user name in.
const INSTRUCTIONS = readFileSync(new URL('../instructions/inventory.md', import.meta.url), 'utf8')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replaceAll('{workshop_user}', WORKSHOP_USER);

// Keep a copy of each trace in traces/, to read without signing in to the OpenAI dashboard.
const traces = new LocalTraceFile();
addTraceProcessor(traces);

// The server process gets these variables from us, by name, and nothing else.
const AWS_CREDENTIALS = ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN'];
const credentials = Object.fromEntries(
  AWS_CREDENTIALS.filter((name) => process.env[name]).map((name) => [name, process.env[name]!]),
);

// The server logs each tool call it receives, allowed or refused: one file per run in session 2/logs.
const AUDIT_LOG = { file: { dir: 'logs' } };

// Discovery and read tools only. The write tools never reach the model.
const READ_TOOLS = [
  'list_services',
  'list_resources',
  'list_methods',
  'describe_method',
  'validate_select_query',
  'run_select_query',
];

const TASK = 'Report the parameters in my workshop folder, then run the audit checks.';
const task = process.argv.slice(2).join(' ') || TASK;

const stackql = new MCPServerStdio({
  name: 'stackql',
  command: 'stackql',
  args: ['mcp', '--mcp.server.type=stdio', '--mcp.config', JSON.stringify({ server: { mode: 'read_only', audit: AUDIT_LOG } })],
  env: credentials,
  cwd: sessionDir,
  clientSessionTimeoutSeconds: 120,
  toolFilter: createMCPToolStaticFilter({ allowed: READ_TOOLS }),
});
await stackql.connect();

try {
  const agent = new Agent({
    name: 'Inventory agent',
    instructions: INSTRUCTIONS,
    model: 'gpt-6-luna',
    mcpServers: [stackql],
  });

  const traceId = await withTrace('Session 2 - Lab 1 inventory', async (trace) => {
    const result = await run(agent, task, { maxTurns: 40, stream: true });
    for await (const event of result) {
      if (event.type === 'raw_model_stream_event' && event.data.type === 'output_text_delta') {
        process.stdout.write(event.data.delta);
      } else if (event.type === 'run_item_stream_event' && event.item.type === 'tool_call_item') {
        const call = event.item.rawItem;
        if (call.type === 'function_call') console.log(`[tool call: ${call.name} ${call.arguments}]`);
      }
    }
    await result.completed;
    return trace.traceId;
  });
  console.log(`\n\nTrace: ${traces.path(traceId)}`);
} finally {
  await stackql.close();
}
