# Session 1 code-along: quickstart agent, one tool, one trace

You build the smallest useful agent with the OpenAI Agents SDK, give it one function tool, and read the agent loop in a trace. Then you write two more tools yourself. Pick Python or TypeScript: the files in `python/` and `node/` do the same thing step for step.

The tools read `sandbox.json`, canned sample data shared by both languages. Nothing here touches a cloud account. In Session 2, StackQL MCP replaces these hand-written tools with live queries against your sandbox.

| Step | Python | TypeScript |
| --- | --- | --- |
| 1. The smallest agent | `01_hello_agent.py` | `01-hello-agent.ts` |
| 2. One function tool and a trace | `02_function_tool.py` | `02-function-tool.ts` |
| 3. Your turn: two more tools | `03_your_tools.py` | `03-your-tools.ts` |
| Solution to step 3 | `solution/03_your_tools.py` | `solution/03-your-tools.ts` |

## Setup

Put your API key in a `.env` file in this folder. Both languages read it.

```bash
cp .env.example .env    # then paste your key into .env
```

The key must come from the OpenAI organization that holds your workshop credits. Never commit `.env` or show the key on screen.

Python (3.10 or later):

```bash
cd python
python -m venv .venv
source .venv/bin/activate        # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

TypeScript (Node 24 or later runs the `.ts` files directly, no build step):

```bash
cd node
npm install
```

All files use `gpt-6-luna`, the lowest-cost GPT-6 model. To try another GPT-6 model, change the `model` value in the file.

## Step 1: the smallest agent

```bash
python 01_hello_agent.py     # or: npm run step1
```

An agent is a name, instructions, a model and tools. `Runner.run` (Python) or `run` (TypeScript) runs the agent loop and returns a result; `final_output` is the answer.

This agent has no tools, so when you ask what is running in your sandbox it should tell you it cannot see it. The model only knows what a tool tells it.

## Step 2: one function tool

```bash
python 02_function_tool.py   # or: npm run step2
```

`list_instances` returns the instance list from `sandbox.json` as JSON. In Python, `@function_tool` builds the tool from the function: the name from the function name, the description from the docstring, the input schema from the type hints. In TypeScript, `tool()` takes the same three things explicitly, with a zod schema for the parameters.

The only change from step 1 is the tool. The model reads its description, decides to call it, and answers from what it returns.

Ask your own question:

```bash
python 02_function_tool.py "Which instances are stopped?"
npm run step2 -- "Which instances are stopped?"
```

## Step 3: read the trace

The run prints a `Trace:` link. Open it while signed in to platform.openai.com, in the organization that owns your API key. The run is named `Session 1 - function tool`.

You should see the loop:

1. Model call: the model asks for `list_instances`.
2. Tool call: your function runs; the trace shows its input and output.
3. Model call: the model reads the result and writes the answer.

Every run is traced by default. `trace()` in Python and `withTrace()` in TypeScript only give the run a name and let the script print its link.

## Your turn: two more tools

Open `03_your_tools.py` or `03-your-tools.ts`. Run it once first: the agent says it has no tool for buckets or prices. Then:

1. TODO 1, `list_buckets`: return the buckets from `sandbox.json` as JSON. Copy the pattern of `list_instances`.
2. TODO 2, `get_instance_price`: take one argument, `instance_type`, and return that type's monthly price. Describe the argument (an `Args:` section in the Python docstring, `.describe()` on the zod field). If the type is not in the table, return an error message instead of raising: the model reads it and can recover.
3. TODO 3: add both tools to the agent's `tools` list.

Run it again. The script asks two questions in one trace:

- "Are any of my storage buckets publicly readable?" should find `reports-export`.
- "What do my running instances cost per month in total?" should come to 48.18 USD: two `t3.small` and one `t3.micro`, with the stopped `reports-1` left out.

Open the trace for the second question. The loop runs more than once: `list_instances`, then `get_instance_price` for each type (often both in one turn), then the answer. You wrote no code for that order: the model chose it.

Stretch: add a `list_firewall_rules` tool that returns `firewall_rules` from `sandbox.json`, and ask "Is SSH open to the internet on any instance?"

The solution is in `solution/`: `python solution/03_your_tools.py` or `npm run solution`.

## Checkpoint

The agent answers from the stub tool, and you have opened a trace showing model call, tool call, model call.

## SDK names in both languages

| Concept | Python | TypeScript |
| --- | --- | --- |
| Define an agent | `Agent(name=..., instructions=..., model=..., tools=[...])` | `new Agent({ name, instructions, model, tools })` |
| Run the loop | `await Runner.run(agent, input)` | `await run(agent, input)` |
| The answer | `result.final_output` | `result.finalOutput` |
| Function tool | `@function_tool` on a typed function with a docstring | `tool({ name, description, parameters, execute })` |
| Name a trace | `with trace("name") as t:` | `await withTrace("name", async (t) => { ... })` |

## Next

One hand-written tool answers one kind of question, and every new question needs another tool. In Session 2 the agent gets the StackQL MCP server instead: one set of tools that can query any resource in your sandbox, live.
