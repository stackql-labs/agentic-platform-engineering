"""Step 1: the smallest agent. An Agent, run with Runner.run_streamed, the answer streamed as it is written.

The agent has no tools yet, so watch what it says about live weather.
"""

import asyncio
from pathlib import Path

from agents import Agent, Runner
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

agent = Agent(
    name="Assistant",
    instructions=(
        "You answer the user's questions with your tools. "
        "Answer only from what your tools return. "
        "If no tool can answer the question, say so."
    ),
    model="gpt-6-luna",
)


async def main() -> None:
    result = Runner.run_streamed(agent, "What is the weather in Sydney right now?")
    async for event in result.stream_events():
        if event.type == "raw_response_event" and event.data.type == "response.output_text.delta":
            print(event.data.delta, end="", flush=True)
    print()


if __name__ == "__main__":
    asyncio.run(main())
