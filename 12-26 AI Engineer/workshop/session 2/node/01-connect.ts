// Demo step 2: replace the hand-written tools of Session 1 with the StackQL MCP server.
// No tool code here: the server brings its own tools, and they query your sandbox.
// Ask your own question: npm run connect -- "Which VPCs are in my sandbox?"

import { fileURLToPath } from 'node:url';
import { Agent, MCPServerStdio, RunContext, addTraceProcessor, run, withTrace } from '@openai/agents';
import { LocalTraceFile } from './local-trace.ts';

const sessionDir = fileURLToPath(new URL('..', import.meta.url));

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
  args: ['mcp', '--mcp.server.type=stdio', '--mcp.config', JSON.stringify({ server: { audit: AUDIT_LOG } })],
  env: credentials,
  cwd: sessionDir, // the server caches providers in session 2/.stackql
  clientSessionTimeoutSeconds: 120,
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

  const traceId = await withTrace('Session 2 - connect', async (trace) => {
    const result = await run(agent, question, { maxTurns: 30, stream: true });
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
