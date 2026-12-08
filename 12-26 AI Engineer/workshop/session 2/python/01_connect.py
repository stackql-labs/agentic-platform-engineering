"""Demo step 2: replace the Session 1 stub tool with the StackQL MCP server.

The same question as Session 1, answered from your sandbox instead of canned data.
Ask your own question: python 01_connect.py "Which VPCs are in my sandbox?"
"""

import asyncio
import os
import sys
from pathlib import Path

from agents import Agent, RunHooks, Runner, trace
from agents.mcp import MCPServerStdio
from dotenv import load_dotenv

SESSION_DIR = Path(__file__).resolve().parent.parent
load_dotenv(SESSION_DIR / ".env")

# The server process gets these variables from us, by name, and nothing else.
AWS_CREDENTIALS = ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"]

INSTRUCTIONS = (
    "You answer questions about the user's AWS sandbox, in region ap-southeast-2, "
    "using the StackQL MCP tools. StackQL exposes cloud provider APIs as SQL tables "
    "named provider.service.resource, for example aws.ec2.instances. Before you query "
    "a table, use the discovery tools to find it and the parameters its SELECT needs. "
    "Answer only from what your queries return. "
    "If a tool refuses a request, report the refusal and stop: do not retry."
)


class ShowToolCalls(RunHooks):
    async def on_tool_start(self, context, agent, tool):
        print(f"  tool call: {tool.name} {getattr(context, 'tool_arguments', '')}")


async def main() -> None:
    question = " ".join(sys.argv[1:]) or "What is running in my sandbox right now?"
    async with MCPServerStdio(
        name="stackql",
        params={
            "command": "stackql",
            "args": ["mcp", "--mcp.server.type=stdio"],
            "env": {name: os.environ[name] for name in AWS_CREDENTIALS if os.environ.get(name)},
            "cwd": SESSION_DIR,  # the server caches providers in session 2/.stackql
        },
        client_session_timeout_seconds=120,
    ) as stackql:
        tools = await stackql.list_tools()
        print(f"Tools the agent can see ({len(tools)}): {', '.join(t.name for t in tools)}\n")

        agent = Agent(
            name="Sandbox assistant",
            instructions=INSTRUCTIONS,
            model="gpt-6-luna",
            mcp_servers=[stackql],
        )
        with trace("Session 2 - connect") as session_trace:
            result = await Runner.run(agent, question, max_turns=30, hooks=ShowToolCalls())

    print(f"\n{result.final_output}")
    print(f"\nTrace: https://platform.openai.com/logs/trace?trace_id={session_trace.trace_id}")


if __name__ == "__main__":
    asyncio.run(main())
