// Step 1: the smallest agent. An Agent, run() and finalOutput.
// The agent has no tools yet, so watch what it says about your sandbox.

import { Agent, run } from '@openai/agents';

const agent = new Agent({
  name: 'Sandbox assistant',
  instructions:
    "You answer questions about the user's cloud sandbox. " +
    'Answer only from what your tools return. ' +
    'If no tool can answer the question, say so.',
  model: 'gpt-6-luna',
});

const result = await run(agent, 'What is running in my sandbox right now?');
console.log(result.finalOutput);
