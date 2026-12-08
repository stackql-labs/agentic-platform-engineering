"""Step 3 solution: list_buckets, get_instance_price, and the stretch tool list_firewall_rules.

Run it from the python folder: python solution/03_your_tools.py
"""

import asyncio
import json
import sys
from pathlib import Path

from agents import Agent, Runner, function_tool, trace
from dotenv import load_dotenv

SESSION_DIR = Path(__file__).resolve().parents[2]
load_dotenv(SESSION_DIR / ".env")
SANDBOX = json.loads((SESSION_DIR / "sandbox.json").read_text())


@function_tool
def list_instances() -> str:
    """List the compute instances in my sandbox with their region, type, state and tags.

    Returns canned sample data for this exercise, not a live query.
    """
    return json.dumps(SANDBOX["instances"])


@function_tool
def list_buckets() -> str:
    """List the storage buckets in my sandbox with their region, public access, versioning, size and tags.

    Returns canned sample data for this exercise, not a live query.
    """
    return json.dumps(SANDBOX["buckets"])


@function_tool
def get_instance_price(instance_type: str) -> str:
    """Look up the monthly on-demand price of one instance type, in US dollars.

    Returns canned sample data for this exercise, not a live query.

    Args:
        instance_type: The instance type, for example t3.small.
    """
    prices = SANDBOX["monthly_prices_usd"]
    if instance_type not in prices:
        known = ", ".join(prices)
        return json.dumps({"error": f"No price for {instance_type}. Known types: {known}"})
    return json.dumps({"instance_type": instance_type, "usd_per_month": prices[instance_type]})


# Stretch: one more tool, and a question that needs it.
@function_tool
def list_firewall_rules() -> str:
    """List the inbound firewall rules in my sandbox: port, protocol, allowed source and the instances each rule applies to.

    Returns canned sample data for this exercise, not a live query.
    """
    return json.dumps(SANDBOX["firewall_rules"])


agent = Agent(
    name="Sandbox assistant",
    instructions=(
        "You answer questions about the user's cloud sandbox. "
        "Answer only from what your tools return. "
        "If no tool can answer the question, say so."
    ),
    model="gpt-6-luna",
    tools=[list_instances, list_buckets, get_instance_price, list_firewall_rules],
)

QUESTIONS = [
    "Are any of my storage buckets publicly readable?",
    "What do my running instances cost per month in total?",
    "Is SSH open to the internet on any instance?",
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
