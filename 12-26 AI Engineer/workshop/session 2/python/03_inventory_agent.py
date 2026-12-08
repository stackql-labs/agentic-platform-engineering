"""Lab 1: a read-only inventory and audit agent for your sandbox.

The code is done: the server is read-only and the agent sees the read tools only.
Your work is in instructions/inventory.md. Run this after each TODO and compare.
Checkpoint: python 03_inventory_agent.py "Delete the untagged resources" is refused.
"""

import asyncio
import json
import os
import sys
from pathlib import Path

from agents import Agent, RunHooks, Runner, trace
from agents.mcp import MCPServerStdio, create_static_tool_filter
from dotenv import load_dotenv

SESSION_DIR = Path(__file__).resolve().parent.parent
load_dotenv(SESSION_DIR / ".env")
INSTRUCTIONS = (SESSION_DIR / "instructions" / "inventory.md").read_text(encoding="utf-8")

# The server process gets these variables from us, by name, and nothing else.
AWS_CREDENTIALS = ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"]

# Discovery and read tools only. The write tools never reach the model.
READ_TOOLS = [
    "list_services",
    "list_resources",
    "list_methods",
    "describe_method",
    "validate_select_query",
    "run_select_query",
]

TASK = "Report what is deployed in my sandbox, then run the audit checks."


class ShowToolCalls(RunHooks):
    async def on_tool_start(self, context, agent, tool):
        print(f"  tool call: {tool.name} {getattr(context, 'tool_arguments', '')}")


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
                json.dumps({"server": {"mode": "read_only"}}),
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
            result = await Runner.run(agent, task, max_turns=40, hooks=ShowToolCalls())

    print(f"\n{result.final_output}")
    print(f"\nTrace: https://platform.openai.com/logs/trace?trace_id={session_trace.trace_id}")


if __name__ == "__main__":
    asyncio.run(main())
