// Step 3: your turn. Write two more function tools and give them to the agent.
// Run it before you start: the agent says it has no tool for buckets or prices.
// Run it again after each TODO, then open the trace.
// The answer is in solution/03-your-tools.ts.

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

// TODO 1: write a listBuckets tool named list_buckets.
//   Return sandbox.buckets as JSON, the same way listInstances does.
//   The description is what the model reads, so say what the tool returns.

// TODO 2: write a getInstancePrice tool named get_instance_price that takes
//   one argument, instance_type, for example "t3.small".
//   Return that type's monthly price from sandbox.monthly_prices_usd.
//   Declare the argument in the zod schema and give it a .describe(): the
//   SDK puts that description in the tool's input schema.
//   If the type is not in the table, return an error message the model can
//   read instead of throwing.

const agent = new Agent({
  name: 'Sandbox assistant',
  instructions:
    "You answer questions about the user's cloud sandbox. " +
    'Answer only from what your tools return. ' +
    'If no tool can answer the question, say so.',
  model: 'gpt-6-luna',
  tools: [listInstances], // TODO 3: add your new tools to this list
});

const questions = process.argv.length > 2
  ? [process.argv.slice(2).join(' ')]
  : [
      'Are any of my storage buckets publicly readable?',
      'What do my running instances cost per month in total?',
    ];

await withTrace('Session 1 - your tools', async (trace) => {
  for (const question of questions) {
    const result = await run(agent, question);
    console.log(`Q: ${question}\n${result.finalOutput}\n`);
  }
  console.log(`Trace: https://platform.openai.com/logs/trace?trace_id=${trace.traceId}`);
});
