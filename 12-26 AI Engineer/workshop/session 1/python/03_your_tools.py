"""Step 3: your turn. Write two more function tools, each calling a public API with no key.

Run it before you start: the agent says it has no tool for exchange rates or towns.
Run it again after each TODO, then open the trace.
The answer is in solution/03_your_tools.py.
"""

import asyncio
import sys
from pathlib import Path

import requests
from agents import Agent, Runner, add_trace_processor, function_tool, trace
from dotenv import load_dotenv

from local_trace import LocalTraceFile

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

# Keep a copy of each trace in traces/, to read without signing in to the OpenAI dashboard.
traces = LocalTraceFile()
add_trace_processor(traces)


@function_tool
def get_weather(latitude: float, longitude: float) -> str:
    """Get the current weather at a location from the Open-Meteo API: temperature,
    feels-like temperature, humidity, rain, wind speed and a WMO weather code.

    Args:
        latitude: Latitude in decimal degrees, for example -33.87.
        longitude: Longitude in decimal degrees, for example 151.21.
    """
    response = requests.get(
        "https://api.open-meteo.com/v1/forecast",
        params={
            "latitude": latitude,
            "longitude": longitude,
            "current": "temperature_2m,apparent_temperature,relative_humidity_2m,"
            "precipitation,wind_speed_10m,weather_code",
            "timezone": "auto",
        },
        timeout=10,
    )
    response.raise_for_status()
    return response.text


# TODO 1: write a get_exchange_rate tool with two arguments,
#   from_currency and to_currency, three-letter codes such as "USD" and "AUD".
#   Call https://api.frankfurter.dev/v1/latest with the params
#   base=<from_currency> and symbols=<to_currency>, and return the response text.
#   Copy get_weather: the decorator, the docstring with its Args: section,
#   the request and the return.


# TODO 2: write a find_city tool with one argument, name.
#   Call https://geocoding-api.open-meteo.com/v1/search with the params
#   name=<name> and count=5, and return the response text: up to five
#   places with that name, each with its latitude and longitude.
#   The docstring is what the model reads. Tell it to use this tool to get
#   coordinates for get_weather instead of guessing them.


agent = Agent(
    name="Assistant",
    instructions=(
        "You answer the user's questions with your tools. "
        "Answer only from what your tools return. "
        "If no tool can answer the question, say so."
    ),
    model="gpt-6-luna",
    tools=[get_weather],  # TODO 3: add your new tools to this list
)

QUESTIONS = [
    "How many Australian dollars is 250 US dollars today?",
    "What is the weather in Wagga Wagga, New South Wales, right now?",
]


async def main() -> None:
    questions = [" ".join(sys.argv[1:])] if len(sys.argv) > 1 else QUESTIONS
    with trace("Session 1 - your tools") as session_trace:
        for question in questions:
            print(f"Q: {question}")
            result = Runner.run_streamed(agent, question)
            async for event in result.stream_events():
                if event.type == "raw_response_event" and event.data.type == "response.output_text.delta":
                    print(event.data.delta, end="", flush=True)
                elif event.type == "run_item_stream_event" and event.name == "tool_called":
                    print(f"[tool call: {event.item.raw_item.name} {event.item.raw_item.arguments}]")
            print("\n")
    print(f"Trace: {traces.path(session_trace.trace_id)}")


if __name__ == "__main__":
    asyncio.run(main())
