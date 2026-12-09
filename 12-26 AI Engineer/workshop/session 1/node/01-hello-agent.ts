// Step 1: the smallest agent. An Agent, run() with stream: true, the answer streamed as it is written.
// The agent has no tools yet, so watch what it says about live weather.

import { Agent, run } from '@openai/agents';

const agent = new Agent({
  name: 'Assistant',
  instructions:
    "You answer the user's questions with your tools. " +
    'Answer only from what your tools return. ' +
    'If no tool can answer the question, say so.',
  model: 'gpt-6-luna',
});

const result = await run(agent, 'What is the weather in Sydney right now?', { stream: true });
for await (const event of result) {
  if (event.type === 'raw_model_stream_event' && event.data.type === 'output_text_delta') {
    process.stdout.write(event.data.delta);
  }
}
await result.completed;
console.log();
