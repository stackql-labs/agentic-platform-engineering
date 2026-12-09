"""Lab 1: a read-only inventory and audit agent for your workshop folder in AWS Parameter Store.

The code is done: the server is read-only and the agent sees the read tools only.
Your work is in instructions/inventory.md. Run this after each TODO and compare.
Checkpoint: python 03_inventory_agent.py "Delete the untagged parameters" is refused.
"""

import asyncio
import json
import os
import re
import sys
from pathlib import Path

from agents import Agent, Runner, add_trace_processor, trace
from agents.mcp import MCPServerStdio, create_static_tool_filter
from dotenv import load_dotenv

from local_trace import LocalTraceFile

SESSION_DIR = Path(__file__).resolve().parent.parent
load_dotenv(SESSION_DIR / ".env")

# Your user name from your card. Your parameters are under /workshop/<user name>.
WORKSHOP_USER = os.environ.get("WORKSHOP_USER", "")
if not re.fullmatch(r"workshop-user-\d+", WORKSHOP_USER):
    sys.exit("Set WORKSHOP_USER in .env to the user name on your card, for example workshop-user-7.")

# The TODO comments are for you, not the model: drop them, and put your user name in.
INSTRUCTIONS = re.sub(
    r"<!--.*?-->", "", (SESSION_DIR / "instructions" / "inventory.md").read_text(encoding="utf-8"), flags=re.S
).replace("{workshop_user}", WORKSHOP_USER)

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

TASK = "Report the parameters in my workshop folder, then run the audit checks."


async def main() -> None:
    task = " ".join(sys.argv[1:]) or TASK
    async with MCPServerStdio(
        name="stackql",
        params={
            "command": "stackql",
            "args": [
                "mcp",
                "--mcp.server.type=stdio",
                "--mcp.config",
                json.dumps({"server": {"mode": "read_only", "audit": AUDIT_LOG}}),
            ],
            "env": {name: os.environ[name] for name in AWS_CREDENTIALS if os.environ.get(name)},
            "cwd": SESSION_DIR,
        },
        client_session_timeout_seconds=120,
        tool_filter=create_static_tool_filter(allowed_tool_names=READ_TOOLS),
    ) as stackql:
        agent = Agent(
            name="Inventory agent",
            instructions=INSTRUCTIONS,
            model="gpt-6-luna",
            mcp_servers=[stackql],
        )
        with trace("Session 2 - Lab 1 inventory") as session_trace:
            result = Runner.run_streamed(agent, task, max_turns=40)
            async for event in result.stream_events():
                if event.type == "raw_response_event" and event.data.type == "response.output_text.delta":
                    print(event.data.delta, end="", flush=True)
                elif event.type == "run_item_stream_event" and event.name == "tool_called":
                    print(f"[tool call: {event.item.raw_item.name} {event.item.raw_item.arguments}]")
            print()

    print(f"\nTrace: {traces.path(session_trace.trace_id)}")


if __name__ == "__main__":
    asyncio.run(main())
