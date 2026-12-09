// Step 3 solution: get_exchange_rate, find_city, and the stretch tool get_next_public_holidays.
// Run it from the node folder: npm run solution

import { Agent, addTraceProcessor, run, tool, withTrace } from '@openai/agents';
import { z } from 'zod';
import { LocalTraceFile } from '../local-trace.ts';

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

const getExchangeRate = tool({
  name: 'get_exchange_rate',
  description:
    'Get the latest exchange rate between two currencies from the Frankfurter API ' +
    '(European Central Bank reference rates, updated once each working day).',
  parameters: z.object({
    from_currency: z.string().describe('Three-letter code of the currency to convert from, for example USD.'),
    to_currency: z.string().describe('Three-letter code of the currency to convert to, for example AUD.'),
  }),
  async execute({ from_currency, to_currency }) {
    const params = new URLSearchParams({ base: from_currency, symbols: to_currency });
    const response = await fetch(`https://api.frankfurter.dev/v1/latest?${params}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Frankfurter returned HTTP ${response.status}`);
    return response.text();
  },
});

const findCity = tool({
  name: 'find_city',
  description:
    'Find places by name with the Open-Meteo geocoding API. Returns up to five ' +
    'matches, each with its country, state or region, latitude and longitude. ' +
    'Use this to get coordinates for get_weather instead of guessing them, and ' +
    'pick the match the user means.',
  parameters: z.object({
    name: z.string().describe('The place name, for example Wagga Wagga.'),
  }),
  async execute({ name }) {
    const params = new URLSearchParams({ name, count: '5' });
    const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Open-Meteo geocoding returned HTTP ${response.status}`);
    return response.text();
  },
});

// Stretch: one more tool, and a question that needs it.
const getNextPublicHolidays = tool({
  name: 'get_next_public_holidays',
  description: 'List the public holidays in a country over the next twelve months, from the Nager.Date API.',
  parameters: z.object({
    country_code: z.string().describe('Two-letter ISO country code, for example AU.'),
  }),
  async execute({ country_code }) {
    const response = await fetch(
      `https://date.nager.at/api/v3/NextPublicHolidays/${encodeURIComponent(country_code)}`,
      { signal: AbortSignal.timeout(10_000) },
    );
    if (!response.ok) throw new Error(`Nager.Date returned HTTP ${response.status}`);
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
  tools: [getWeather, getExchangeRate, findCity, getNextPublicHolidays],
});

const questions = process.argv.length > 2
  ? [process.argv.slice(2).join(' ')]
  : [
      'How many Australian dollars is 250 US dollars today?',
      'What is the weather in Wagga Wagga, New South Wales, right now?',
      'When is the next public holiday in Australia?',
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
