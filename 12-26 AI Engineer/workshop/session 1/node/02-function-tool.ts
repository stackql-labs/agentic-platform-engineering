// Step 2: give the agent one function tool that calls a public API, then read the loop in the trace.
// Ask your own question: npm run step2 -- "Is it windy in Melbourne right now?"

import { Agent, addTraceProcessor, run, tool, withTrace } from '@openai/agents';
import { z } from 'zod';
import { LocalTraceFile } from './local-trace.ts';

// Keep a copy of each trace in traces/, to read without signing in to the OpenAI dashboard.
const traces = new LocalTraceFile();
addTraceProcessor(traces);

const getWeather = tool({
  name: 'get_weather',
  description:
    'Get the current weather at a location from the Open-Meteo API: temperature, ' +
    'feels-like temperature, humidity, rain, wind speed and a WMO weather code.',
  parameters: z.object({
    latitude: z.number().describe('Latitude in decimal degrees, for example -33.87.'),
    longitude: z.number().describe('Longitude in decimal degrees, for example 151.21.'),
  }),
  async execute({ latitude, longitude }) {
    const params = new URLSearchParams({
      latitude: String(latitude),
      longitude: String(longitude),
      current:
        'temperature_2m,apparent_temperature,relative_humidity_2m,' +
        'precipitation,wind_speed_10m,weather_code',
      timezone: 'auto',
    });
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Open-Meteo returned HTTP ${response.status}`);
    return response.text();
  },
});

const agent = new Agent({
  name: 'Assistant',
  instructions:
    "You answer the user's questions with your tools. " +
    'Answer only from what your tools return. ' +
    'If no tool can answer the question, say so.',
  model: 'gpt-6-luna',
  tools: [getWeather],
});

const question = process.argv.slice(2).join(' ') || 'What is the weather in Sydney right now?';

const traceId = await withTrace('Session 1 - function tool', async (trace) => {
  const result = await run(agent, question, { stream: true });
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
