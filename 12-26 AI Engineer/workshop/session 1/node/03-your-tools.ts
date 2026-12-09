// Step 3: your turn. Write two more function tools, each calling a public API with no key.
// Run it before you start: the agent says it has no tool for exchange rates or towns.
// Run it again after each TODO, then open the trace.
// The answer is in solution/03-your-tools.ts.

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

// TODO 1: write a getExchangeRate tool named get_exchange_rate with two arguments,
//   from_currency and to_currency, three-letter codes such as "USD" and "AUD".
//   Call https://api.frankfurter.dev/v1/latest with the params
//   base=<from_currency> and symbols=<to_currency>, and return the response text.
//   Copy getWeather: the name, the description, the zod parameters with
//   .describe(), the request and the return.

// TODO 2: write a findCity tool named find_city with one argument, name.
//   Call https://geocoding-api.open-meteo.com/v1/search with the params
//   name=<name> and count=5, and return the response text: up to five
//   places with that name, each with its latitude and longitude.
//   The description is what the model reads. Tell it to use this tool to get
//   coordinates for get_weather instead of guessing them.

const agent = new Agent({
  name: 'Assistant',
  instructions:
    "You answer the user's questions with your tools. " +
    'Answer only from what your tools return. ' +
    'If no tool can answer the question, say so.',
  model: 'gpt-6-luna',
  tools: [getWeather], // TODO 3: add your new tools to this list
});

const questions = process.argv.length > 2
  ? [process.argv.slice(2).join(' ')]
  : [
      'How many Australian dollars is 250 US dollars today?',
      'What is the weather in Wagga Wagga, New South Wales, right now?',
    ];

const traceId = await withTrace('Session 1 - your tools', async (trace) => {
  for (const question of questions) {
    console.log(`Q: ${question}`);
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
    console.log('\n');
  }
  return trace.traceId;
});
console.log(`Trace: ${traces.path(traceId)}`);
