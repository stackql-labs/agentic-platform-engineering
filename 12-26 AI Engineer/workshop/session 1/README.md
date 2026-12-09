# Session 1 code-along: quickstart agent, one tool, one trace

You build the smallest useful agent with the OpenAI Agents SDK, give it one function tool, and read the agent loop in a trace. Then you write two more tools yourself. Pick Python or TypeScript: the files in `python/` and `node/` do the same thing step for step.

The tools call free public web APIs that need no key or account. Nothing here touches a cloud account; that starts in Session 2.

| Step | Python | TypeScript |
| --- | --- | --- |
| 1. The smallest agent | `01_hello_agent.py` | `01-hello-agent.ts` |
| 2. One function tool and a trace | `02_function_tool.py` | `02-function-tool.ts` |
| 3. Your turn: two more tools | `03_your_tools.py` | `03-your-tools.ts` |
| Solution to step 3 | `solution/03_your_tools.py` | `solution/03-your-tools.ts` |
| Writes each trace to `traces/` | `local_trace.py` | `local-trace.ts` |

## Setup

Put your API key in a `.env` file in this folder. Both languages read it.

macOS:

```bash
cp .env.example .env
```

PowerShell:

```powershell
Copy-Item .env.example .env
```

Then paste your key into `.env`. The key must come from the OpenAI organization that holds your workshop credits. Never commit `.env` or show the key on screen.

Python (3.10 or later), macOS:

```bash
cd python
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Python (3.10 or later), PowerShell:

```powershell
cd python
python -m venv .venv
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned -Force   # lets this window run the activate script
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

TypeScript (Node 24 or later runs the `.ts` files directly, no build step):

```bash
cd node
npm install
```

All files use `gpt-6-luna`, the lowest-cost GPT-6 model. To try another GPT-6 model, change the `model` value in the file.

## Step 1: the smallest agent

Python:

```bash
python 01_hello_agent.py
```

TypeScript:

```bash
npm run step1
```

An agent is a name, instructions, a model and tools. `Runner.run_streamed` (Python) or `run(..., { stream: true })` (TypeScript) runs the agent loop and gives you its events as they happen. The script prints the text deltas, so the answer appears as the model writes it. Without streaming, `Runner.run` or `run` waits for the loop to finish and returns the answer in `final_output` (`finalOutput` in TypeScript).

This agent has no tools, and it is asked about the weather in Sydney right now. It should say it cannot know: a model has no live data. Anything current has to come from a tool.

## Step 2: one function tool

Python:

```bash
python 02_function_tool.py
```

TypeScript:

```bash
npm run step2
```

`get_weather` calls the Open-Meteo forecast API for a latitude and longitude and returns its JSON. In Python, `@function_tool` builds the tool from the function: the name from the function name, the description from the docstring, and the input schema from the type hints and the `Args:` section. In TypeScript, `tool()` takes the same things explicitly, with a zod schema for the parameters.

Apart from the trace, the only change from step 1 is the tool. The model reads its description, decides to call it, works out the coordinates for Sydney itself, and answers from what the API returns. The script also prints a `[tool call: ...]` line from the stream each time the model calls a tool, with the arguments it chose.

Ask your own question. Python:

```bash
python 02_function_tool.py "Is it windy in Melbourne right now?"
```

TypeScript:

```bash
npm run step2 -- "Is it windy in Melbourne right now?"
```

## Step 3: read the trace

The run ends with `Trace: traces/trace_....json`. Open that file in your editor. It is the trace of the run, named `Session 1 - function tool`, with each span nested under the one that started it: the run (`task`), the agent, then one `turn` for each pass through the loop.

You should see the loop:

1. Turn 1, `response`: a model call. Its `output` is a `function_call` to `get_weather`, with a latitude and longitude the model chose.
2. Turn 1, `function`: your function runs. `input` is the arguments, `output` is the API's response.
3. Turn 2, `response`: the model is called again. Its `input` now ends with your function's result, and its `output` is the answer.

Every run is traced by default, and the SDK sends each trace to the OpenAI dashboard of the organization that owns your API key. You do not need to sign in there: `add_trace_processor` (`addTraceProcessor` in TypeScript) adds a second trace processor, `LocalTraceFile`, which writes the same trace to `traces/`. `trace()` in Python and `withTrace()` in TypeScript give the run its name and its id.

## Your turn: two more tools

Open `03_your_tools.py` or `03-your-tools.ts`. Run it once first: the agent says it has no tool for exchange rates. Then:

1. TODO 1, `get_exchange_rate`: two arguments, `from_currency` and `to_currency`. Call `https://api.frankfurter.dev/v1/latest` with `base` and `symbols`. Copy the pattern of `get_weather`.
2. TODO 2, `find_city`: one argument, `name`. Call `https://geocoding-api.open-meteo.com/v1/search` with `name` and `count=5`. Write the description so the model uses this tool for coordinates instead of guessing them.
3. TODO 3: add both tools to the agent's `tools` list.

Run it again. The script asks two questions in one trace:

- "How many Australian dollars is 250 US dollars today?" should call `get_exchange_rate` once, then do the sum.
- "What is the weather in Wagga Wagga, New South Wales, right now?" should call `find_city`, then `get_weather`.

Open the trace file and find the second question, the second `task`. The loop calls a tool twice: `find_city` returns more than one Wagga Wagga (there is a small one in Western Australia), the model picks the one in New South Wales, then calls `get_weather` with its coordinates. You wrote no code for that order or that choice: the model made them from your tool descriptions.

If an API call fails, the SDK catches the error and hands it to the model as the tool's result, so the agent can say what went wrong instead of crashing.

Stretch: add a `get_next_public_holidays` tool for `https://date.nager.at/api/v3/NextPublicHolidays/{country_code}`, and ask "When is the next public holiday in Australia?"

The solution is in `solution/`: `python solution/03_your_tools.py` or `npm run solution`.

## Checkpoint

The agent answers from a tool you wrote, and you have opened a trace showing model call, tool call, model call.

## SDK names in both languages

| Concept | Python | TypeScript |
| --- | --- | --- |
| Define an agent | `Agent(name=..., instructions=..., model=..., tools=[...])` | `new Agent({ name, instructions, model, tools })` |
| Run the loop, streamed | `result = Runner.run_streamed(agent, input)` | `const result = await run(agent, input, { stream: true })` |
| Read the events | `async for event in result.stream_events():` | `for await (const event of result) { ... }` |
| A piece of the answer | `raw_response_event` with `data.type == "response.output_text.delta"` | `raw_model_stream_event` with `data.type === 'output_text_delta'` |
| A tool call | `run_item_stream_event` named `tool_called` | `run_item_stream_event` with a `tool_call_item` |
| Run the loop, not streamed | `await Runner.run(agent, input)`, then `result.final_output` | `await run(agent, input)`, then `result.finalOutput` |
| Function tool | `@function_tool` on a typed function with a docstring | `tool({ name, description, parameters, execute })` |
| Name a trace | `with trace("name") as t:` | `await withTrace("name", async (t) => { ... })` |
| Add a trace processor | `add_trace_processor(LocalTraceFile())` | `addTraceProcessor(new LocalTraceFile())` |

## Public APIs used

All three are free and need no key. Be kind to them: a room of 30 shares one network address.

- [Open-Meteo](https://open-meteo.com/): forecast and geocoding APIs. Free for non-commercial use; weather data by Open-Meteo.com, licensed CC BY 4.0.
- [Frankfurter](https://frankfurter.dev/): exchange rates from the European Central Bank, updated once each working day.
- [Nager.Date](https://date.nager.at/): public holidays by country.

## Next

Every API here needed a tool written by hand, and every new question needs another one. In Session 2 the agent connects to an MCP server instead: one connection that brings a whole set of tools, which query your cloud sandbox live.
