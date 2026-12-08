// Step 2: give the agent one function tool, then read the loop in the trace.
// Ask your own question: npm run step2 -- "Which instances are stopped?"

import { Agent, run, tool, withTrace } from '@openai/agents';
import { z } from 'zod';
import sandbox from '../sandbox.json' with { type: 'json' };

const listInstances = tool({
  name: 'list_instances',
  description:
    'List the compute instances in my sandbox with their region, type, state and tags. ' +
    'Returns canned sample data for this exercise, not a live query.',
  parameters: z.object({}),
  async execute() {
    return JSON.stringify(sandbox.instances);
  },
});

const agent = new Agent({
  name: 'Sandbox assistant',
  instructions:
    "You answer questions about the user's cloud sandbox. " +
    'Answer only from what your tools return. ' +
    'If no tool can answer the question, say so.',
  model: 'gpt-6-luna',
  tools: [listInstances],
});

const question = process.argv.slice(2).join(' ') || 'What is running in my sandbox right now?';

await withTrace('Session 1 - function tool', async (trace) => {
  const result = await run(agent, question);
  console.log(result.finalOutput);
  console.log(`\nTrace: https://platform.openai.com/logs/trace?trace_id=${trace.traceId}`);
});
