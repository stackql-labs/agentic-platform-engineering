"""Step 2: give the agent one function tool that calls a public API, then read the loop in the trace.

Ask your own question: python 02_function_tool.py "Is it windy in Melbourne right now?"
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


agent = Agent(
    name="Assistant",
    instructions=(
        "You answer the user's questions with your tools. "
        "Answer only from what your tools return. "
        "If no tool can answer the question, say so."
    ),
    model="gpt-6-luna",
    tools=[get_weather],
)


async def main() -> None:
    question = " ".join(sys.argv[1:]) or "What is the weather in Sydney right now?"
    with trace("Session 1 - function tool") as session_trace:
        result = Runner.run_streamed(agent, question)
        async for event in result.stream_events():
            if event.type == "raw_response_event" and event.data.type == "response.output_text.delta":
                print(event.data.delta, end="", flush=True)
            elif event.type == "run_item_stream_event" and event.name == "tool_called":
                print(f"[tool call: {event.item.raw_item.name} {event.item.raw_item.arguments}]")
    print(f"\n\nTrace: {traces.path(session_trace.trace_id)}")


if __name__ == "__main__":
    asyncio.run(main())
