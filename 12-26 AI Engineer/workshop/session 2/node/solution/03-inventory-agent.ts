// Lab 1 solution: the same agent, with the finished instructions in instructions/inventory.solution.md.
// Run it from the node folder: npm run solution

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Agent, MCPServerStdio, createMCPToolStaticFilter, run, withTrace } from '@openai/agents';

const sessionDir = fileURLToPath(new URL('../..', import.meta.url));
const INSTRUCTIONS = readFileSync(new URL('../../instructions/inventory.solution.md', import.meta.url), 'utf8');

// The server process gets these variables from us, by name, and nothing else.
const AWS_CREDENTIALS = ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN'];
const credentials = Object.fromEntries(
  AWS_CREDENTIALS.filter((name) => process.env[name]).map((name) => [name, process.env[name]!]),
);

// Discovery and read tools only. The write tools never reach the model.
const READ_TOOLS = [
  'list_services',
  'list_resources',
  'list_methods',
  'describe_method',
  'validate_select_query',
  'run_select_query',
];

const TASK = 'Report what is deployed in my sandbox, then run the audit checks.';
const task = process.argv.slice(2).join(' ') || TASK;

const stackql = new MCPServerStdio({
  name: 'stackql',
  command: 'stackql',
  args: ['mcp', '--mcp.server.type=stdio', '--mcp.config', JSON.stringify({ server: { mode: 'read_only' } })],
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
  agent.on('agent_tool_start', (_context, tool, { toolCall }) => {
    console.log(`  tool call: ${tool.name} ${'arguments' in toolCall ? toolCall.arguments : ''}`);
  });

  await withTrace('Session 2 - Lab 1 inventory', async (trace) => {
    const result = await run(agent, task, { maxTurns: 40 });
    console.log(`\n${result.finalOutput}`);
    console.log(`\nTrace: https://platform.openai.com/logs/trace?trace_id=${trace.traceId}`);
  });
} finally {
  await stackql.close();
}
