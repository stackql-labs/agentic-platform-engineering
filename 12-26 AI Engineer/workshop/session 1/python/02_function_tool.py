"""Step 2: give the agent one function tool, then read the loop in the trace.

Ask your own question: python 02_function_tool.py "Which instances are stopped?"
"""

import asyncio
import json
import sys
from pathlib import Path

from agents import Agent, Runner, function_tool, trace
from dotenv import load_dotenv

SESSION_DIR = Path(__file__).resolve().parent.parent
load_dotenv(SESSION_DIR / ".env")
SANDBOX = json.loads((SESSION_DIR / "sandbox.json").read_text())


@function_tool
def list_instances() -> str:
    """List the compute instances in my sandbox with their region, type, state and tags.

    Returns canned sample data for this exercise, not a live query.
    """
    return json.dumps(SANDBOX["instances"])


agent = Agent(
    name="Sandbox assistant",
    instructions=(
        "You answer questions about the user's cloud sandbox. "
        "Answer only from what your tools return. "
        "If no tool can answer the question, say so."
    ),
    model="gpt-6-luna",
    tools=[list_instances],
)


async def main() -> None:
    question = " ".join(sys.argv[1:]) or "What is running in my sandbox right now?"
    with trace("Session 1 - function tool") as session_trace:
        result = await Runner.run(agent, question)
    print(result.final_output)
    print(f"\nTrace: https://platform.openai.com/logs/trace?trace_id={session_trace.trace_id}")


if __name__ == "__main__":
    asyncio.run(main())
