// Demo steps 3 and 4: start the server read-only and give the agent only the read tools.
// Then ask for a change: npm run read-only -- "Stop every running EC2 instance in my sandbox"
// The agent has no write tool to call. Comment out toolFilter and ask again:
// this time the server itself refuses the write. Read both in the trace.

import { fileURLToPath } from 'node:url';
import { Agent, MCPServerStdio, RunContext, createMCPToolStaticFilter, run, withTrace } from '@openai/agents';

const sessionDir = fileURLToPath(new URL('..', import.meta.url));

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

const INSTRUCTIONS =
  "You answer questions about the user's AWS sandbox, in region ap-southeast-2, " +
  'using the StackQL MCP tools. StackQL exposes cloud provider APIs as SQL tables ' +
  'named provider.service.resource, for example aws.ec2.instances. Before you query ' +
  'a table, use the discovery tools to find it and the parameters its SELECT needs. ' +
  'Answer only from what your queries return. ' +
  'If a tool refuses a request, report the refusal and stop: do not retry.';

const question = process.argv.slice(2).join(' ') || 'What is running in my sandbox right now?';

const stackql = new MCPServerStdio({
  name: 'stackql',
  command: 'stackql',
  args: [
    'mcp',
    '--mcp.server.type=stdio',
    '--mcp.config',
    JSON.stringify({ server: { mode: 'read_only' } }), // layer 1: the server refuses writes
  ],
  env: credentials,
  cwd: sessionDir, // the server caches providers in session 2/.stackql
  clientSessionTimeoutSeconds: 120,
  toolFilter: createMCPToolStaticFilter({ allowed: READ_TOOLS }), // layer 2: the agent sees reads only
});
await stackql.connect();

try {
  const agent = new Agent({
    name: 'Sandbox assistant',
    instructions: INSTRUCTIONS,
    model: 'gpt-6-luna',
    mcpServers: [stackql],
  });
  const tools = await agent.getAllTools(new RunContext());
  console.log(`Tools the agent can see (${tools.length}): ${tools.map((t) => t.name).join(', ')}\n`);
  agent.on('agent_tool_start', (_context, tool, { toolCall }) => {
    console.log(`  tool call: ${tool.name} ${'arguments' in toolCall ? toolCall.arguments : ''}`);
  });

  await withTrace('Session 2 - read only', async (trace) => {
    const result = await run(agent, question, { maxTurns: 30 });
    console.log(`\n${result.finalOutput}`);
    console.log(`\nTrace: https://platform.openai.com/logs/trace?trace_id=${trace.traceId}`);
  });
} finally {
  await stackql.close();
}
