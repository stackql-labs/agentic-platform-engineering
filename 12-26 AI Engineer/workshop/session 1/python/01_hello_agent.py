"""Step 1: the smallest agent. An Agent, Runner.run and final_output.

The agent has no tools yet, so watch what it says about your sandbox.
"""

import asyncio
from pathlib import Path

from agents import Agent, Runner
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

agent = Agent(
    name="Sandbox assistant",
    instructions=(
        "You answer questions about the user's cloud sandbox. "
        "Answer only from what your tools return. "
        "If no tool can answer the question, say so."
    ),
    model="gpt-6-luna",
)


async def main() -> None:
    result = await Runner.run(agent, "What is running in my sandbox right now?")
    print(result.final_output)


if __name__ == "__main__":
    asyncio.run(main())
