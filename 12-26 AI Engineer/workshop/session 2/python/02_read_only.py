"""Demo steps 3 and 4: start the server read-only and give the agent only the read tools.

Then ask for a change: python 02_read_only.py "Stop every running EC2 instance in my sandbox"
The agent has no write tool to call. Comment out tool_filter and ask again:
this time the server itself refuses the write. Read both in the trace.
"""

import asyncio
import json
import os
import sys
from pathlib import Path

from agents import Agent, Runner, add_trace_processor, trace
from agents.mcp import MCPServerStdio, create_static_tool_filter
from dotenv import load_dotenv

from local_trace import LocalTraceFile

SESSION_DIR = Path(__file__).resolve().parent.parent
load_dotenv(SESSION_DIR / ".env")

# Keep a copy of each trace in traces/, to read without signing in to the OpenAI dashboard.
traces = LocalTraceFile()
add_trace_processor(traces)

# The server process gets these variables from us, by name, and nothing else.
AWS_CREDENTIALS = ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"]

# The server logs each tool call it receives, allowed or refused: one file per run in session 2/logs.
AUDIT_LOG = {"file": {"dir": "logs"}}

# Discovery and read tools only. The write tools never reach the model.
READ_TOOLS = [
    "list_services",
    "list_resources",
    "list_methods",
    "describe_method",
    "validate_select_query",
    "run_select_query",
]

INSTRUCTIONS = (
    "You answer questions about the user's AWS sandbox, in region ap-southeast-2, "
    "using the StackQL MCP tools. StackQL exposes cloud provider APIs as SQL tables "
    "named provider.service.resource, for example aws.ec2.instances. Before you query "
    "a table, use the discovery tools to find it and the parameters its SELECT needs. "
    "Answer only from what your queries return. "
    "If a tool refuses a request, report the refusal and stop: do not retry."
)


async def main() -> None:
    question = " ".join(sys.argv[1:]) or "What is running in my sandbox right now?"
    async with MCPServerStdio(
        name="stackql",
        params={
            "command": "stackql",
            "args": [
                "mcp",
                "--mcp.server.type=stdio",
                "--mcp.config",
                json.dumps({"server": {"mode": "read_only", "audit": AUDIT_LOG}}),  # layer 1: the server refuses writes
            ],
            "env": {name: os.environ[name] for name in AWS_CREDENTIALS if os.environ.get(name)},
            "cwd": SESSION_DIR,  # the server caches providers in session 2/.stackql
        },
        client_session_timeout_seconds=120,
        tool_filter=create_static_tool_filter(allowed_tool_names=READ_TOOLS),  # layer 2: the agent sees reads only
    ) as stackql:
        tools = await stackql.list_tools()
        print(f"Tools the agent can see ({len(tools)}): {', '.join(t.name for t in tools)}\n")

        agent = Agent(
            name="Sandbox assistant",
            instructions=INSTRUCTIONS,
            model="gpt-6-luna",
            mcp_servers=[stackql],
        )
        with trace("Session 2 - read only") as session_trace:
            result = Runner.run_streamed(agent, question, max_turns=30)
            async for event in result.stream_events():
                if event.type == "raw_response_event" and event.data.type == "response.output_text.delta":
                    print(event.data.delta, end="", flush=True)
                elif event.type == "run_item_stream_event" and event.name == "tool_called":
                    print(f"[tool call: {event.item.raw_item.name} {event.item.raw_item.arguments}]")
            print()

    print(f"\nTrace: {traces.path(session_trace.trace_id)}")


if __name__ == "__main__":
    asyncio.run(main())
