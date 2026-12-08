"""Step 3: your turn. Write two more function tools and give them to the agent.

Run it before you start: the agent says it has no tool for buckets or prices.
Run it again after each TODO, then open the trace.
The answer is in solution/03_your_tools.py.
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


# TODO 1: write a list_buckets tool.
#   Return SANDBOX["buckets"] as JSON, the same way list_instances does.
#   The docstring becomes the tool description the model reads, so say
#   what the tool returns.


# TODO 2: write a get_instance_price tool that takes one argument,
#   instance_type: str, for example "t3.small".
#   Return that type's monthly price from SANDBOX["monthly_prices_usd"].
#   Describe the argument in an "Args:" section of the docstring: the SDK
#   puts that description in the tool's input schema.
#   If the type is not in the table, return an error message the model can
#   read instead of raising an exception.


agent = Agent(
    name="Sandbox assistant",
    instructions=(
        "You answer questions about the user's cloud sandbox. "
        "Answer only from what your tools return. "
        "If no tool can answer the question, say so."
    ),
    model="gpt-6-luna",
    tools=[list_instances],  # TODO 3: add your new tools to this list
)

QUESTIONS = [
    "Are any of my storage buckets publicly readable?",
    "What do my running instances cost per month in total?",
]


async def main() -> None:
    questions = [" ".join(sys.argv[1:])] if len(sys.argv) > 1 else QUESTIONS
    with trace("Session 1 - your tools") as session_trace:
        for question in questions:
            result = await Runner.run(agent, question)
            print(f"Q: {question}\n{result.final_output}\n")
    print(f"Trace: https://platform.openai.com/logs/trace?trace_id={session_trace.trace_id}")


if __name__ == "__main__":
    asyncio.run(main())
