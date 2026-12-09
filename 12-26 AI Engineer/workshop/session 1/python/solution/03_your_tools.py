"""Step 3 solution: get_exchange_rate, find_city, and the stretch tool get_next_public_holidays.

Run it from the python folder: python solution/03_your_tools.py
"""

import asyncio
import sys
from pathlib import Path

import requests
from agents import Agent, Runner, add_trace_processor, function_tool, trace
from dotenv import load_dotenv

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))  # local_trace.py is in the python folder
from local_trace import LocalTraceFile  # noqa: E402

load_dotenv(Path(__file__).resolve().parents[2] / ".env")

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


@function_tool
def get_exchange_rate(from_currency: str, to_currency: str) -> str:
    """Get the latest exchange rate between two currencies from the Frankfurter API
    (European Central Bank reference rates, updated once each working day).

    Args:
        from_currency: Three-letter code of the currency to convert from, for example USD.
        to_currency: Three-letter code of the currency to convert to, for example AUD.
    """
    response = requests.get(
        "https://api.frankfurter.dev/v1/latest",
        params={"base": from_currency, "symbols": to_currency},
        timeout=10,
    )
    response.raise_for_status()
    return response.text


@function_tool
def find_city(name: str) -> str:
    """Find places by name with the Open-Meteo geocoding API. Returns up to five
    matches, each with its country, state or region, latitude and longitude.
    Use this to get coordinates for get_weather instead of guessing them, and
    pick the match the user means.

    Args:
        name: The place name, for example Wagga Wagga.
    """
    response = requests.get(
        "https://geocoding-api.open-meteo.com/v1/search",
        params={"name": name, "count": 5},
        timeout=10,
    )
    response.raise_for_status()
    return response.text


# Stretch: one more tool, and a question that needs it.
@function_tool
def get_next_public_holidays(country_code: str) -> str:
    """List the public holidays in a country over the next twelve months, from the
    Nager.Date API.

    Args:
        country_code: Two-letter ISO country code, for example AU.
    """
    response = requests.get(
        f"https://date.nager.at/api/v3/NextPublicHolidays/{country_code}",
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
    tools=[get_weather, get_exchange_rate, find_city, get_next_public_holidays],
)

QUESTIONS = [
    "How many Australian dollars is 250 US dollars today?",
    "What is the weather in Wagga Wagga, New South Wales, right now?",
    "When is the next public holiday in Australia?",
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
